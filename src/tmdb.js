// TMDB (themoviedb.org) client: search categories, year filter, smarter Arabic search, cast and actor pages.
// Uses the v3 api_key from config (fine for client use; TMDB is credited in About). With no key, every
// function returns empty results and the screens fall back to what the app had before.
import { TMDB_KEY } from './config';
import { getLang } from './i18n';
import { translate } from './localize';

const API = 'https://api.themoviedb.org/3';
export const IMG = (p, size = 'w342') => (p ? `https://image.tmdb.org/t/p/${size}${p}` : null);
export const tmdbOn = () => !!TMDB_KEY;

const cache = new Map(); // url -> { at, data }
const TTL = 30 * 60 * 1000;
async function tget(path, params = {}, ms = 10000) {
  if (!TMDB_KEY) throw new Error('no key');
  const qs = Object.entries({ api_key: TMDB_KEY, ...params })
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const url = `${API}${path}?${qs}`;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.data;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    if (cache.size > 300) cache.clear();
    cache.set(url, { at: Date.now(), data });
    return data;
  } finally { clearTimeout(timer); }
}
const lang = () => (getLang() === 'en' ? 'en-US' : 'ar');

// TMDB item -> the app's meta shape. Its id is "tmdb:<type>:<id>"; openTmdb() turns it into the IMDb id on tap.
export function toMeta(x, forcedType) {
  const type = forcedType || (x.media_type === 'tv' ? 'series' : 'movie');
  const date = x.release_date || x.first_air_date || '';
  return {
    id: `tmdb:${type}:${x.id}`, tmdbId: x.id, type,
    name: x.title || x.name || x.original_title || x.original_name || '',
    altName: x.original_title || x.original_name || '',
    poster: IMG(x.poster_path), releaseInfo: date.slice(0, 4), year: +date.slice(0, 4) || 0,
    popularity: x.popularity || 0,
  };
}

// TMDB id -> IMDb id (cached), so titles open with the app's existing sources.
const imdbCache = new Map();
export async function imdbOf(type, tmdbId) {
  const k = type + tmdbId;
  if (imdbCache.has(k)) return imdbCache.get(k);
  const j = await tget(`/${type === 'series' ? 'tv' : 'movie'}/${tmdbId}/external_ids`);
  const id = j && j.imdb_id ? j.imdb_id : null;
  imdbCache.set(k, id);
  return id;
}
export const isTmdbMeta = (m) => typeof m?.id === 'string' && m.id.startsWith('tmdb:');

// Names in a script that's neither Latin nor the app language (e.g. Japanese titles in Arabic mode) are machine
// translated in one batched call per list; translate() caches per text.
const odd = (n) => n && !/[\u0600-\u06FF]/.test(n) && /[^\u0000-\u024F\s\d\p{P}\p{S}]/u.test(n);
export async function localizeNames(items) {
  const L = getLang(); if (!L || L === 'en') return items;
  const todo = items.filter((m) => odd(m.name));
  if (!todo.length) return items;
  try {
    const out = await translate(todo.map((m) => m.name.replace(/\n/g, ' ')).join('\n'), L);
    const parts = String(out).split('\n');
    if (parts.length === todo.length) todo.forEach((m, i) => { if (parts[i].trim()) m.name = parts[i].trim(); });
  } catch {}
  return items;
}

// ---- years --------------------------------------------------------------------------------------------
// value -> [from, to] (inclusive years). 'all' = no filter.
export function yearRange(v) {
  const now = new Date().getFullYear();
  if (!v || v === 'all') return null;
  if (v === 'this') return [now, now];
  if (v === 'last') return [now - 1, now - 1];
  if (v === 'recent') return [now - 4, now];
  if (/^\d{4}s$/.test(v)) { const d = +v.slice(0, 4); return [d, d + 9]; }
  if (v === 'old') return [1900, 1989];
  return null;
}
export const YEAR_OPTIONS = ['all', 'this', 'last', 'recent', '2020s', '2010s', '2000s', '1990s', 'old'];
export const inYears = (m, v) => { const r = yearRange(v); if (!r) return true; const y = m.year || +String(m.releaseInfo || '').slice(0, 4); return !!y && y >= r[0] && y <= r[1]; };

// ---- categories ---------------------------------------------------------------------------------------
// type 'movie' | 'series'; fixed = only that type (movies / series tiles).
export const CATEGORIES = [
  { id: 'movies', icon: 'film-outline', fixed: 'movie', q: {} },
  { id: 'series', icon: 'tv-outline', fixed: 'series', q: {} },
  { id: 'anime', icon: 'sparkles-outline', q: { with_genres: '16', with_original_language: 'ja' } },
  { id: 'asian', icon: 'globe-outline', q: { with_original_language: 'ko|ja|zh|th' } },
  { id: 'turkish', icon: 'moon-outline', q: { with_original_language: 'tr' } },
  { id: 'arabic', icon: 'chatbubbles-outline', q: { with_original_language: 'ar' } },
  { id: 'american', icon: 'star-outline', q: { with_origin_country: 'US' } },
  { id: 'indian', icon: 'musical-notes-outline', q: { with_original_language: 'hi|ta|te|ml' } },
  // genres: [movie genre id, tv genre id]
  { id: 'action', icon: 'flash-outline', genre: ['28', '10759'] },
  { id: 'horror', icon: 'skull-outline', genre: ['27', '9648'] },
  { id: 'comedy', icon: 'happy-outline', genre: ['35', '35'] },
  { id: 'drama', icon: 'heart-outline', genre: ['18', '18'] },
  { id: 'scifi', icon: 'planet-outline', genre: ['878', '10765'] },
  { id: 'documentary', icon: 'videocam-outline', genre: ['99', '99'] },
  { id: 'kids', icon: 'balloon-outline', genre: ['10751', '10762'] },
];

export async function discover(cat, type, page = 1, yearV = 'all') {
  const tv = type === 'series';
  const q = { ...(cat.q || {}) };
  if (cat.genre) q.with_genres = cat.genre[tv ? 1 : 0];
  const r = yearRange(yearV);
  if (r) {
    q[tv ? 'first_air_date.gte' : 'primary_release_date.gte'] = `${r[0]}-01-01`;
    q[tv ? 'first_air_date.lte' : 'primary_release_date.lte'] = `${r[1]}-12-31`;
  }
  const j = await tget(`/discover/${tv ? 'tv' : 'movie'}`, {
    ...q, page, language: lang(), sort_by: 'popularity.desc', include_adult: 'false',
    'vote_count.gte': cat.id === 'arabic' || cat.id === 'turkish' || cat.id === 'indian' ? 5 : cat.id === 'anime' ? 200 : 20,
  });
  return { items: (j.results || []).filter((x) => x.poster_path).map((x) => toMeta(x, type)), more: (j.page || 1) < Math.min(j.total_pages || 1, 500) };
}

// ---- smarter (Arabic) search --------------------------------------------------------------------------
export const hasArabic = (s) => /[\u0600-\u06FF]/.test(s);

// Arabic phonetics -> a few Latin spellings ("ذا لاين" -> "the line", "the lain", ...).
const WORDS = { 'ذا': 'the', 'ذي': 'the', 'ذ': 'the', 'اوف': 'of', 'أوف': 'of', 'آند': 'and', 'اند': 'and', 'إن': 'in', 'ان': 'in' };
const MAP = { 'ا': 'a', 'أ': 'a', 'إ': 'i', 'آ': 'a', 'ب': 'b', 'ت': 't', 'ث': 'th', 'ج': 'j', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'th',
  'ر': 'r', 'ز': 'z', 'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'g', 'ف': 'f', 'ق': 'q', 'ك': 'k',
  'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'ة': 'a', 'و': 'o', 'ي': 'i', 'ى': 'a', 'ئ': 'e', 'ؤ': 'o', 'ء': '', 'پ': 'p', 'ڤ': 'v', 'چ': 'ch', 'گ': 'g' };
function translitWord(w, alt) {
  if (WORDS[w]) return WORDS[w];
  let out = '';
  for (let i = 0; i < w.length; i++) {
    const c = w[i], last = i === w.length - 1, first = i === 0;
    if (c === 'ي') out += alt === 1 ? (last ? 'y' : 'ee') : alt === 2 ? 'ai' : (first ? 'y' : 'i');
    else if (c === 'و') out += alt === 1 ? 'oo' : alt === 2 ? 'u' : (first ? 'w' : 'o');
    else if (c === 'ق') out += alt === 1 ? 'k' : 'q';
    else if (c === 'ج') out += alt === 2 ? 'g' : 'j';
    else out += MAP[c] != null ? MAP[c] : c;
  }
  // "لاين" -> "lain": a common English "-ine/-ign" ending; add the e-ending in one variant
  if (alt === 2 && /ain$/.test(out)) out = out.replace(/ain$/, 'ine');
  return out;
}
export function translitVariants(q) {
  const words = q.trim().replace(/[\u064B-\u0652]/g, '').split(/\s+/).filter(Boolean);
  const set = new Set();
  // "اي" in the middle usually sounds like English "i" (لاين = line, تايم = time)
  set.add(words.map((w) => WORDS[w] || translitWord(w.replace(/(.)اي(.)/g, '$1ا$2'), 0).replace(/^(.)a(.)$/, '$1i$2e').replace(/^(.)a(.)(.)$/, '$1i$2$3')).join(' '));
  for (const alt of [0, 2, 1]) set.add(words.map((w) => translitWord(w, alt)).join(' '));
  return [...set].filter((s) => /[a-z]/i.test(s)).slice(0, 4);
}

async function translateToEn(q) {
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 5000);
    const r = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=ar&tl=en&dt=t&q=${encodeURIComponent(q)}`, { signal: ctl.signal });
    clearTimeout(tm);
    const j = await r.json();
    return (j[0] || []).map((x) => x[0]).join('').trim();
  } catch { return ''; }
}

// similarity 0..1 (normalized Levenshtein on lowercased, simplified strings)
const norm = (s) => String(s || '').toLowerCase().replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[^\p{L}\p{N} ]/gu, '').trim();
function sim(a, b) {
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a) || a.includes(b)) return 0.85;
  const m = a.length, n = b.length; if (Math.abs(m - n) > 12) return 0;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

async function multi(query, language) {
  try {
    const j = await tget('/search/multi', { query, language, include_adult: 'false' });
    return (j.results || []).filter((x) => (x.media_type === 'movie' || x.media_type === 'tv') && x.poster_path).map((x) => toMeta(x));
  } catch { return []; }
}

// Returns TMDB metas ranked by match + popularity. Arabic queries also try official Arabic titles (language=ar),
// Latin spellings of the sounds and a free translation; a typo fallback retries with fewer/shorter words.
export async function smartSearch(q, yearV = 'all') {
  q = q.trim();
  if (!TMDB_KEY || q.length < 2) return [];
  const cands = [q];
  const jobs = [multi(q, lang())];
  if (hasArabic(q)) {
    jobs.push(multi(q, 'ar'));
    for (const v of translitVariants(q)) { cands.push(v); jobs.push(multi(v, 'en-US')); }
    const en = await translateToEn(q);
    if (en && en.toLowerCase() !== q.toLowerCase()) { cands.push(en); jobs.push(multi(en, 'en-US')); }
  }
  let lists = await Promise.all(jobs);
  if (lists.every((l) => l.length < 3)) { // typo fallback
    const words = q.split(/\s+/);
    const extra = [];
    if (words.length > 1) extra.push(multi(words.slice(0, -1).join(' '), lang()), multi(words.sort((a, b) => b.length - a.length)[0], lang()));
    else if (q.length > 4) extra.push(multi(q.slice(0, -1), lang()), multi(q.slice(0, Math.ceil(q.length * 0.7)), lang()));
    lists = lists.concat(await Promise.all(extra));
  }
  const by = new Map();
  for (const l of lists) for (const m of l) {
    const score = Math.max(...cands.map((c) => Math.max(sim(c, m.name), sim(c, m.altName))));
    const prev = by.get(m.id);
    if (!prev || prev.score < score) by.set(m.id, { m, score });
  }
  return [...by.values()]
    .filter(({ m }) => inYears(m, yearV))
    .map(({ m, score }) => ({ m, rank: score * 3 + Math.log10(1 + m.popularity) }))
    .sort((a, b) => b.rank - a.rank)
    .map(({ m }) => m)
    .slice(0, 60);
}

// ---- cast & people ------------------------------------------------------------------------------------
// Cast for a title given its IMDb id (find -> credits).
export async function castFor(type, imdbId) {
  if (!TMDB_KEY || !/^tt\d+/.test(imdbId || '')) return [];
  const f = await tget(`/find/${imdbId}`, { external_source: 'imdb_id' });
  const hit = (type === 'series' ? f.tv_results : f.movie_results)?.[0] || f.movie_results?.[0] || f.tv_results?.[0];
  if (!hit) return [];
  const tv = !!(f.tv_results?.[0] && hit === f.tv_results[0]);
  const j = await tget(`/${tv ? 'tv' : 'movie'}/${hit.id}/${tv ? 'aggregate_credits' : 'credits'}`, { language: lang() });
  const cast = (j.cast || []).slice(0, 20).map((c) => ({ id: c.id, name: c.name, photo: IMG(c.profile_path, 'w185'),
    role: c.character || (c.roles && c.roles[0] && c.roles[0].character) || '' }));
  // names TMDB has no Arabic for (e.g. Turkish actors): one batched machine translation (cached), which writes them in Arabic letters
  const L = getLang();
  const todo = L && L !== 'en' ? cast.filter((c) => c.name && !hasArabic(c.name)) : [];
  if (todo.length) {
    try {
      const out = String(await translate(todo.map((c) => c.name).join('\n'), L)).split('\n');
      if (out.length === todo.length) todo.forEach((c, i) => { if (out[i].trim()) c.name = out[i].trim(); });
    } catch {}
  }
  return cast;
}

export async function person(id) {
  const [ar, en] = await Promise.all([
    tget(`/person/${id}`, { language: lang() }).catch(() => null),
    tget(`/person/${id}`, { language: 'en-US' }).catch(() => null),
  ]);
  const p = ar || en || {};
  // Arabic name: TMDB keeps translated names in also_known_as
  const arName = (p.also_known_as || []).find((n) => hasArabic(n));
  const L = getLang();
  let bio = (ar && ar.biography) || (en && en.biography) || '';
  let name = (L !== 'en' && arName) || p.name || '';
  if (L && L !== 'en') {
    if (bio && !hasArabic(bio)) bio = await translate(bio, L).catch(() => bio);
    if (name && !hasArabic(name)) name = await translate(name, L).catch(() => name);
  }
  return {
    id, name, latin: (en && en.name) || p.name || '',
    photo: IMG(p.profile_path, 'h632'), bio,
    born: p.birthday || '', place: p.place_of_birth || '',
  };
}

export async function personCredits(id) {
  const j = await tget(`/person/${id}/combined_credits`, { language: lang() });
  const seen = new Set(); const out = [];
  for (const x of j.cast || []) {
    if (!x.poster_path || (x.media_type !== 'movie' && x.media_type !== 'tv')) continue;
    if (x.media_type === 'tv' && (x.genre_ids || []).some((g) => g === 10767 || g === 10763)) continue; // talk / news shows
    const m = toMeta(x); if (seen.has(m.id)) continue; seen.add(m.id); out.push(m);
  }
  return localizeNames(out.sort((a, b) => b.popularity - a.popularity || b.year - a.year));
}

// ---- Library (المكتبة): combinable filters -------------------------------------------------------------
// genre ids per tab; 'anime' is special (animation + Japanese).
export const GENRES = {
  movie: [['18', 'drama'], ['28', 'action'], ['10749', 'romance'], ['12', 'adventure'], ['16', 'animation'], ['35', 'comedy'], ['80', 'crime'], ['99', 'documentary'],
    ['10751', 'family'], ['14', 'fantasy'], ['36', 'history'], ['27', 'horror'], ['10402', 'music'],
    ['9648', 'mystery'], ['878', 'scifi'], ['53', 'thriller'], ['10752', 'war'], ['37', 'western']],
  series: [['18', 'drama'], ['10759', 'actionAdventure'], ['16', 'animation'], ['35', 'comedy'], ['80', 'crime'], ['99', 'documentary'], ['10751', 'family'], ['10762', 'kids'], ['9648', 'mystery'], ['10764', 'reality'], ['10765', 'scifiFantasy'],
    ['10766', 'soap'], ['10768', 'warPolitics'], ['37', 'western']],
};
// origin: country code, or { lang } for language-based groups
export const ORIGINS = [
  ['US', 'US'], ['KR', 'KR'], ['arabic', { lang: 'ar' }], ['GB', 'GB'], ['JP', 'JP'], ['CN', 'CN'], ['IN', 'IN'], ['TR', 'TR'],
  ['FR', 'FR'], ['ES', 'ES'], ['DE', 'DE'], ['IT', 'IT'], ['CA', 'CA'], ['MX', 'MX'], ['BR', 'BR'], ['TH', 'TH'], ['PH', 'PH'],
  ['TW', 'TW'], ['HK', 'HK'], ['IR', 'IR'], ['RU', 'RU'],
];
export function libYears() {
  const now = new Date().getFullYear();
  const ys = []; for (let y = now; y >= now - 6; y--) ys.push(String(y));
  return ['all', ...ys, '2010s', '2000s', '1990s', '1980s', 'old'];
}
export const SORTS = ['popular', 'top', 'newest'];

// f = { tab: 'movie'|'series', genre: 'all'|id|'anime', origin: 'all'|key, year: 'all'|'2025'|'2010s'|'old', sort }
export async function browse(f, page = 1) {
  const tv = f.tab === 'series';
  const q = { page, language: lang(), include_adult: 'false', include_video: 'false' };
  if (f.genre === 'anime') { q.with_genres = '16'; q.with_original_language = 'ja'; }
  else if (f.genre && f.genre !== 'all') q.with_genres = f.genre;
  else if (tv) q.without_genres = '10763,10767'; // no news / talk shows
  if (f.origin && f.origin !== 'all') {
    const o = ORIGINS.find(([k]) => k === f.origin);
    if (o && typeof o[1] === 'object') q.with_original_language = o[1].lang;
    else if (o) q.with_origin_country = o[1];
  }
  let r = null;
  if (/^\d{4}$/.test(f.year || '')) r = [+f.year, +f.year];
  else if (f.year === 'old') r = [1900, 1979];
  else r = yearRange(f.year);
  const dk = tv ? 'first_air_date' : 'primary_release_date';
  if (r) { q[dk + '.gte'] = `${r[0]}-01-01`; q[dk + '.lte'] = `${r[1]}-12-31`; }
  if (f.sort === 'newest') {
    q.sort_by = `${dk}.desc`;
    if (!q[dk + '.lte']) q[dk + '.lte'] = new Date().toISOString().slice(0, 10); // not unreleased titles
    q['vote_count.gte'] = 3;
  } else if (f.sort === 'top') { q.sort_by = 'vote_average.desc'; q['vote_count.gte'] = q.with_original_language || q.with_origin_country ? 50 : 200; }
  else { q.sort_by = 'popularity.desc'; q['vote_count.gte'] = q.with_original_language || q.with_origin_country ? 3 : 10; }
  const j = await tget(`/discover/${tv ? 'tv' : 'movie'}`, q);
  const items = await localizeNames((j.results || []).filter((x) => x.poster_path && !x.adult).map((x) => toMeta(x, tv ? 'series' : 'movie')));
  return { items, more: (j.page || 1) < Math.min(j.total_pages || 1, 500) };
}

// IMDb id -> TMDB id (for VidAPI, which accepts either).
export async function tmdbIdOf(type, imdbId) {
  if (!TMDB_KEY || !/^tt\d+$/.test(imdbId || '')) return null;
  try {
    const f = await tget(`/find/${imdbId}`, { external_source: 'imdb_id' });
    const hit = (type === 'series' ? f.tv_results : f.movie_results)?.[0];
    return hit ? String(hit.id) : null;
  } catch { return null; }
}
