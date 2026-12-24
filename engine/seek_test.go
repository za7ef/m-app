package mtorrent

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"testing"
	"time"
)

// Range-seek timing against the local stream server, using the Creative Commons "Sintel" torrent.
// Runs only when MTORRENT_NET_TEST=1 (needs internet and peers).
func TestSeekTTFB(t *testing.T) {
	if os.Getenv("MTORRENT_NET_TEST") != "1" {
		t.Skip("network test")
	}
	port, err := Start(t.TempDir(), 64)
	if err != nil {
		t.Fatal(err)
	}
	const sintel = "magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel&tr=udp%3A%2F%2Fexplodie.org%3A6969&tr=wss%3A%2F%2Ftracker.webtorrent.dev&ws=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2F"
	t0 := time.Now()
	js, err := Add(sintel, 120)
	if err != nil {
		t.Fatal(err)
	}
	fmt.Println("metadata", time.Since(t0))
	var r addResult
	json.Unmarshal([]byte(js), &r)
	idx, size := -1, int64(0)
	for _, f := range r.Files {
		if f.Length > size {
			idx, size = f.Index, f.Length
		}
	}
	base := fmt.Sprintf("http://127.0.0.1:%d/stream/%s/%s/%d/x.mp4", port, Token(), r.InfoHash, idx)
	get := func(off int64) time.Duration {
		req, _ := http.NewRequest("GET", base, nil)
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", off, off+65535))
		s := time.Now()
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		return time.Since(s)
	}
	fmt.Println("start TTFB", get(0))
	fmt.Println("seek 70% TTFB", get(size*7/10))
	fmt.Println("seek 30% TTFB", get(size*3/10))
	fmt.Println("seek back 70% (cached)", get(size*7/10))
}
