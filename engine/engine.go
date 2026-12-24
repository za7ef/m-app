// Package mtorrent is M's built-in torrent streaming engine (anacrolix/torrent).
// It serves torrent files over a local HTTP server so the normal video player can play them:
//
//	http://127.0.0.1:<port>/stream/<infohash>/<fileIdx>
//
// Built with gomobile for iOS (xcframework) and Android (aar).
package mtorrent

import (
	"context"
	crand "crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/anacrolix/dht/v2"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/anacrolix/torrent"
	"github.com/anacrolix/torrent/bencode"
	"github.com/anacrolix/torrent/metainfo"
	"github.com/anacrolix/torrent/storage"
	"golang.org/x/time/rate"
)

var (
	mu      sync.Mutex
	client  *torrent.Client
	srv     *http.Server
	port    int
	dataDir string
	lastUse = map[string]time.Time{}
	// Random per-session secret required in every stream URL, so other apps on the device can't use the server.
	token    string
	saveStop chan struct{}
)

// Start launches the engine. uploadKBps <= 0 disables uploading beyond the protocol minimum.
// Returns the local HTTP port.
func Start(dir string, uploadKBps int) (int, error) {
	defer guard("Start")
	mu.Lock()
	defer mu.Unlock()
	if client != nil {
		return port, nil
	}
	dataDir = dir
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return 0, err
	}
	setupCrashLog(dir)
	cfg := torrent.NewDefaultClientConfig()
	cfg.DefaultStorage = storage.NewFileByInfoHash(dir)
	cfg.Seed = false
	cfg.NoUpload = false
	cfg.ListenPort = stablePort(dir)
	cfg.PeerID = stablePeerID(dir)
	cfg.DisableIPv6 = false
	cfg.DisableUTP = false
	cfg.DisableTCP = false
	cfg.DisablePEX = false
	// Faster connection set-up at start and after seeks: shorter dial timeouts, more half-open dials, a dial
	// limiter that doesn't throttle the first burst. uTP, IPv6 and hole punching stay on (library defaults).
	cfg.NominalDialTimeout = 8 * time.Second
	cfg.MinDialTimeout = 2 * time.Second
	cfg.HalfOpenConnsPerTorrent = 40
	cfg.TotalHalfOpenConns = 150
	cfg.DialRateLimiter = rate.NewLimiter(20, 40)
	cfg.PieceHashersPerTorrent = 3
	cfg.EstablishedConnsPerTorrent = 80 // Stremio's default profile uses 55 and its "fast" profile 200
	if uploadKBps <= 0 {
		uploadKBps = 16
	}
	cfg.UploadRateLimiter = rate.NewLimiter(rate.Limit(uploadKBps*1024), 256*1024)
	c, err := torrent.NewClient(cfg)
	if err != nil && cfg.ListenPort != 0 {
		// saved port busy: fall back to any port
		cfg.ListenPort = 0
		c, err = torrent.NewClient(cfg)
	}
	if err != nil {
		return 0, err
	}
	// Warm DHT: reuse the routing table saved last session, then keep saving it.
	nodesFile := filepath.Join(dir, ".dht-nodes")
	for _, d := range c.DhtServers() {
		if w, ok := d.(torrent.AnacrolixDhtServerWrapper); ok {
			w.Server.AddNodesFromFile(nodesFile) // the client bootstraps on its own
		}
	}
	stopSave := make(chan struct{})
	saveStop = stopSave
	go func() {
		defer guard("goroutine")
		tk := time.NewTicker(45 * time.Second)
		defer tk.Stop()
		for {
			select {
			case <-tk.C:
				saveNodes(c, nodesFile)
			case <-stopSave:
				return
			}
		}
	}()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		close(stopSave) // don't leave the DHT-save goroutine ticking on a closed client
		saveStop = nil
		c.Close()
		return 0, err
	}
	client = c
	port = ln.Addr().(*net.TCPAddr).Port
	tb := make([]byte, 16)
	if _, err := crand.Read(tb); err != nil {
		close(stopSave)
		saveStop = nil
		client = nil
		c.Close()
		ln.Close()
		return 0, err
	}
	token = hex.EncodeToString(tb)
	mux := http.NewServeMux()
	mux.HandleFunc("/stream/", serveStream)
	srv = &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(ln)
	return port, nil
}

type fileInfo struct {
	Index  int    `json:"index"`
	Path   string `json:"path"`
	Length int64  `json:"length"`
}

type addResult struct {
	InfoHash string     `json:"infoHash"`
	Name     string     `json:"name"`
	Files    []fileInfo `json:"files"`
}

// Add adds a magnet link (or bare info-hash) and waits up to timeoutSec for metadata.
// Returns JSON: {infoHash, name, files:[{index,path,length}]}.
func Add(magnetOrHash string, timeoutSec int) (string, error) {
	defer guard("Add")
	mu.Lock()
	c := client
	mu.Unlock()
	if c == nil {
		return "", errors.New("engine not started")
	}
	m := strings.TrimSpace(magnetOrHash)
	if !strings.HasPrefix(strings.ToLower(m), "magnet:") {
		m = "magnet:?xt=urn:btih:" + m
	}
	t, err := addCached(c, withTrackers(m))
	if err != nil {
		return "", err
	}
	if timeoutSec <= 0 {
		timeoutSec = 60
	}
	select {
	case <-t.GotInfo():
	case <-time.After(time.Duration(timeoutSec) * time.Second):
		return "", errors.New("timeout: no metadata (no peers?)")
	}
	ih := t.InfoHash().HexString()
	mu.Lock()
	lastUse[ih] = time.Now()
	mu.Unlock()
	res := addResult{InfoHash: ih, Name: t.Name()}
	for i, f := range t.Files() {
		res.Files = append(res.Files, fileInfo{Index: i, Path: f.DisplayPath(), Length: f.Length()})
	}
	b, _ := json.Marshal(res)
	return string(b), nil
}

// Token returns the per-session secret that stream URLs must include ("" before Start).
func Token() string {
	mu.Lock()
	defer mu.Unlock()
	return token
}

func serveStream(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if v := recover(); v != nil && v != http.ErrAbortHandler {
			logCrash("serveStream", v)
		}
	}()
	// /stream/<token>/<infohash>/<fileIndex>[/<name.ext>]
	all := strings.Split(strings.TrimPrefix(r.URL.Path, "/stream/"), "/")
	mu.Lock()
	tok := token
	mu.Unlock()
	if len(all) < 3 || tok == "" || subtle.ConstantTimeCompare([]byte(all[0]), []byte(tok)) != 1 {
		http.Error(w, "forbidden", 403)
		return
	}
	parts := all[1:]
	var h metainfo.Hash
	if err := h.FromHexString(parts[0]); err != nil {
		http.Error(w, "bad hash", 400)
		return
	}
	idx, err := strconv.Atoi(parts[1])
	if err != nil {
		http.Error(w, "bad index", 400)
		return
	}
	mu.Lock()
	c := client
	lastUse[h.HexString()] = time.Now()
	mu.Unlock()
	if c == nil {
		http.Error(w, "stopped", 503)
		return
	}
	t, ok := c.Torrent(h)
	if !ok {
		http.Error(w, "unknown torrent", 404)
		return
	}
	select {
	case <-t.GotInfo():
	case <-r.Context().Done():
		return
	}
	files := t.Files()
	if idx < 0 || idx >= len(files) {
		http.Error(w, "bad index", 404)
		return
	}
	f := files[idx]
	// thumb=1: scrub-preview frame requests. Tiny read-ahead so they never compete with playback for long.
	thumb := r.URL.Query().Get("thumb") == "1"
	if !thumb {
		primeFile(t, f, h.HexString()+"/"+strconv.Itoa(idx))
	}
	rd := f.NewReader()
	defer rd.Close()
	if thumb {
		rd.SetReadahead(1 << 20)
	} else {
		rd.SetReadahead(readaheadFor(f))
	}
	rd.SetResponsive()
	rd.SetContext(r.Context())
	w.Header().Set("Content-Type", mimeOf(f.DisplayPath()))
	http.ServeContent(w, r, filepath.Base(f.DisplayPath()), time.Time{}, rd)
}

// readaheadFor sizes the read-ahead window to roughly 30 s of video, estimated from the file size for a feature
// length (~90 min) runtime, clamped to 8–48 MiB. A smaller window after a seek gets the first pieces at the new spot
// sooner; anacrolix still downloads the piece under the playhead first ("now") and the next one ("next").
func readaheadFor(f *torrent.File) int64 {
	ra := f.Length() / 180
	if ra < 8<<20 {
		ra = 8 << 20
	}
	if ra > 48<<20 {
		ra = 48 << 20
	}
	return ra
}

// primeFile raises only the pieces covering the first 4 MiB (MP4 ftyp/moov, codec init) and the last 8 MiB
// (moov at the end, MKV Cues) to "now", once per file, so the player can parse the container quickly. The rest is
// left to the reader's own readahead: pinning more pieces at "now" competes with the piece under the playhead.
var primed = map[string]bool{}

func primeFile(t *torrent.Torrent, f *torrent.File, key string) {
	mu.Lock()
	done := primed[key]
	primed[key] = true
	if len(primed) > 200 {
		primed = map[string]bool{key: true}
	}
	mu.Unlock()
	if done {
		return
	}
	info := t.Info()
	if info == nil || info.PieceLength <= 0 || f.Length() <= 0 {
		return
	}
	pl := info.PieceLength
	set := func(from, to int64) { // byte range [from, to) of the file
		if from < 0 {
			from = 0
		}
		if to > f.Length() {
			to = f.Length()
		}
		if to <= from {
			return
		}
		b := int((f.Offset() + from) / pl)
		e := int((f.Offset() + to - 1) / pl)
		for i := b; i <= e && i < t.NumPieces(); i++ {
			t.Piece(i).SetPriority(torrent.PiecePriorityNow)
		}
	}
	set(0, 4<<20)
	if f.Length() > 12<<20 {
		set(f.Length()-8<<20, f.Length())
	}
}

func mimeOf(p string) string {
	switch strings.ToLower(filepath.Ext(p)) {
	case ".mp4", ".m4v":
		return "video/mp4"
	case ".mkv":
		return "video/x-matroska"
	case ".webm":
		return "video/webm"
	case ".mov":
		return "video/quicktime"
	case ".avi":
		return "video/x-msvideo"
	case ".ts":
		return "video/mp2t"
	}
	return "application/octet-stream"
}

// Stats returns JSON {peers, seeds, down, up, completed, length} for a torrent.
func Stats(infoHash string) string {
	defer guard("Stats")
	mu.Lock()
	c := client
	mu.Unlock()
	var h metainfo.Hash
	if c == nil || h.FromHexString(infoHash) != nil {
		return "{}"
	}
	t, ok := c.Torrent(h)
	if !ok {
		return "{}"
	}
	s := t.Stats()
	var length int64
	if t.Info() != nil {
		length = t.Length()
	}
	b, _ := json.Marshal(map[string]any{
		"peers": s.ActivePeers, "seeds": s.ConnectedSeeders,
		"down": s.BytesReadUsefulData.Int64(), "up": s.BytesWrittenData.Int64(),
		"completed": t.BytesCompleted(), "length": length,
		"known": s.TotalPeers, "pending": s.PendingPeers, "halfOpen": s.HalfOpenPeers,
		"hasInfo": t.Info() != nil, "dht": DhtNodes(),
	})
	return string(b)
}

// Drop removes a torrent from the engine (stops downloading and sharing it).
func Drop(infoHash string) {
	defer guard("Drop")
	mu.Lock()
	defer mu.Unlock()
	var h metainfo.Hash
	if client == nil || h.FromHexString(infoHash) != nil {
		return
	}
	if _, dl := downloads[infoHash]; dl {
		return // being downloaded; DownloadStop removes it
	}
	if t, ok := client.Torrent(h); ok {
		t.Drop()
	}
	delete(lastUse, infoHash)
}

// DropAll removes every torrent (called when playback ends).
func DropAll() {
	defer guard("DropAll")
	mu.Lock()
	defer mu.Unlock()
	if client == nil {
		return
	}
	for _, t := range client.Torrents() {
		ih := t.InfoHash().HexString()
		if _, dl := downloads[ih]; dl {
			continue // keep downloads running when playback ends
		}
		t.Drop()
		delete(lastUse, ih)
	}
}

// Stop shuts the engine down.
func Stop() {
	defer guard("Stop")
	mu.Lock()
	defer mu.Unlock()
	if srv != nil {
		srv.Close()
		srv = nil
	}
	if saveStop != nil {
		close(saveStop)
		saveStop = nil
	}
	downloads = map[string]*dlItem{}
	if client != nil {
		saveNodes(client, filepath.Join(dataDir, ".dht-nodes"))
		client.Close()
		client = nil
		token = ""
	}
	if dlStore != nil {
		dlStore.Close()
		dlStore = nil
	}
}

// CacheSize returns the bytes used by the cache directory.
func CacheSize() int64 {
	defer guard("CacheSize")
	var n int64
	filepath.Walk(dataDir, func(_ string, fi os.FileInfo, err error) error {
		if err == nil && !fi.IsDir() {
			n += fi.Size()
		}
		return nil
	})
	return n
}

// TrimCache deletes the oldest torrent folders until the cache is under maxMB.
// Torrents currently loaded in the engine are kept. maxMB <= 0 clears everything not in use.
func TrimCache(maxMB int) string {
	defer guard("TrimCache")
	mu.Lock()
	active := map[string]bool{}
	if client != nil {
		for _, t := range client.Torrents() {
			active[t.InfoHash().HexString()] = true
		}
	}
	dir := dataDir
	mu.Unlock()
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err.Error()
	}
	type item struct {
		path string
		size int64
		mod  time.Time
	}
	var items []item
	var total int64
	for _, e := range entries {
		if !e.IsDir() || active[e.Name()] || strings.HasPrefix(e.Name(), ".") { // .meta etc. are not torrent data
			continue
		}
		p := filepath.Join(dir, e.Name())
		var sz int64
		filepath.Walk(p, func(_ string, fi os.FileInfo, err error) error {
			if err == nil && !fi.IsDir() {
				sz += fi.Size()
			}
			return nil
		})
		info, _ := e.Info()
		items = append(items, item{p, sz, info.ModTime()})
		total += sz
	}
	sort.Slice(items, func(i, j int) bool { return items[i].mod.Before(items[j].mod) })
	limit := int64(maxMB) << 20
	removed := 0
	for _, it := range items {
		if total <= limit {
			break
		}
		os.RemoveAll(it.path)
		total -= it.size
		removed++
	}
	return fmt.Sprintf("removed %d", removed)
}

// AddTorrentFile adds a .torrent file from disk (used for tests and local files). Returns the same JSON as Add.
func AddTorrentFile(path string) (string, error) {
	defer guard("AddTorrentFile")
	mu.Lock()
	c := client
	mu.Unlock()
	if c == nil {
		return "", errors.New("engine not started")
	}
	t, err := c.AddTorrentFromFile(path)
	if err != nil {
		return "", err
	}
	<-t.GotInfo()
	return Add(t.InfoHash().HexString(), 5)
}

// AddTorrentURL downloads a .torrent file over HTTP(S) and adds it (diagnostics: works even before peers are found,
// since the metadata comes from the file and data can come from web seeds). Returns the same JSON as Add.
func AddTorrentURL(url string) (string, error) {
	defer guard("AddTorrentURL")
	mu.Lock()
	c := client
	mu.Unlock()
	if c == nil {
		return "", errors.New("engine not started")
	}
	hc := &http.Client{Timeout: 30 * time.Second}
	resp, err := hc.Get(url)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	mi, err := metainfo.Load(resp.Body)
	if err != nil {
		return "", err
	}
	t, err := c.AddTorrent(mi)
	if err != nil {
		return "", err
	}
	<-t.GotInfo()
	return Add(t.InfoHash().HexString(), 5)
}

// Well-known public trackers appended to every magnet (helps the first metadata fetch a lot).
var defaultTrackers = []string{
	"udp://tracker.opentrackr.org:1337/announce",
	"udp://open.demonii.com:1337/announce",
	"udp://open.stealth.si:80/announce",
	"udp://tracker.torrent.eu.org:451/announce",
	"udp://exodus.desync.com:6969/announce",
	"udp://explodie.org:6969/announce",
	"udp://tracker.qu.ax:6969/announce",
	"udp://tracker.dler.org:6969/announce",
	"udp://open.tracker.cl:1337/announce",
	"http://tracker.opentrackr.org:1337/announce",
}

func saveNodes(c *torrent.Client, file string) {
	for _, d := range c.DhtServers() {
		if w, ok := d.(torrent.AnacrolixDhtServerWrapper); ok {
			if ns := w.Server.Nodes(); len(ns) > 20 {
				dht.WriteNodesToFile(ns, file)
			}
		}
	}
}

// stablePort keeps the same listen port across sessions (peers and DHT nodes remember us).
func stablePort(dir string) int {
	f := filepath.Join(dir, ".port")
	if b, err := os.ReadFile(f); err == nil {
		if p, err := strconv.Atoi(strings.TrimSpace(string(b))); err == nil && p > 1024 && p < 65535 {
			return p
		}
	}
	var b [2]byte
	crand.Read(b[:])
	p := 42000 + (int(b[0])<<8|int(b[1]))%20000
	os.WriteFile(f, []byte(strconv.Itoa(p)), 0o644)
	return p
}

// stablePeerID keeps the same 20-byte peer ID across sessions.
func stablePeerID(dir string) string {
	f := filepath.Join(dir, ".peerid")
	if b, err := os.ReadFile(f); err == nil && len(b) == 20 {
		return string(b)
	}
	id := make([]byte, 20)
	copy(id, "-MA0140-")
	crand.Read(id[8:])
	for i := 8; i < 20; i++ {
		id[i] = "0123456789abcdefghijklmnopqrstuvwxyz"[int(id[i])%36]
	}
	os.WriteFile(f, id, 0o644)
	return string(id)
}

func withTrackers(m string) string {
	low := strings.ToLower(m)
	for _, tr := range defaultTrackers {
		if !strings.Contains(low, strings.ToLower(url.QueryEscape(tr))) && !strings.Contains(low, strings.ToLower(tr)) {
			m += "&tr=" + url.QueryEscape(tr)
		}
	}
	return m
}

// AddAsync adds a magnet without waiting. Returns the info-hash; poll Info() for the file list.
// Re-adding an existing torrent is instant (it is kept after failures so a retry is fast).
func AddAsync(magnetOrHash string) (string, error) {
	defer guard("AddAsync")
	mu.Lock()
	c := client
	mu.Unlock()
	if c == nil {
		return "", errors.New("engine not started")
	}
	m := strings.TrimSpace(magnetOrHash)
	if !strings.HasPrefix(strings.ToLower(m), "magnet:") {
		m = "magnet:?xt=urn:btih:" + m
	}
	t, err := addCached(c, withTrackers(m))
	if err != nil {
		return "", err
	}
	ih := t.InfoHash().HexString()
	mu.Lock()
	lastUse[ih] = time.Now()
	mu.Unlock()
	return ih, nil
}

// Info returns the file list JSON once metadata is known, or "" while still fetching.
func Info(infoHash string) string {
	defer guard("Info")
	mu.Lock()
	c := client
	mu.Unlock()
	var h metainfo.Hash
	if c == nil || h.FromHexString(infoHash) != nil {
		return ""
	}
	t, ok := c.Torrent(h)
	if !ok || t.Info() == nil {
		return ""
	}
	res := addResult{InfoHash: t.InfoHash().HexString(), Name: t.Name()}
	for i, f := range t.Files() {
		res.Files = append(res.Files, fileInfo{Index: i, Path: f.DisplayPath(), Length: f.Length()})
	}
	b, _ := json.Marshal(res)
	return string(b)
}

// DhtNodes reports the number of good DHT nodes (warm-up progress).
func DhtNodes() int {
	defer guard("DhtNodes")
	mu.Lock()
	c := client
	mu.Unlock()
	n := 0
	if c == nil {
		return 0
	}
	for _, d := range c.DhtServers() {
		if w, ok := d.(torrent.AnacrolixDhtServerWrapper); ok {
			n += w.Server.Stats().GoodNodes
		}
	}
	return n
}

// ---- Downloads (save a whole file for offline playback) ----
//
// Downloads use their own storage in a folder the app keeps (Documents), separate from the streaming cache, so
// TrimCache never touches them. Pieces already on disk are verified and kept when a download is resumed, even after
// the app was closed. Several files of one torrent (episodes of a season pack) can be downloaded at once.
// While a torrent is being downloaded it is also served by the stream server as usual.

var (
	dlStore    storage.ClientImplCloser
	dlStoreDir string
	downloads  = map[string]*dlItem{} // infohash -> download
)

type dlItem struct {
	t    *torrent.Torrent
	dir  string
	want map[int]bool
	err  string
}

// DownloadStart starts (or resumes) downloading file fileIdx of a torrent into destDir. Returns the info-hash at once;
// poll DownloadStatus for progress. A torrent already loaded for streaming is re-added with the download storage
// (reusing its metadata, so nothing has to be fetched again).
func DownloadStart(magnetOrHash string, fileIdx int, destDir string) (string, error) {
	defer guard("DownloadStart")
	mu.Lock()
	c := client
	mu.Unlock()
	if c == nil {
		return "", errors.New("engine not started")
	}
	if fileIdx < 0 {
		return "", errors.New("bad file index")
	}
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return "", err
	}
	m := strings.TrimSpace(magnetOrHash)
	if !strings.HasPrefix(strings.ToLower(m), "magnet:") {
		m = "magnet:?xt=urn:btih:" + m
	}
	spec, err := torrent.TorrentSpecFromMagnetUri(withTrackers(m))
	if err != nil {
		return "", err
	}
	ih := spec.InfoHash.HexString()
	mu.Lock()
	d, ok := downloads[ih]
	if ok {
		d.want[fileIdx] = true
		t := d.t
		mu.Unlock()
		go wantFile(t, fileIdx)
		return ih, nil
	}
	if dlStore == nil || dlStoreDir != destDir {
		if dlStore != nil {
			dlStore.Close()
		}
		dlStore = storage.NewFile(destDir)
		dlStoreDir = destDir
	}
	st := dlStore
	mu.Unlock()
	if old, ok := c.Torrent(spec.InfoHash); ok {
		if old.Info() != nil {
			spec.InfoBytes = old.Metainfo().InfoBytes
		}
		old.Drop() // loaded with the streaming cache storage; storage can't be switched in place
	}
	spec.Storage = st
	t, _, err := c.AddTorrentSpec(spec)
	if err != nil {
		return "", err
	}
	d = &dlItem{t: t, dir: destDir, want: map[int]bool{fileIdx: true}}
	mu.Lock()
	downloads[ih] = d
	lastUse[ih] = time.Now()
	mu.Unlock()
	go func() {
		defer guard("goroutine")
		select {
		case <-t.GotInfo():
		case <-t.Closed():
			return
		}
		mu.Lock()
		want := map[int]bool{}
		for k := range d.want {
			want[k] = true
		}
		mu.Unlock()
		for i, f := range t.Files() {
			if !want[i] {
				f.SetPriority(torrent.PiecePriorityNone)
			}
		}
		for i := range want {
			wantFile(t, i)
		}
	}()
	return ih, nil
}

func wantFile(t *torrent.Torrent, idx int) {
	defer guard("wantFile")
	select {
	case <-t.GotInfo():
	case <-t.Closed():
		return
	}
	if files := t.Files(); idx >= 0 && idx < len(files) {
		files[idx].Download()
	}
}

// DownloadStatus returns JSON {active, hasInfo, completed, length, done, path, name, peers, err} for one file.
// path is where the finished file is (it is written as "<path>.part" until complete).
func DownloadStatus(infoHash string, fileIdx int) string {
	defer guard("DownloadStatus")
	mu.Lock()
	d, ok := downloads[infoHash]
	if ok && !d.want[fileIdx] {
		ok = false
	}
	mu.Unlock()
	if !ok {
		return `{"active":false}`
	}
	t := d.t
	res := map[string]any{"active": true, "hasInfo": t.Info() != nil, "peers": t.Stats().ActivePeers, "err": d.err}
	if info := t.Info(); info != nil {
		files := t.Files()
		if fileIdx >= len(files) {
			res["err"] = "bad file index"
		} else {
			f := files[fileIdx]
			fi := info.UpvertedFiles()[fileIdx]
			p := filepath.Join(append([]string{d.dir, info.BestName()}, fi.BestPath()...)...)
			res["completed"] = f.BytesCompleted()
			res["length"] = f.Length()
			res["path"] = p
			res["name"] = f.DisplayPath()
			if f.BytesCompleted() >= f.Length() {
				if _, err := os.Stat(p); err == nil {
					res["done"] = true
				}
			}
		}
	}
	b, _ := json.Marshal(res)
	return string(b)
}

// DownloadStop pauses one file's download (data on disk stays for DownloadStart). When no file of the torrent is
// wanted any more, the torrent is removed from the engine.
func DownloadStop(infoHash string, fileIdx int) {
	defer guard("DownloadStop")
	mu.Lock()
	d, ok := downloads[infoHash]
	if !ok {
		mu.Unlock()
		return
	}
	delete(d.want, fileIdx)
	last := len(d.want) == 0
	if last {
		delete(downloads, infoHash)
		delete(lastUse, infoHash)
	}
	mu.Unlock()
	if last {
		d.t.Drop()
	} else if d.t.Info() != nil && fileIdx >= 0 && fileIdx < len(d.t.Files()) {
		d.t.Files()[fileIdx].SetPriority(torrent.PiecePriorityNone)
	}
}

// ---------- metadata cache ----------
// The info dictionary of every torrent is saved by info-hash, so opening it again (or after the app restarts) skips
// the metadata fetch from peers. Downloaded pieces are already remembered by the storage's piece-completion
// database, so with cached metadata a reopened torrent can serve what it has right away.
// On a first open, a public .torrent cache is also tried in parallel with the peers (short timeout, best effort).

func metaPath(h metainfo.Hash) string {
	mu.Lock()
	d := dataDir
	mu.Unlock()
	return filepath.Join(d, ".meta", h.HexString()+".info")
}

func addCached(c *torrent.Client, magnet string) (*torrent.Torrent, error) {
	spec, err := torrent.TorrentSpecFromMagnetUri(magnet)
	if err != nil {
		return c.AddMagnet(magnet)
	}
	if _, ok := c.Torrent(spec.InfoHash); ok {
		return c.AddMagnet(magnet) // already loaded: just merges trackers
	}
	fromCache := false
	if b, err := os.ReadFile(metaPath(spec.InfoHash)); err == nil && len(b) > 0 {
		var info metainfo.Info
		if bencodeUnmarshalInfo(b, &info) == nil && metainfo.HashBytes(b) == spec.InfoHash {
			spec.InfoBytes = b
			fromCache = true
		}
	}
	t, _, err := c.AddTorrentSpec(spec)
	if err != nil {
		return nil, err
	}
	if !fromCache {
		go fetchPublicTorrent(t)
		go func() {
			defer guard("goroutine")
			select {
			case <-t.GotInfo():
			case <-t.Closed():
				return
			case <-time.After(10 * time.Minute):
				return
			}
			b := t.Metainfo().InfoBytes
			if len(b) == 0 {
				return
			}
			p := metaPath(t.InfoHash())
			os.MkdirAll(filepath.Dir(p), 0o755)
			os.WriteFile(p, b, 0o644)
		}()
	}
	return t, nil
}

func fetchPublicTorrent(t *torrent.Torrent) {
	defer guard("fetchPublicTorrent")
	h := t.InfoHash()
	ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", "https://itorrents.net/torrent/"+strings.ToUpper(h.HexString())+".torrent", nil)
	if err != nil {
		return
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return
	}
	mi, err := metainfo.Load(io.LimitReader(resp.Body, 8<<20))
	if err != nil || mi.HashInfoBytes() != h || t.Info() != nil {
		return
	}
	t.SetInfoBytes(mi.InfoBytes) // verified against the info-hash above; ignored if peers were faster
}

func bencodeUnmarshalInfo(b []byte, info *metainfo.Info) error { return bencode.Unmarshal(b, info) }
