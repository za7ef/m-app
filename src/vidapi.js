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
  var bDur = 0, bPos = 0;
  function send(o){ try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(o)); } catch (e) {} }
  window.addEventListener('message', function(e){
    var d = e.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (x) { return; } }
    if (d && d.__sahraObj && (d.__sahraObj.k === 'dbg' || d.__sahraObj.k === 'bar' || d.__sahraObj.k === 'fail' || d.__sahraObj.k === 'seen')) { send(d.__sahraObj); return; }
    if (d && (d.__sahra === 'touch' || d.__sahra === 'swipeDown' || d.__sahra === 'rotate')) { send({ k: d.__sahra }); return; }
    if (!d || typeof d !== 'object') return;
    // VidAPI {player_status, player_progress, player_duration} and Vidora {event, currentTime, duration}
    if (d.type === 'PLAYER_EVENT' && d.data) {
      var x = d.data;
      send({ k: 'ev', s: x.player_status || x.event, t: x.player_progress != null ? x.player_progress : x.currentTime, d: x.player_duration != null ? x.player_duration : x.duration });
      return;
    }
    // BingeAPI {source:'bingeapi_player', event, info}
    if (d.source === 'bingeapi_player') {
      var ev = d.event, info = d.info;
      if (ev === 'duration' && info > 0) { bDur = Number(info); return; }
      if (ev === 'error') { if (/all servers|no sources|not (be )?found|not available/i.test(String(info || ''))) send({ k: 'fail', why: String(info || '').slice(0, 80) }); return; }
      if (ev === 'time') { bPos = Number(info) || 0; send({ k: 'ev', s: 'timeupdate', t: bPos, d: bDur }); return; }
      if (ev === 'seek') { bPos = Number(info) || bPos; send({ k: 'ev', s: 'seeked', t: bPos, d: bDur }); return; }
      if (ev === 'play' || ev === 'pause' || ev === 'ended') { send({ k: 'ev', s: ev === 'play' ? 'playing' : ev === 'pause' ? 'paused' : 'completed', t: bPos, d: bDur }); return; }
      send({ k: 'alive' }); return; // serverchange, buffering, volume…: the player is up
    }
    // Viduki: every server failed
    if (d.type === 'viduki:all-servers-failed') { send({ k: 'fail', why: String(d.stage || '') }); return; }
    // Viduki / Vidora progress snapshot: the entry updated last holds {watched, duration}
    if (d.type === 'MEDIA_DATA' && d.data && typeof d.data === 'object') {
      var best = null;
      (function walk(o, depth){
        if (!o || typeof o !== 'object' || depth > 5) return;
        if (o.progress && typeof o.progress === 'object' && o.progress.duration > 0) {
          var lu = Number(o.last_updated) || 0;
          if (!best || lu >= best.lu) best = { lu: lu, t: Number(o.progress.watched) || 0, d: Number(o.progress.duration) };
        }
        for (var key in o) if (Object.prototype.hasOwnProperty.call(o, key)) walk(o[key], depth + 1);
      })(d.data, 0);
      if (best) send({ k: 'ev', s: 'timeupdate', t: best.t, d: best.d });
      return;
    }
  });
  // BingeAPI has no start-time URL option: the app asks for the documented 'seek' command once the player is up.
  window.__sahraSeek = function(sec){ try { window.postMessage({ source: 'bingeapi_player_command', command: 'seek', value: sec }, '*'); var f = document.querySelectorAll('iframe'); for (var i = 0; i < f.length; i++) f[i].contentWindow.postMessage({ source: 'bingeapi_player_command', command: 'seek', value: sec }, '*'); } catch (e) {} };
  // Fallback: if a <video> ever lives in this same-origin page, read its time (read-only).
  setInterval(function(){
    try { var v = document.querySelector('video'); if (v && v.duration > 0) send({ k: 'v', s: v.paused ? 'paused' : 'playing', t: v.currentTime, d: v.duration }); } catch (e) {}
  }, 5000);
})(); true;`;

// Parses a bridge message into { status, pos, dur } or null.
export function parseVidApiMsg(raw) {
  let m; try { m = JSON.parse(raw); } catch { return null; }
  if (m && (m.k === 'touch' || m.k === 'swipeDown' || m.k === 'rotate')) return { gesture: m.k };
  if (m && m.k === 'bar') { // where our own subtitle line sits: fractions of the player height (0 = top)
    const f = (x) => (Number.isFinite(Number(x)) ? Math.min(0.98, Math.max(0.3, Number(x))) : null);
    return { bar: { on: !!m.on, yOn: f(m.yOn), yOff: f(m.yOff) } };
  }
  if (m && m.k === 'dbg') return { dbg: { cap: String(m.cap || '').slice(0, 120), bar: String(m.bar || '').slice(0, 120) } };
  if (m && m.k === 'fail') return { fail: String(m.why || '') };
  if (m && m.k === 'alive') return { alive: true };
  if (m && m.k === 'seen') return { seen: String(m.w || '') };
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
      + 'video::-webkit-media-text-track-container{display:none!important}';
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

  // Subtitles follow their control bar: bar visible -> captions sit just above the seek bar; bar hidden -> near the
  // bottom edge. Their class names are unknown, so captions come from a list of common player selectors (one of them
  // matched in 1.4.23) and the bar is found by shape: a range input / progress / seek / controls element.
  var CAP = '.plyr__captions,.jw-captions,.vjs-text-track-display,.art-subtitle,.vds-captions,[data-media-captions],[class*="subtitle-text"],[class*="caption-text"],[class*="captions-display"]';
  var BAR = 'input[type=range],[class*="progress"],[class*="seek"],[class*="timeline"],[class*="scrubber"],[class*="control-bar"],[class*="controls"]';
  var lastAct = 0, told = false, applied = null, pend = null, pendAt = 0, rule = null;
  function seen(el){
    for (var n = el; n && n !== document.documentElement; n = n.parentElement) {
      var cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false;
    }
    var r = el.getBoundingClientRect();
    return r.width > 40 && r.bottom > 0 && r.top < innerHeight;
  }
  function barTop(){
    var best = null, list = document.querySelectorAll(BAR);
    for (var i = 0; i < list.length; i++) {
      var el = list[i], r = el.getBoundingClientRect();
      if (r.width < innerWidth * 0.3 || r.top < innerHeight * 0.45) continue; // only wide bars in the lower part
      if (!best || r.top < best.r.top) best = { el: el, r: r };
    }
    return best;
  }
  // Untransformed bottom of a caption box: offsetTop/offsetHeight ignore CSS transforms, so our own translateY
  // (or a transition in flight) never feeds back into the measurement.
  function layoutBottom(c){
    var p = c.offsetParent; if (!p) return null;
    return p.getBoundingClientRect().top + c.offsetTop + c.offsetHeight;
  }
  // Two fixed stylesheet rules, one per bar state, switched by a class on <html>. Every caption box (new cue
  // elements included) inherits the current one, so a new subtitle line never moves; only a bar show/hide does.
  var rules = null;
  function setRules(oShown, oHidden){
    var key = oShown + '|' + oHidden; if (rules === key) return; rules = key;
    try {
      if (!rule) { rule = document.createElement('style'); rule.id = '__sahraCapPos'; (document.head || document.documentElement).appendChild(rule); }
      var sel = CAP.split(',');
      var mk = function(pre, o){ return sel.map(function(x){ return pre + ' ' + x; }).join(',') + '{transform:translateY(' + o + 'px)!important;transition:none!important;animation:none!important}'; };
      rule.textContent = mk('html.sahra-bar', oShown) + mk('html:not(.sahra-bar)', oHidden);
    } catch (e) {}
  }
  var base = null, barY = null;
  function measure(caps, b){
    // the caption area's untransformed bottom, measured once (and again on rotation / when no value yet)
    if (base == null) for (var i = 0; i < caps.length; i++) { var lb = layoutBottom(caps[i]); if (lb != null && (base == null || lb > base)) base = lb; }
    if (b && seen(b.el)) barY = b.r.top;
    if (base == null) return;
    setRules(Math.round((barY != null ? barY - 10 : innerHeight - 110) - base), Math.round(innerHeight - 14 - base));
  }
  function place(force){
    var caps = document.querySelectorAll(CAP); if (!caps.length) return;
    var b = barTop(), shown = !!(b && seen(b.el));
    if (!b && Date.now() - lastAct < 3000) shown = true; // fallback: recent touch = controls up
    if (rules == null) { applied = shown; document.documentElement.classList.toggle('sahra-bar', shown); } // first run: no flash
    if (rules == null || force) measure(caps, b);
    // hysteresis: the bar state must hold for 150 ms before captions move
    if (!force) {
      if (shown === applied) { pend = null; return; }
      if (pend !== shown) { pend = shown; pendAt = Date.now(); setTimeout(place, 160); return; }
      if (Date.now() - pendAt < 150) return;
    }
    applied = shown; pend = null;
    if (shown && barY == null) measure(caps, b); // first time the bar is seen: learn where it sits
    document.documentElement.classList.toggle('sahra-bar', shown);
    if (!told) { told = true; try {
      var cn = function(el){ return el ? (el.tagName.toLowerCase() + '.' + String(el.className || '').split(' ').slice(0, 3).join('.')) : '-'; };
      sig2({ k: 'dbg', cap: cn(caps[0]), bar: b ? cn(b.el) : '-' });
    } catch (e) {} }
  }
  function sig2(o){
    try {
      if (window === window.top) { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
      else { window.top.postMessage({ __sahraObj: o }, '*'); }
    } catch (e) {}
  }
  function act(){ lastAct = Date.now(); setTimeout(function(){ place(); }, 30); }
  window.addEventListener('touchstart', act, { passive: true, capture: true });
  window.addEventListener('mousemove', act, { passive: true, capture: true });
  var q = false; function soon(){ if (q) return; q = true; setTimeout(function(){ q = false; place(); }, 60); }
  // For the app's own subtitle overlay: the bar state (same 150 ms hysteresis) plus where a line should sit with the
  // bar up / down, as fractions of this frame's height. Only the frame that holds the <video> reports.
  var rOn = null, rPend = null, rAt = 0, rSent = '';
  function report(){
    var v = document.querySelector('video'); if (!v) return;
    var b = barTop(), on = !!(b && seen(b.el));
    if (!b && Date.now() - lastAct < 3000) on = true;
    if (on !== rOn) {
      if (rPend !== on) { rPend = on; rAt = Date.now(); setTimeout(report, 160); return; }
      if (Date.now() - rAt < 150) return;
    }
    rOn = on; rPend = null;
    var r = v.getBoundingClientRect(), H = innerHeight || 1, picB = r.bottom;
    if (v.videoWidth && v.videoHeight && r.width && r.height) { var ph = Math.min(r.height, r.width * v.videoHeight / v.videoWidth); picB = r.top + (r.height + ph) / 2; }
    picB = Math.min(picB, H);
    var yOff = (picB - 14) / H, yOn = b && seen(b.el) ? Math.min(b.r.top - 10, picB - 14) / H : (picB - 70) / H;
    var key = (on ? 1 : 0) + '|' + yOn.toFixed(2) + '|' + yOff.toFixed(2);
    if (key === rSent) return; rSent = key;
    sig2({ k: 'bar', on: on, yOn: +yOn.toFixed(3), yOff: +yOff.toFixed(3) });
  }
  setInterval(report, 250);
  window.addEventListener('touchstart', function(){ setTimeout(report, 40); }, { passive: true, capture: true });
  window.addEventListener('resize', function(){ setTimeout(function(){ base = null; barY = null; rules = null; place(true); }, 300); });
  try { new MutationObserver(soon).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-controls', 'hidden'], subtree: true }); } catch (e) {}
  setInterval(function(){ place(); }, 250);

  // The provider's own "not available" page (read-only text check, any frame): tell the app at once so it switches.
  // Vidora: "No streams found." / "We couldn't find any working sources…"; Viduki: "Not Available";
  // BingeAPI: "This movie could not be found." Whole short lines only, so a single server's "Unavailable" tag
  // while the player is still trying others does not count.
  var FAIL = [/^no streams? found\\.?$/i, /couldn['\\u2019]t find (any|a) working sources?/i, /^not available\\.?$/i,
    /^media not found\\.?$/i, /(movie|title|episode|show) (could not|couldn['\\u2019]t) be found/i, /^(this )?episode (is )?not available/i,
    /^no (streaming )?sources? (found|available|yet)/i, /^404( not found)?$/i, /all servers (have )?failed/i];
  var failSent = false;
  function scanFail(){
    if (failSent || !document.body) return;
    var lines = String(document.body.innerText || '').split(/\\n+/);
    for (var i = 0; i < lines.length && i < 400; i++) {
      var l = lines[i].trim(); if (!l || l.length > 160) continue;
      for (var j = 0; j < FAIL.length; j++) if (FAIL[j].test(l)) { failSent = true; sig2({ k: 'fail', why: l.slice(0, 80) }); return; }
    }
  }
  var fq = false;
  try { new MutationObserver(function(){ if (fq) return; fq = true; setTimeout(function(){ fq = false; scanFail(); }, 300); }).observe(document.documentElement, { childList: true, subtree: true, characterData: true }); } catch (e) {}
  setInterval(scanFail, 1000);

  // Sign that a player is on the way (any frame, read-only): a <video>, a large iframe (the provider's player or its
  // own check, e.g. VidAPI's slider), a Cloudflare check, or a stream request (.m3u8/.mpd). The app uses it to tell
  // "empty page" (switch quickly) from "player loading" (wait up to 15 s).
  var seenSent = false;
  function scanSeen(){
    if (seenSent) return;
    try {
      var w = '';
      if (document.querySelector('video')) w = 'video';
      if (!w) { var fr = document.querySelectorAll('iframe'), W = innerWidth || 1, H = innerHeight || 1;
        for (var i = 0; i < fr.length; i++) { var s = fr[i].src || '', r = fr[i].getBoundingClientRect();
          if (/challenges\\.cloudflare\\.com/i.test(s)) { w = 'check'; break; }
          if (r.width >= W * 0.5 && r.height >= H * 0.3) { w = 'iframe'; break; } } }
      if (!w && window.performance && performance.getEntriesByType) { var es = performance.getEntriesByType('resource');
        for (var k = 0; k < es.length; k++) if (/\\.(m3u8|mpd)(\\?|$)/i.test(es[k].name)) { w = 'hls'; break; } }
      if (w) { seenSent = true; sig2({ k: 'seen', w: w }); }
    } catch (e) {}
  }
  setInterval(scanSeen, 250); scanSeen();
})(); true;`;
