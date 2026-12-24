// VidAPI embed URL builder. Uses the documented vaplayer.ru player endpoints.
export function buildVidApiEmbedUrl({ type, id, season, episode, lang = 'ar', startAt = 0 } = {}) {
  const mediaId = String(id || '').trim();
  if (!/^(tt\d+|\d+)$/.test(mediaId)) return null;
  const isTv = type === 'series' || type === 'tv';
  let path;
  if (isTv) {
    const sn = Number(season), ep = Number(episode);
    if (!Number.isInteger(sn) || sn < 0 || !Number.isInteger(ep) || ep < 1) return null;
    path = `/embed/tv/${encodeURIComponent(mediaId)}/${sn}/${ep}`;
  } else {
    path = `/embed/movie/${encodeURIComponent(mediaId)}`;
  }
  // Built by hand: React Native's URLSearchParams polyfill does not implement set() on every version.
  const params = [['autoplay', '1']];
  if (lang && lang !== 'off' && /^[a-z]{2,3}$/i.test(String(lang))) params.push(['ds_lang', String(lang)]);
  if (Number.isFinite(Number(startAt)) && Number(startAt) > 0) params.push(['resumeAt', String(Math.floor(Number(startAt)))]);
  params.push(['primaryColor', '#e52b24']);
  const query = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return `https://vaplayer.ru${path}?${query}`;
}

// Top-level navigation stays on the player host; ads cannot redirect the whole screen elsewhere.
export function isVidApiNav(url) {
  return /^https:\/\/([a-z0-9-]+\.)*vaplayer\.ru(\/|$|\?)/i.test(String(url || '')) || String(url || '') === 'about:blank';
}

// Read-only bridge for the documented VidAPI player events. The inner player posts
// {type:'PLAYER_EVENT', data:{player_status, player_progress, player_duration, ...}} to the vaplayer.ru page
// (our top frame). This only listens and forwards; it never touches the page, the player or its checks.
export const VIDAPI_BRIDGE_JS = `(function(){
  if (window.__sahraBridge) return; window.__sahraBridge = true;
  function send(o){ try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(o)); } catch (e) {} }
  window.addEventListener('message', function(e){
    var d = e.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (x) { return; } }
    if (!d || typeof d !== 'object' || d.type !== 'PLAYER_EVENT' || !d.data) return;
    send({ k: 'ev', s: d.data.player_status, t: d.data.player_progress, d: d.data.player_duration });
  });
  // Fallback: if a <video> ever lives in this same-origin page, read its time (read-only).
  setInterval(function(){
    try { var v = document.querySelector('video'); if (v && v.duration > 0) send({ k: 'v', s: v.paused ? 'paused' : 'playing', t: v.currentTime, d: v.duration }); } catch (e) {}
  }, 5000);
})(); true;`;

// Parses a bridge message into { status, pos, dur } or null.
export function parseVidApiMsg(raw) {
  let m; try { m = JSON.parse(raw); } catch { return null; }
  if (!m || (m.k !== 'ev' && m.k !== 'v')) return null;
  const pos = Number(m.t), dur = Number(m.d);
  if (!Number.isFinite(pos) || pos < 0) return null;
  return { status: typeof m.s === 'string' ? m.s : '', pos, dur: Number.isFinite(dur) && dur > 0 ? dur : 0 };
}
