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
// Anything else (ads, intent://, market://, other sites) is refused for the top page.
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
    if (d && (d.__sahra === 'touch' || d.__sahra === 'swipeDown' || d.__sahra === 'rotate')) { send({ k: d.__sahra }); return; }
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
  if (m && (m.k === 'touch' || m.k === 'swipeDown' || m.k === 'rotate')) return { gesture: m.k };
  if (!m || (m.k !== 'ev' && m.k !== 'v')) return null;
  const pos = Number(m.t), dur = Number(m.d);
  if (!Number.isFinite(pos) || pos < 0) return null;
  return { status: typeof m.s === 'string' ? m.s : '', pos, dur: Number.isFinite(dur) && dur > 0 ? dur : 0 };
}

// Runs in every frame (the video lives in a cross-origin iframe).
// 1) Cosmetic only: iOS also draws the inline <video>'s own text-track cues, so subtitles appeared twice
//    (the player's styled line plus a faded copy under the controls). This hides the native cue rendering;
//    the player's own subtitle layer is untouched.
// 2) Passive touch watching (never preventDefault, never stops the event): any touch shows our back button,
//    a fast downward swipe closes the player. Inner frames hand the signal to the top page, which forwards it.
export const HIDE_NATIVE_CUES_JS = `(function(){
  if (window.__sahraFrame) return; window.__sahraFrame = true;
  try {
    var st = document.createElement('style'); st.id = '__sahraCues';
    st.textContent = 'video::cue{opacity:0!important;color:transparent!important;background:transparent!important;text-shadow:none!important}'
      + 'video::-webkit-media-text-track-container{display:none!important}'
      // portrait: lift the player's own caption layer above its control bar (common player class names; unverified
      // which one their player uses, since the live player sits behind a captcha)
      + '@media (orientation: portrait){.plyr__captions,.jw-captions,.vjs-text-track-display,.art-subtitle,.vds-captions,[data-media-captions],[class*="subtitle-text"],[class*="caption-text"],[class*="captions-display"]{transform:translateY(-56px)!important}}'
      // landscape: their captions sit around 75 % of the height; move them down toward the bottom edge
      + '@media (orientation: landscape){.plyr__captions,.jw-captions,.vjs-text-track-display,.art-subtitle,.vds-captions,[data-media-captions],[class*="subtitle-text"],[class*="caption-text"],[class*="captions-display"]{transform:translateY(14vh)!important}}';
    (document.head || document.documentElement).appendChild(st);
  } catch (e) {}
  function sig(k){
    try {
      if (window === window.top) { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ k: k })); }
      else { window.top.postMessage({ __sahra: k }, '*'); }
    } catch (e) {}
  }
  var y0 = 0, x0 = 0, t0 = 0, lastTouch = 0;
  var opt = { passive: true, capture: true };
  window.addEventListener('touchstart', function(e){
    var p = e.touches && e.touches[0]; if (!p) return;
    x0 = p.clientX; y0 = p.clientY; t0 = Date.now();
    if (t0 - lastTouch > 400) { lastTouch = t0; sig('touch'); }
  }, opt);
  window.addEventListener('touchend', function(e){
    var p = e.changedTouches && e.changedTouches[0]; if (!p) return;
    var dy = p.clientY - y0, dx = p.clientX - x0, dt = Date.now() - t0;
    if (dy > 120 && Math.abs(dx) < dy * 0.5 && dt < 600) sig('swipeDown');
  }, opt);
  // Their fullscreen button: on iPhone it opens Apple's native player (no subtitle menu). If it does, exit it right
  // away and ask the app to rotate to landscape instead. Untested against their live player.
  document.addEventListener('webkitbeginfullscreen', function(e){
    try { var v = e.target; setTimeout(function(){ try { v.webkitExitFullscreen && v.webkitExitFullscreen(); } catch (x) {} }, 0); } catch (x) {}
    sig('rotate');
  }, true);
  function fsChange(){
    var el = document.fullscreenElement || document.webkitFullscreenElement;
    if (!el) return;
    try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (x) {}
    sig('rotate');
  }
  document.addEventListener('fullscreenchange', fsChange, true);
  document.addEventListener('webkitfullscreenchange', fsChange, true);
  window.addEventListener('pointerdown', function(e){ if (e.pointerType !== 'touch' && Date.now() - lastTouch > 400) { lastTouch = Date.now(); sig('touch'); } }, opt);
})(); true;`;
