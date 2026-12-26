// Client for the open Stremio add-on protocol (manifest / catalog / meta / stream / subtitles).
// Direct HTTP(S) streams and official "externalUrl" links are used as-is. Torrent (infoHash / magnet) streams are
// returned separately; the UI resolves them to a direct URL through src/torrent.js (debrid service or streaming server).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isTorrentStream, normalizeTorrent } from './torrent';

const CINEMETA = 'https://v3-cinemeta.strem.io/manifest.json';
const WATCHHUB = 'https://watchhub.strem.io/manifest.json';
const OPENSUBS = 'https://opensubtitles-v3.strem.io/manifest.json';
const TORRENTIO = 'https://torrentio.strem.fun/manifest.json';
export const OPEN_MOVIES_URL = 'builtin://open-movies';

const OPEN_MOVIES = [
  // Several HTTPS mirrors per title; the player falls back to the next one if a URL fails.
  { id: 'tt1254207', name: 'Big Buck Bunny', year: '2008', file: 'BigBuckBunny', urls: [
    ['MP4 720p · archive.org', 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4'],
    ['HLS · mux', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'] ] },
  { id: 'tt1727587', name: 'Sintel', year: '2010', file: 'Sintel', urls: [
    ['MP4 · archive.org', 'https://archive.org/download/Sintel/sintel-2048-stereo.mp4'],
    ['MP4 SD · archive.org', 'https://archive.org/download/Sintel/sintel-2048-stereo_512kb.mp4'] ] },
  { id: 'tt2285752', name: 'Tears of Steel', year: '2012', file: 'TearsOfSteel', urls: [
    ['HLS · Unified Streaming', 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8'] ] },
  { id: 'tt0807840', name: 'Elephants Dream', year: '2006', file: 'ElephantsDream', urls: [
    ['MP4 HD · archive.org', 'https://archive.org/download/ElephantsDream/ed_hd.mp4'],
    ['MP4 SD · archive.org', 'https://archive.org/download/ElephantsDream/ed_1024_512kb.mp4'] ] },
];
const OPEN_BASE = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/';

// Subtitle add-ons that need the user's own free API key. The key never leaves the device: the add-on is stored
// as keyed://<name> (synced/saved without the key) and the real configured URL is built at runtime from the key in
// SecureStore. URL format copied from their /configure pages: base64url("<key>/<langs>/hiInclude/[type:0/]").
export const KEYED = {
  subdl: { host: 'https://subdl.strem.top', langs: 'AR,EN', tail: 'hiInclude/', getKey: 'https://subdl.com/panel/api',
    id: 'community.subdl.subtitles', name: 'SubDL Subtitles', version: '1.2.2' },
  subsource: { host: 'https://subsource.strem.top', langs: 'arabic,english', tail: 'hiInclude/type:0/', getKey: 'https://subsource.net/dashboard/profile',
    id: 'community.subsource.subtitles', name: 'SubSource Subtitles', version: '1.4.2' },
  // Wyzie Subs: not a Stremio add-on; its official search API is called directly with the user's key.
  wyzie: { direct: true, getKey: 'https://sub.wyzie.io/redeem', id: 'io.wyzie.subs', name: 'Wyzie Subs', version: '1' },
};
const wyzieKey = { v: '' };
// https://sub.wyzie.io/search?id=<imdb|tmdb>&season&episode&key — all languages (so translation can pick a source)
async function wyzieSubs(type, id) {
  if (!wyzieKey.v) return [];
  const [base0, sn, ep] = String(id).split(':');
  const mid = /^tt\d+$/.test(base0) ? base0 : /^tmdb:\d+$/.test(base0) ? base0.slice(5) : /^\d+$/.test(base0) ? base0 : null;
  if (!mid) return [];
  const q = [['id', mid], ...(sn && ep ? [['season', sn], ['episode', ep]] : []), ['key', wyzieKey.v]].map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  const j = await getJSON('https://sub.wyzie.io/search?' + q, 15000);
  return (Array.isArray(j) ? j : []).filter((x) => x && x.url).map((x) => ({
    id: 'wyzie-' + (x.id || x.url), url: x.url, lang: x.language || '', label: x.display || x.language || '',
    hi: !!x.isHearingImpaired, format: x.format, downloads: x.downloadCount || 0,
  }));
}
function keyedDefault(k) {
  const c = KEYED[k];
  return { transportUrl: 'keyed://' + k, keyed: k, core: true, disabled: true, id: c.id,
    manifest: { id: c.id, name: c.name, version: c.version, description: 'Subtitles (API key)',
      resources: ['subtitles'], types: ['movie', 'series', 'anime'], idPrefixes: c.direct ? ['tt', 'tmdb'] : ['tt', 'kitsu'], catalogs: [] } };
}
const keyedBase = {}; // name -> configured base URL (set from SecureStore at start / on save)
const b64url = (x) => {
  const b = typeof btoa === 'function' ? btoa(x) : global.Buffer.from(x, 'utf8').toString('base64');
  return b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export function keyedUrl(k, key) { const c = KEYED[k]; return `${c.host}/${b64url(`${key.trim()}/${c.langs}/${c.tail}`)}`; }
export function setKeyedKey(k, key) {
  if (KEYED[k].direct) { wyzieKey.v = key ? key.trim() : ''; return; }
  if (key) keyedBase[k] = keyedUrl(k, key); else delete keyedBase[k];
}
export const hasKeyedKey = (k) => (KEYED[k]?.direct ? !!wyzieKey.v : !!keyedBase[k]);
// Checks the key the same way their configure pages do, then that the configured manifest loads.
export async function validateKeyed(k, key) {
  const v = (key || '').trim(); if (!v || /[\s/]/.test(v)) return false;
  try {
    if (k === 'wyzie') { // 401/403 = missing/invalid key; anything else answered by the API means the key is accepted
      const r = await fetch(`https://sub.wyzie.io/search?id=tt1375666&key=${encodeURIComponent(v)}`);
      return r.status !== 401 && r.status !== 403 && r.status < 500;
    }
    if (k === 'subdl') {
      const r = await fetch(`https://api.subdl.com/api/v1/subtitles?api_key=${encodeURIComponent(v)}&film_name=Inception`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.status === false) return false;
    } else {
      const r = await fetch('https://subsource.strem.top/api/validate-api-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apiKey: v }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.valid !== true) return false;
    }
    const m = await getJSON(keyedUrl(k, v) + '/manifest.json', 12000);
    return !!(m && m.id);
  } catch { return false; }
}

export const DEFAULT_ADDONS = [
  {
    transportUrl: CINEMETA, core: true, id: 'com.linvo.cinemeta',
    manifest: {
      id: 'com.linvo.cinemeta', name: 'Cinemeta', version: '3', description: 'Official movie & series metadata',
      resources: ['catalog', 'meta'], types: ['movie', 'series'], idPrefixes: ['tt'],
      catalogs: [
        { type: 'movie', id: 'top', name: 'Popular', extra: [{ name: 'search' }, { name: 'genre' }, { name: 'skip' }] },
        { type: 'series', id: 'top', name: 'Popular', extra: [{ name: 'search' }, { name: 'genre' }, { name: 'skip' }] },
        { type: 'movie', id: 'imdbRating', name: 'Featured', extra: [{ name: 'genre' }, { name: 'skip' }] },
        { type: 'series', id: 'imdbRating', name: 'Featured', extra: [{ name: 'genre' }, { name: 'skip' }] },
      ],
    },
  },
  {
    transportUrl: OPEN_MOVIES_URL, core: true, id: 'builtin.openmovies',
    manifest: {
      id: 'builtin.openmovies', name: 'Open Movies (Blender, CC BY)', version: '1',
      description: 'Free Creative Commons films by the Blender Foundation, streamed directly.',
      resources: ['catalog', 'stream'], types: ['movie'], idPrefixes: ['tt'],
      catalogs: [{ type: 'movie', id: 'open', name: 'Open Movies' }],
    },
  },
  {
    transportUrl: WATCHHUB, id: 'org.stremio.watchhub',
    manifest: { id: 'org.stremio.watchhub', name: 'WatchHub', version: '1', description: 'Where to watch on official services',
      resources: ['stream'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] },
  },
  {
    transportUrl: OPENSUBS, id: 'org.stremio.opensubtitlesv3',
    manifest: { id: 'org.stremio.opensubtitlesv3', name: 'OpenSubtitles v3', version: '1', description: 'Subtitles',
      resources: ['subtitles'], types: ['movie', 'series'], idPrefixes: ['tt'], catalogs: [] },
  },
  {
    transportUrl: TORRENTIO, id: 'com.stremio.torrentio.addon',
    manifest: { id: 'com.stremio.torrentio.addon', name: 'Torrentio', version: '0.0.15', description: 'Torrent streams',
      resources: [{ name: 'stream', types: ['movie', 'series', 'anime'], idPrefixes: ['tt', 'kitsu'] }],
      types: ['movie', 'series', 'anime', 'other'], catalogs: [] },
  },
  keyedDefault('subdl'),
  keyedDefault('subsource'),
  keyedDefault('wyzie'),
];
// Keyless add-ons every install must have switched on (added and enabled once for existing users too).
export const ENSURE_ON = ['org.stremio.opensubtitlesv3', 'com.stremio.torrentio.addon'];

export const SUGGESTED = [
  { url: WATCHHUB, name: 'WatchHub', desc: 'Official services (where to watch)' },
  { url: OPENSUBS, name: 'OpenSubtitles v3', desc: 'Subtitles' },
];

export function normalizeUrl(u) {
  let s = (u || '').trim();
  if (s.startsWith('stremio://')) s = 'https://' + s.slice('stremio://'.length);
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  if (!/manifest\.json(\?.*)?$/.test(s)) s = s.replace(/\/+$/, '') + '/manifest.json';
  return s;
}
const base = (transportUrl) => (/^keyed:\/\//.test(transportUrl) ? keyedBase[transportUrl.slice(8)] || '' : transportUrl.replace(/\/manifest\.json(\?.*)?$/, ''));

async function getJSON(url, ms = 12000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}

const cache = new Map();
async function cached(url, ms) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.v;
  const v = await getJSON(url, ms);
  cache.set(url, { t: Date.now(), v });
  if (cache.size > 300) cache.delete(cache.keys().next().value); // bounded memory
  return v;
}

export async function installAddon(url) {
  const transportUrl = normalizeUrl(url);
  const manifest = await getJSON(transportUrl);
  if (!manifest || !manifest.id || !manifest.resources) throw new Error('bad manifest');
  return { transportUrl, id: manifest.id, manifest };
}

const resName = (r) => (typeof r === 'string' ? r : r && r.name);
function supports(addon, resource, type, id) {
  const m = addon.manifest;
  const r = (m.resources || []).find((x) => resName(x) === resource);
  if (!r) return false;
  const types = (typeof r === 'object' && r.types) || m.types || [];
  if (type && types.length && !types.includes(type)) return false;
  const prefixes = (typeof r === 'object' && r.idPrefixes) || m.idPrefixes;
  if (id && prefixes && prefixes.length && !prefixes.some((p) => id.startsWith(p))) return false;
  return true;
}
const active = (addons) => addons.filter((a) => !a.disabled && (!a.keyed || hasKeyedKey(a.keyed)));

export function catalogsOf(addons) {
  const out = [];
  for (const a of active(addons)) for (const c of a.manifest.catalogs || []) {
    const req = (c.extra || []).filter((e) => e.isRequired).map((e) => e.name);
    if (req.length) continue; // needs search/genre to work
    out.push({ addon: a, ...c });
  }
  return out;
}

export async function fetchCatalog(addon, type, id, extra = {}) {
  if (addon.transportUrl === OPEN_MOVIES_URL) return openMoviesMetas();
  const ex = Object.entries(extra).filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const url = `${base(addon.transportUrl)}/catalog/${type}/${encodeURIComponent(id)}${ex ? '/' + ex : ''}.json`;
  const j = await cached(url);
  return (j.metas || []).map((m) => ({ ...m, type: m.type || type }));
}

async function openMoviesMetas() {
  const metas = await Promise.all(OPEN_MOVIES.map(async (o) => {
    try { const m = await getMeta('movie', o.id, DEFAULT_ADDONS); return { ...m, id: o.id, type: 'movie' }; }
    catch { return { id: o.id, type: 'movie', name: o.name, releaseInfo: o.year }; }
  }));
  return metas;
}

export async function search(addons, q) {
  const cats = [];
  for (const a of active(addons)) for (const c of a.manifest.catalogs || [])
    if ((c.extra || []).some((e) => e.name === 'search') || (c.extraSupported || []).includes('search')) cats.push({ a, c });
  const res = await Promise.allSettled(cats.map(({ a, c }) => fetchCatalog(a, c.type, c.id, { search: q })));
  const seen = new Set(); const out = [];
  res.forEach((r) => { if (r.status === 'fulfilled') for (const m of r.value) if (!seen.has(m.id)) { seen.add(m.id); out.push(m); } });
  return out;
}

// Warm the metadata cache as soon as a title is tapped, so the page (and its trailer) can start sooner.
export function prefetchMeta(type, id) {
  if (!/^tt\d+/.test(id || '')) return;
  cached(`${base(CINEMETA)}/meta/${type}/${encodeURIComponent(id)}.json`)
    .catch(() => {});
}

export async function getMeta(type, id, addons) {
  for (const a of active(addons)) {
    if (!supports(a, 'meta', type, id)) continue;
    try {
      const j = await cached(`${base(a.transportUrl)}/meta/${type}/${encodeURIComponent(id)}.json`);
      if (j && j.meta) return { ...j.meta, type: j.meta.type || type };
    } catch {}
  }
  throw new Error('no meta');
}

// ---------- streams ----------
// Fast fetching, as done by AIOStreams/Nuvio/Seren: every add-on is asked in parallel with a short timeout, the
// answer is returned as soon as there is "enough" (or a deadline passes), and add-ons that are still busy keep
// filling a short-lived cache so opening the same title or episode again is instant.
const STREAM_TTL = 45 * 60 * 1000;
const STREAM_TIMEOUT = 5000; // per request; add-ons that keep timing out get a shorter one
const STREAM_DEADLINE = 3500; // return what is there after this long, if anything
const streamCache = new Map(); // key -> { t, v }
const inflight = new Map(); // key -> Promise
const STATS_KEY = 'm-app:addonStats';
let stats = null; // transportUrl -> { ms, fails }
const loadStats = async () => {
  if (stats) return stats;
  try { stats = JSON.parse((await AsyncStorage.getItem(STATS_KEY)) || '{}') || {}; } catch { stats = {}; }
  return stats;
};
let statsT = null;
const noteAddon = (url, ms, ok) => {
  if (!stats) return;
  const o = stats[url] || { ms: 0, fails: 0 };
  o.ms = o.ms ? Math.round(o.ms * 0.6 + ms * 0.4) : ms;
  o.fails = ok ? 0 : Math.min(o.fails + 1, 10);
  stats[url] = o;
  clearTimeout(statsT);
  statsT = setTimeout(() => AsyncStorage.setItem(STATS_KEY, JSON.stringify(stats)).catch(() => {}), 1500);
};
// Add-ons that failed 3 times in a row are still asked, but with a short timeout and without being waited for.
export const addonIsSlow = (url) => !!(stats && stats[url] && stats[url].fails >= 3);
export const addonStats = () => ({ ...(stats || {}) });

const empty = () => ({ direct: [], external: [], torrents: [] });
const hasAny = (s) => s.direct.length || s.external.length || s.torrents.length;
const hd = (x) => /(2160|1440|1080)p|4k/i.test(`${x.name || ''} ${x.title || ''} ${x.description || ''}`);
// "Enough to choose from": a few HD links, or plenty of links of any kind.
const enough = (s) => s.direct.length + s.torrents.length >= 12 || (s.direct.filter(hd).length + s.torrents.filter(hd).length) >= 4;

const cacheKey = (type, id, addons) => `${type}:${id}:${active(addons).map((a) => a.transportUrl).join('|')}`;
const memo = (k) => { const h = streamCache.get(k); return h && Date.now() - h.t < STREAM_TTL && hasAny(h.v) ? h.v : null; };
const store = (k, v) => {
  if (!hasAny(v)) return;
  streamCache.set(k, { t: Date.now(), v });
  if (streamCache.size > 60) streamCache.delete(streamCache.keys().next().value);
};

// Fetches every add-on in the background; resolves with the final lists when all have answered (or given up).
// onUpdate(partial) fires every time one add-on answers.
function fetchAll(type, id, addons, { onUpdate, signal } = {}) {
  const direct = [], external = [], torrents = [];
  const snap = () => ({ direct: [...direct], external: [...external], torrents: [...torrents] });
  const jobs = active(addons).filter((a) => supports(a, 'stream', type, id)).map(async (a) => {
    if (a.transportUrl === OPEN_MOVIES_URL) {
      const o = OPEN_MOVIES.find((x) => x.id === id);
      if (o) {
        const all = [...o.urls.map((u) => u[1]), OPEN_BASE + o.file + '.mp4'];
        o.urls.forEach(([label, url], i) => direct.push({ addon: 'Open Movies', name: 'Blender · CC BY', title: `${o.name} · ${label}`, url,
          fallbacks: all.filter((x) => x !== url), builtinRank: 100 - i }));
        onUpdate?.(snap());
      }
      return;
    }
    const u = `${base(a.transportUrl)}/stream/${type}/${encodeURIComponent(id)}.json`;
    const slow = addonIsSlow(a.transportUrl);
    for (let attempt = 0; attempt < (slow ? 1 : 2); attempt++) { // one retry: cold add-on caches often answer empty first
      if (signal?.aborted) return;
      if (attempt) await new Promise((r) => setTimeout(r, 800));
      const t0 = Date.now();
      let j;
      try { j = await getJSON(u, slow ? 2500 : STREAM_TIMEOUT); } catch { noteAddon(a.transportUrl, Date.now() - t0, false); continue; }
      noteAddon(a.transportUrl, Date.now() - t0, true);
      const list = j?.streams || [];
      if (!list.length) continue;
      for (const s of list) {
        if (isTorrentStream(s)) { const tt = normalizeTorrent(s, a.manifest.name); if (tt) torrents.push(tt); continue; }
        if (s.url && /^https?:/i.test(s.url)) direct.push({ ...s, addon: a.manifest.name });
        else if (s.externalUrl && /^https?:/i.test(s.externalUrl)) external.push({ ...s, addon: a.manifest.name });
      }
      if (!signal?.aborted) onUpdate?.(snap());
      return;
    }
  });
  return { all: Promise.all(jobs).then(snap), snap };
}

// Returns { direct: [...], external: [...], torrents: [...] } as soon as there is enough to choose from, after
// STREAM_DEADLINE with whatever arrived, or when every add-on is done. onUpdate keeps firing for add-ons that
// answer later; the final full list is cached for the next open.
export async function getStreams(type, id, addons, { onUpdate, signal, wait = 'early' } = {}) {
  await loadStats();
  const k = cacheKey(type, id, addons);
  const hit = memo(k);
  if (hit) { onUpdate?.(hit); return hit; }
  if (inflight.has(k)) { // a prefetch is already running: join it
    const v = await inflight.get(k);
    if (signal?.aborted) return empty();
    onUpdate?.(v);
    return v;
  }
  let notify = null;
  const { all, snap } = fetchAll(type, id, addons, { signal, onUpdate: (p) => { onUpdate?.(p); notify?.(p); } });
  const done = all.then((v) => { if (!signal?.aborted) store(k, v); return v; }); // a cancelled fetch is partial: don't cache it
  if (wait !== 'early') return done;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => { if (settled) return; settled = true; clearTimeout(tm); notify = null; resolve(v); };
    notify = (p) => { if (enough(p)) finish(p); };
    const tm = setTimeout(() => { const p = snap(); if (hasAny(p)) finish(p); }, STREAM_DEADLINE);
    done.then(finish, () => finish(snap()));
  });
}

// Fetches streams ahead of time (title page opened, next episode coming up) so pressing play is instant.
export function prefetchStreams(type, id, addons) {
  if (!id) return;
  const k = cacheKey(type, id, addons);
  if (memo(k) || inflight.has(k)) return;
  const p = loadStats().then(() => fetchAll(type, id, addons).all).then((v) => { store(k, v); return v; }, () => empty())
    .finally(() => inflight.delete(k));
  inflight.set(k, p);
}

// extra: { videoHash, videoSize, filename } — Stremio subtitle extras; OpenSubtitles uses the hash to put exact
// matches for this very file first.
export async function getSubtitles(type, id, addons, langs, extra) {
  const out = [];
  const ex = extra ? Object.entries(extra).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&') : '';
  await Promise.all(active(addons).filter((a) => supports(a, 'subtitles', type, id)).map(async (a) => {
    try {
      if (a.keyed === 'wyzie') { for (const s of await wyzieSubs(type, id)) out.push({ ...s, addon: a.manifest.name }); return; }
      const j = await getJSON(`${base(a.transportUrl)}/subtitles/${type}/${encodeURIComponent(id)}${ex ? '/' + ex : ''}.json`);
      for (const s of j.subtitles || []) if (s.url) out.push({ ...s, addon: a.manifest.name });
    } catch {}
  }));
  const rank = (l) => { const i = langs.indexOf(l); return i < 0 ? 99 : i; };
  return out.sort((x, y) => rank(x.lang) - rank(y.lang));
}

export function streamQuality(s) {
  if (s.builtinRank) return 10000 + s.builtinRank;
  const txt = `${s.name || ''} ${s.title || ''} ${s.description || ''}`;
  const m = txt.match(/(2160|1440|1080|720|576|480|360)p/i) || (/4k/i.test(txt) && ['', '2160']);
  return m ? +m[1] : 0;
}

// Kids filter: Cinemeta has no rating data, so kids profiles use genres.
const KID_OK = ['Animation', 'Family'];
const KID_BAD = ['Horror', 'Crime', 'War', 'Thriller', 'Mystery'];
export function allowedFor(profile, meta) {
  if (!profile || profile.maturity === 'adult' && !profile.kids) return true;
  const g = meta.genres || meta.genre || [];
  if (profile.kids || profile.maturity === 'all') return g.some((x) => KID_OK.includes(x)) && !g.some((x) => KID_BAD.includes(x));
  if (profile.maturity === 'teen') return !g.includes('Horror');
  return true;
}
