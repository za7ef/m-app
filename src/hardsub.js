// Sources with burned-in (hardcoded) subtitles and cinema cams, plus sources the user hid by hand.
// Detection is by the release name only: a release without a tag (e.g. some GalaxyTV WEBRips) can't be detected,
// which is why a source can also be hidden with a long press.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'm-app:hiddenSources';
let hidden = { ids: [], groups: [] }; // ids: infoHash or url; groups: "<metaId>|<release group>"
AsyncStorage.getItem(KEY).then((v) => { if (v) { try { const j = JSON.parse(v); hidden = { ids: j.ids || [], groups: j.groups || [] }; } catch {} } }).catch(() => {});
const save = () => AsyncStorage.setItem(KEY, JSON.stringify(hidden)).catch(() => {});

const SEP = '(?:^|[\\s.\\[\\](){}_+-])';
const END = '(?=$|[\\s.\\[\\](){}_+-])';
const HARDSUB = new RegExp(SEP + '(?:HC|HCSUBS?|HARD-?SUBS?|HARD-?SUBBED|HARD-?CODED|HARDCODED-?SUBS?|KOR-?SUBS?|KORSUBBED|BURNED-?IN|BURNT-?IN)' + END, 'i');
const HARDSUB_TEXT = /hard[\s-]?coded\s+(?:eng(?:lish)?\s+)?sub|burn(?:ed|t)[\s-]?in\s+sub|\bsubbed\b.*\bHC\b|\bHC\b.*\bsubbed\b/i;
const CAM = new RegExp(SEP + '(?:HD-?CAM|CAM-?RIP|CAM|HD-?TS|TELESYNC|TS-?RIP|TELECINE|HD-?TC|HQ-?CAM)' + END, 'i');
const CAM_TS = /[\s.[(_-]TS[\s.\])_-]/; // bare "TS" only between separators and in capitals

const text = (s) => [s.name, s.title, s.description, s.behaviorHints?.filename].filter(Boolean).join(' \n ');
export const isHardsub = (s) => { const x = text(s); return HARDSUB.test(x) || HARDSUB_TEXT.test(x); };
export const isCam = (s) => { const x = text(s); return CAM.test(x) || CAM_TS.test(x); };

// "Bad.Monkey.S01.720p.ATVP.WEBRip.x264-GalaxyTV[TGx]" -> "galaxytv"
export function releaseGroup(s) {
  const lines = [s.behaviorHints?.filename, ...(String(s.title || s.description || '').split('\n'))].filter(Boolean);
  for (const l of lines) {
    const m = /-([A-Za-z0-9]{2,20})(?:\s*\[[^\]]*\])?(?:\.(?:mkv|mp4|avi|m4v))?\s*$/.exec(l.trim());
    if (m && !/^(dl|rip|web|x26[45]|h26[45]|hevc|aac|ddp?\d?)$/i.test(m[1])) return m[1].toLowerCase();
  }
  return '';
}
const idOf = (s) => s.infoHash || s.url || '';

export const isHiddenByUser = (s, metaId) => {
  const id = idOf(s);
  if (id && hidden.ids.includes(id)) return true;
  const g = releaseGroup(s);
  return !!(g && metaId && hidden.groups.includes(metaId + '|' + g));
};
export function hideSource(s) { const id = idOf(s); if (id && !hidden.ids.includes(id)) { hidden.ids = [...hidden.ids, id].slice(-500); save(); } }
export function hideGroup(s, metaId) {
  const g = releaseGroup(s); if (!g || !metaId) return false;
  const k = metaId + '|' + g; if (!hidden.groups.includes(k)) { hidden.groups = [...hidden.groups, k].slice(-300); save(); }
  return true;
}
export const hiddenCount = () => hidden.ids.length + hidden.groups.length;
export function clearHidden() { hidden = { ids: [], groups: [] }; save(); }

// Applies the settings to one list. If everything would be hidden, the full list is kept and allHidden is set,
// so the screen can say why instead of showing "no sources".
function filterList(list, settings, metaId) {
  const offHS = settings.hideHardsub !== false, offCam = settings.hideCam !== false;
  const out = list.filter((s) => !isHiddenByUser(s, metaId) && !(offHS && isHardsub(s)) && !(offCam && isCam(s)));
  return out;
}
export function filterSources(s, settings, metaId) {
  if (!s) return s;
  const D = s.direct || [], TT = s.torrents || [];
  const d = filterList(D, settings, metaId), tt = filterList(TT, settings, metaId);
  if (!d.length && !tt.length && (D.length || TT.length)) return { ...s, hiddenCount: 0, allHidden: true };
  return { ...s, direct: d, torrents: tt, hiddenCount: D.length - d.length + TT.length - tt.length, allHidden: false };
}
