// «شورتس»: full stories from the official YouTube channels of short-drama studios (one video = one whole story).
// Keyless: each channel's public RSS feed (latest 15 uploads). YouTube Shorts in the feed are trailers/promos
// and are left out. Played only through YouTube's official embed (IFrame API), branding untouched.
import AsyncStorage from '@react-native-async-storage/async-storage';

// verified 2026-12-26: official channel of the app/studio, posting full stories, embeddable (oEmbed 200)
export const CHANNELS = [
  { id: 'UC23wOTsr0ZZrZoyU2jWk6Kw', name: 'DramaBox' },
  { id: 'UCye-6fcPfF9h6IJPvs3Ob2w', name: 'DramaBox Prime' },
  { id: 'UCOIILLgKyzhtM-974ld1zgQ', name: 'DramaBox Top' },
  { id: 'UC1agiDBwuxrjoMNrwDOfNdA', name: 'ShortMax' },
  { id: 'UCYZWZ9iaXmYYPdbmL4fDHgA', name: 'GoodShort' },
  { id: 'UCdGvFACExdumHTZ-asW1v0A', name: 'FlexTV' },
  { id: 'UCL9SAkX2fqjOMqMiUVzQd2g', name: 'NetShort' },
  { id: 'UC_hRrpo7A9MpCr9D28BIZRw', name: 'DramaWave' },
  { id: 'UCaZ7lXHIPo8aU_b9VtmbjJw', name: 'My Drama' },
  { id: 'UCGxl3vUl6jXN9gAAbqzrqvA', name: 'FlickReels' },
  { id: 'UC3c-im_siSj-HyUYdV1n3cw', name: 'FlickReels ShortTV', ai: true }, // AI-generated stories (kept, own genre)
];

// genres from English title/description keywords, several allowed; nothing matched -> 'misc'
export const GENRES = [
  ['action', 'أكشن', /\b(fight|fighter|martial|kung ?fu|sword|warrior|war|soldier|army|mercenar|assassin|killer|gun|battle|dragon|god of|supreme|ss+-?rank|cultivat|power|system|awaken|mage|magic|superpower|bodyguard|special forces|commander)/i],
  ['romance', 'رومانسي', /\b(love|loved|lover|kiss|marr(y|ied|iage)|wedding|bride|groom|husband|wife|fianc|dating|fake date|crush|romance|obsess|pregnan|flirt|ceo|billionaire|alpha|luna|mate|heartbreak|divorce|ex-?wife|ex-?husband|sweetheart|in love|won'?t let (me|her) go)/i],
  ['horror', 'رعب', /\b(horror|ghost|haunt|demon|curse|zombie|vampire|undead|monster|nightmare|possess|exorc|creep|dead body|corpse)/i],
  ['revenge', 'انتقام', /\b(reveng|betray|cheat|framed|expos|pay the price|regret|mocked|humiliat|slap|begged|took (my|your)|fooled|ruin|payback|reborn)/i],
  ['fantasy', 'خيال', /\b(alpha|wolf|lycan|werewolf|mermaid|fairy|witch|immortal|time[- ]?travel|reincarnat|reborn|transmigr|king|queen|princess|prince|duke|palace|empire|genie|santa|magic)/i],
  ['mafia', 'مافيا', /\b(mafia|don\b|bratva|godfather|mob\b|gangster|cartel)/i],
  ['family', 'عائلة', /\b(mom|mommy|mother|dad|daddy|father|sons?|daughters?|twins?|kids?|child|children|family|grandson|grandma)\b/i],
];
export const GENRE_AI = ['ai', 'ذكاء اصطناعي'];
export const GENRE_MISC = ['misc', 'منوعات'];
export const genreLabel = (k) => (GENRES.find((g) => g[0] === k) || (k === 'ai' ? GENRE_AI : GENRE_MISC))[1];

function genresOf(title, desc, ai) {
  const txt = title + ' ' + String(desc || '').split('\n')[0].slice(0, 160); // title + first line only (the rest is channel boilerplate)
  let g = GENRES.filter(([, , re]) => re.test(txt)).map(([k]) => k);
  // "...the Horror Game" / "Final Boss" are game settings, not horror: drop horror when romance is there and the
  // only horror cue is the word inside a game phrase.
  if (g.includes('horror') && g.includes('romance') && /horror game|game of (death|horror)|final boss/i.test(txt)
    && !GENRES.find(([k]) => k === 'horror')[2].test(txt.replace(/horror game|game of (death|horror)/ig, ''))) g = g.filter((k) => k !== 'horror');
  if (ai) g.unshift('ai');
  return g.length ? g : ['misc'];
}

const unesc = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// '【Series Name】hook…' or 'Hook | DramaBox' -> a short display title
function cleanTitle(t) {
  let s = unesc(t).replace(/#\S+/g, '').replace(/\s*\|\s*(DramaBox|ReelShort|GoodShort|ShortMax|FlexTV|NetShort|DramaWave)\s*$/i, '');
  const br = s.match(/【([^】]+)】/);
  if (br) return br[1].trim();
  return s.replace(/^\s*(【?FULL】?|\[FULL\])\s*/i, '').trim();
}

function parseFeed(xml, ch) {
  const out = [];
  for (const e of xml.split('<entry>').slice(1)) {
    if (e.includes('/shorts/')) continue; // trailers / promos
    const id = (e.match(/<yt:videoId>([^<]+)/) || [])[1];
    if (!id) continue;
    const raw = unesc((e.match(/<title>([^<]*)/) || [])[1]);
    const desc = unesc((e.match(/<media:description>([\s\S]*?)<\/media:description>/) || [])[1] || '');
    const pub = (e.match(/<published>([^<]+)/) || [])[1] || '';
    const views = +((e.match(/<media:statistics views="(\d+)"/) || [])[1] || 0);
    out.push({ id, title: cleanTitle(raw) || raw, full: raw, channel: ch.name, cid: ch.id, ai: !!ch.ai, pub, views,
      thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, genres: genresOf(raw, desc, ch.ai) });
  }
  return out;
}

const CACHE = 'shorts.feed.v2'; // v2: 1.4.39 drops feeds cached with old genres
const TTL = 30 * 60 * 1000;
let mem = null;

// -> [{id,title,channel,cid,thumb,genres,pub,views}], newest first, de-duplicated
export async function loadShorts(force = false) {
  if (!force && mem && Date.now() - mem.at < TTL) return mem.items;
  if (!force) {
    try { const c = JSON.parse(await AsyncStorage.getItem(CACHE) || 'null'); if (c && Date.now() - c.at < TTL && c.items?.length) { mem = c; return c.items; } } catch {}
  }
  const parts = await Promise.all(CHANNELS.map(async (ch) => {
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + ch.id, { signal: ctl.signal });
      clearTimeout(tm);
      return r.ok ? parseFeed(await r.text(), ch) : [];
    } catch { return []; }
  }));
  const seen = new Set();
  const items = parts.flat().filter((v) => !seen.has(v.id) && seen.add(v.id)).sort((a, b) => (b.pub > a.pub ? 1 : b.pub < a.pub ? -1 : 0));
  if (items.length) { mem = { at: Date.now(), items }; AsyncStorage.setItem(CACHE, JSON.stringify(mem)).catch(() => {}); }
  else if (mem) return mem.items;
  return items;
}

// ---- per-device state: resume points, likes, saved list
const ST = 'shorts.state.v1';
let state = null;
const subs = new Set();
async function ensure() { if (!state) { try { state = JSON.parse(await AsyncStorage.getItem(ST) || 'null'); } catch {} state = state || { prog: {}, likes: {}, saved: {} }; } return state; }
let saveT = null;
function persist() { subs.forEach((f) => f(state)); clearTimeout(saveT); saveT = setTimeout(() => AsyncStorage.setItem(ST, JSON.stringify(state)).catch(() => {}), 800); }
export async function shortsState() { return ensure(); }
export function onShortsState(f) { subs.add(f); return () => subs.delete(f); }
// A series: { id, title, channel, episodes: [{ id, title }] }. Today every story is one full video, so a series
// with one episode; a later source (e.g. a YouTube playlist) can set v.series with more episodes.
export function seriesOf(v) {
  if (v?.series?.episodes?.length) return v.series;
  return { id: v.id, title: v.title, channel: v.channel, episodes: [{ id: v.id, title: v.title }] };
}

export async function setProgress(v, t, d) {
  await ensure();
  if (!d || t < 5) return;
  if (t > d - 20) { delete state.prog[v.id]; (state.done || (state.done = {}))[v.id] = 1; } // finished
  else state.prog[v.id] = { t: Math.floor(t), d: Math.floor(d), at: Date.now(), v: { id: v.id, title: v.title, full: v.full, channel: v.channel, cid: v.cid, thumb: v.thumb, genres: v.genres } };
  persist();
}
export async function toggleLike(v) { await ensure(); if (state.likes[v.id]) delete state.likes[v.id]; else state.likes[v.id] = { at: Date.now(), v: { id: v.id, title: v.title, full: v.full, channel: v.channel, cid: v.cid, thumb: v.thumb, genres: v.genres } }; persist(); }
export async function toggleSaved(v) { await ensure(); if (state.saved[v.id]) delete state.saved[v.id]; else state.saved[v.id] = { at: Date.now(), v: { id: v.id, title: v.title, full: v.full, channel: v.channel, cid: v.cid, thumb: v.thumb, genres: v.genres } }; persist(); }
// snapshots saved before a genre rule changed keep their old genres: use the current feed item when it is there,
// else recompute from the title (this is why «رعب» stayed on a story watched in 1.4.37)
const freshV = (v, all) => { const c = all && all.find((x) => x.id === v.id); return c ? { ...v, ...c } : { ...v, genres: genresOf(v.full || v.title || '', '', v.genres?.includes('ai')) }; };
export const continueList = (s, all) => Object.values(s?.prog || {}).sort((a, b) => b.at - a.at).map((p) => ({ ...freshV(p.v, all), resume: p.t, dur: p.d }));
// liked stories (older likes were saved as 1: looked up in the loaded list)
export const likedList = (s, all = []) => Object.entries(s?.likes || {}).map(([id, x]) => (x && x.v ? { ...freshV(x.v, all), at: x.at } : { ...(all.find((v) => v.id === id) || {}), at: 0 })).filter((v) => v.id).sort((a, b) => b.at - a.at);
export const savedList = (s, all) => Object.values(s?.saved || {}).sort((a, b) => b.at - a.at).map((p) => freshV(p.v, all));
// followed channels (the red + on the avatar): their stories join «متابَعة»
export async function toggleFollow(v) { await ensure(); state.follows = state.follows || {}; if (state.follows[v.cid]) delete state.follows[v.cid]; else state.follows[v.cid] = { at: Date.now(), name: v.channel }; persist(); }
export const followedList = (s, all = []) => (s?.follows ? all.filter((v) => s.follows[v.cid]) : []);

// ---- channel avatars: og:image of the channel page (first ~60 KB), cached 7 days
const AV = 'shorts.avatars.v1';
let avatars = null; const avSubs = new Set(); let avBusy = false;
export const avatarOf = (cid) => avatars?.[cid]?.u || null;
export const onAvatars = (f) => { avSubs.add(f); return () => avSubs.delete(f); };
export async function loadAvatars() {
  if (avBusy) return; avBusy = true;
  try {
    if (!avatars) { try { avatars = JSON.parse(await AsyncStorage.getItem(AV) || 'null') || {}; } catch { avatars = {}; } avSubs.forEach((f) => f()); }
    const old = CHANNELS.filter((c) => !avatars[c.id] || Date.now() - avatars[c.id].at > 7 * 864e5);
    if (!old.length) return;
    await Promise.all(old.map(async (c) => {
      try {
        const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 12000);
        const r = await fetch('https://www.youtube.com/channel/' + c.id, { signal: ctl.signal, headers: { Range: 'bytes=0-60000' } });
        const m = (await r.text()).match(/property="og:image" content="([^"]+)"/); clearTimeout(tm);
        if (m) avatars[c.id] = { u: m[1].replace(/=s\d+[^"]*$/, '=s120-c-k-c0x00ffffff-no-rj'), at: Date.now() };
      } catch {}
    }));
    AsyncStorage.setItem(AV, JSON.stringify(avatars)).catch(() => {}); avSubs.forEach((f) => f());
  } finally { avBusy = false; }
}

// ---- story titles in the app language: Google gtx, numbered lines, few requests per feed; cached per id+lang
const TR = 'shorts.titles.v1';
let trMap = null; const trSubs = new Set(); const trBusy = new Set();
export const onTitles = (f) => { trSubs.add(f); return () => trSubs.delete(f); };
export function titleOf(v, lang) { if (!v) return ''; const x = trMap?.[v.id + '|' + lang]; return x || v.title; }
export async function translateTitles(list, lang) {
  if (!lang || lang === 'en' || !list?.length || trBusy.has(lang)) return;
  trBusy.add(lang);
  try {
    if (!trMap) { try { trMap = JSON.parse(await AsyncStorage.getItem(TR) || 'null') || {}; } catch { trMap = {}; } trSubs.forEach((f) => f()); }
    const seen = new Set();
    const todo = list.filter((v) => v && v.id && v.title && !trMap[v.id + '|' + lang] && !seen.has(v.id) && seen.add(v.id) && !/[\u0600-\u06FF]/.test(v.title));
    const { googleBatch } = require('./subtrans');
    for (let i = 0; i < todo.length; i += 100) { // gtx splits these further by size; ~2 requests for a full feed
      const part = todo.slice(i, i + 100);
      let out; try { out = await googleBatch(part.map((v) => v.title), lang); } catch { break; }
      part.forEach((v, k) => { if (out[k]) trMap[v.id + '|' + lang] = out[k]; });
      trSubs.forEach((f) => f());
    }
    const keys = Object.keys(trMap); if (keys.length > 3000) for (const k of keys.slice(0, keys.length - 3000)) delete trMap[k];
    AsyncStorage.setItem(TR, JSON.stringify(trMap)).catch(() => {});
  } finally { trBusy.delete(lang); }
}

// ---- captions choice for the feed (kept on the device): {mode:'auto'|'off'|'track'|'tr', code, to, size}
const CCK = 'shorts.cc.v1';
export const ccPref = { v: { mode: 'auto' } };
AsyncStorage.getItem(CCK).then((x) => { try { const p = JSON.parse(x || 'null'); if (p && p.mode) ccPref.v = p; } catch {} }).catch(() => {});
export function setCcPref(p) { ccPref.v = p; AsyncStorage.setItem(CCK, JSON.stringify(p)).catch(() => {}); }
