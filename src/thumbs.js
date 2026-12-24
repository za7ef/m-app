// Scrub preview thumbnails (YouTube-style bubble above the seek bar).
// A separate, silent expo-video player is created only for the source URL; it never plays and only extracts frames
// (AVAssetImageGenerator on iOS, MediaMetadataRetriever on Android), so it works the same whether playback uses
// the native player or VLC. Formats the system can't decode (e.g. MKV on iOS, HLS on iOS) just show the time.
// Local torrent streams get "thumb=1" so the engine uses a tiny read-ahead and never starves the playback pieces.
import { createVideoPlayer } from 'expo-video';
import * as Network from 'expo-network';

const BUCKET = 5; // seconds: positions are rounded so nearby drags reuse one frame
const MAX = 120; // frames kept per title (LRU)

export function createThumbs(url, { headers, local, offline } = {}) {
  let player = null;
  let broken = false;
  const cache = new Map(); // bucket -> VideoThumbnail
  let seq = 0;
  let timer = null;
  let paused = false;
  const src = local ? url + (url.includes('?') ? '&' : '?') + 'thumb=1' : url;
  const ensure = () => {
    if (player || broken) return player;
    try { player = createVideoPlayer(headers ? { uri: src, headers } : { uri: src }); player.muted = true; }
    catch { broken = true; }
    return player;
  };
  const put = (b, th) => {
    cache.delete(b); cache.set(b, th);
    if (cache.size > MAX) cache.delete(cache.keys().next().value);
  };
  const gen = async (b) => {
    const p = ensure();
    if (!p) return null;
    try {
      const [th] = await p.generateThumbnailsAsync([b * BUCKET], { maxWidth: 320 });
      if (th) put(b, th);
      return th || null;
    } catch { return null; }
  };
  return {
    // Calls onFrame(thumbnail | null) for the position, debounced; only the latest request reports back.
    request(sec, onFrame) {
      paused = false;
      const b = Math.max(0, Math.round(sec / BUCKET));
      const hit = cache.get(b);
      clearTimeout(timer);
      if (hit) { put(b, hit); onFrame(hit); return; }
      // closest cached frame meanwhile, so the bubble isn't empty while dragging
      let near = null, nd = 1e9;
      for (const [k, v] of cache) { const d = Math.abs(k - b); if (d < nd) { nd = d; near = v; } }
      if (near && nd <= 12) onFrame(near);
      if (broken) return;
      const my = ++seq;
      timer = setTimeout(async () => {
        const th = await gen(b);
        if (my === seq && th) onFrame(th);
      }, 150);
    },
    cancel() { seq++; clearTimeout(timer); },
    pause() { paused = true; seq++; clearTimeout(timer); },
    // Sparse frames every 3 minutes in the background: only for downloaded files, or direct links on Wi-Fi.
    // Never for torrent streams (it would compete with playback for peers).
    async pregenerate(dur) {
      if (local || broken || !dur) return;
      if (!offline) {
        try { const n = await Network.getNetworkStateAsync(); if (n.type !== Network.NetworkStateType.WIFI) return; } catch { return; }
      }
      for (let t = 0; t < dur && !broken && !paused; t += 180) {
        const b = Math.round(t / BUCKET);
        if (!cache.has(b)) await gen(b);
        await new Promise((r) => setTimeout(r, 400));
      }
    },
    release() { seq++; clearTimeout(timer); broken = true; try { player?.release(); } catch {} player = null; cache.clear(); },
  };
}
