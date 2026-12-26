// Direct (embed) providers. Each one is a documented, keyless iframe player opened as-is in a WebView:
// no extraction, no captcha/protection bypass. Order = default fallback order.
// buildVidApiEmbedUrl stays in vidapi.js (unchanged URL shape since 1.4.x).
import { buildVidApiEmbedUrl } from './vidapi';

const q = (params) => params.filter(([, v]) => v !== undefined && v !== null && v !== '')
  .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const isTv = (type) => type === 'series' || type === 'tv';
const okId = (id) => /^(tt\d+|\d+)$/.test(String(id || ''));
const epOk = (s, e) => Number.isInteger(Number(s)) && Number(s) >= 1 && Number.isInteger(Number(e)) && Number(e) >= 1;
const at = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? String(Math.floor(Number(x))) : null);

// grace: ms after the page finishes loading to show any player sign (video / player iframe / stream request), else
// switch. Measured 2026-12-26 (load -> sign): VidAPI iframe ~0 s, Vidora <video> ~0.1 s, Viduki <video> ~1.6–1.8 s,
// BingeAPI not measurable from the server (bot page), so a safer value.
export const PROVIDERS = [
  { id: 'vidapi', name: 'VidAPI', grace: 2500, host: /^https:\/\/([a-z0-9-]+\.)*vaplayer\.ru(\/|$|\?)/i, precheck: true,
    build: ({ type, imdb, tmdb, season, episode, lang, startAt }) =>
      buildVidApiEmbedUrl({ type, id: imdb || tmdb, season, episode, lang, startAt }) },
  // https://vidora.ac — TMDB ids only; PLAYER_EVENT {event,currentTime,duration}; startAt=seconds.
  { id: 'vidora', name: 'Vidora', grace: 2500, host: /^https:\/\/([a-z0-9-]+\.)*vidora\.ac(\/|$|\?)/i,
    build: ({ type, tmdb, season, episode, startAt }) => {
      if (!/^\d+$/.test(String(tmdb || ''))) return null;
      const path = isTv(type) ? (epOk(season, episode) ? `/tv/${tmdb}/${Number(season)}/${Number(episode)}` : null) : `/movie/${tmdb}`;
      if (!path) return null;
      return `https://vidora.ac${path}?${q([['autoplay', 'true'], ['primaryColor', 'e52b24'], ['startAt', at(startAt)]])}`;
    } },
  // https://bingeapi.com/docs — TMDB or IMDb; events source:'bingeapi_player'; no start-time param, so the app
  // sends the documented 'seek' command once the player reports it is ready.
  { id: 'bingeapi', name: 'BingeAPI', grace: 3500, host: /^https:\/\/([a-z0-9-]+\.)*bingeapi\.st(\/|$|\?)/i, seekCmd: true,
    build: ({ type, imdb, tmdb, season, episode, lang }) => {
      const id = okId(tmdb) ? tmdb : imdb; if (!okId(id)) return null;
      const path = isTv(type) ? (epOk(season, episode) ? `/embed/tv/${id}/${Number(season)}/${Number(episode)}` : null) : `/embed/movie/${id}`;
      if (!path) return null;
      const sl = lang === 'ar' ? 'ara' : lang === 'en' ? 'eng' : null;
      return `https://bingeapi.st${path}?${q([['color', 'e52b24'], ['autoplay', '1'], ['sub_lang', sl], ['sub_os', sl ? '1' : null], ['resume', '0']])}`;
    } },
  // https://www.viduki.net — API 1 (multi server), TMDB or IMDb; events 'viduki:all-servers-failed' and MEDIA_DATA.
  { id: 'viduki', name: 'Viduki', grace: 4500, host: /^https:\/\/(www\.)?viduki\.net(\/|$|\?)/i,
    build: ({ type, imdb, tmdb, season, episode }) => {
      const id = okId(tmdb) ? tmdb : imdb; if (!okId(id)) return null;
      const path = isTv(type) ? (epOk(season, episode) ? `/1/tv/${id}/${Number(season)}/${Number(episode)}` : null) : `/1/movie/${id}`;
      if (!path) return null;
      return `https://www.viduki.net${path}?${q([['color', 'e52b24']])}`;
    } },
];
export const providerById = (id) => PROVIDERS.find((p) => p.id === id) || null;
export const providerName = (id) => providerById(id)?.name || 'VidAPI';

// Order to try: the provider last used for this title/episode first, then the default order.
export function providerOrder(lastId) {
  const first = providerById(lastId);
  return first ? [first.id, ...PROVIDERS.filter((p) => p.id !== first.id).map((p) => p.id)] : PROVIDERS.map((p) => p.id);
}

// Top-level navigation must stay on the current provider's host (ads cannot take the screen elsewhere).
export function isEmbedNav(url, providerId) {
  const u = String(url || '');
  if (u === 'about:blank') return true;
  const p = providerById(providerId);
  return p ? p.host.test(u) : PROVIDERS.some((x) => x.host.test(u));
}

// VidAPI answers 404 for a title it does not have; the others always answer 200 (checked inside their player).
// Network errors / timeouts count as "maybe": the player gets a chance.
export async function precheck(url, ms = 5000) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { method: 'GET', signal: ctl.signal }); return r.status !== 404 && r.status !== 410; }
  catch { return true; } finally { clearTimeout(tm); }
}
