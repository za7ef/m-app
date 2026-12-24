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
