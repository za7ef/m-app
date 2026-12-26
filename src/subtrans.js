// Subtitle translation into the app language, keeping every cue's timing.
// Engines: 'gemini' (the user's own API key, more natural) or 'google' (no key).
// Work is done in batches ordered around the playback position: the batch under the playhead first, then forward,
// then what's behind. focus(pos) after a seek re-orders the queue. Finished batches are cached on the device.
import AsyncStorage from '@react-native-async-storage/async-storage';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const LANG_NAMES = { ar: 'Arabic (natural Modern Standard Arabic, as used in professional subtitles)', en: 'English' };
const BATCH = { gemini: 60, google: 100 };
const GOOGLE_CHARS = 4500; // per request (gtx rejects or throttles larger bodies)
const GOOGLE_GAP = 1500; // ms between Google requests

export class TransError extends Error {
  constructor(code, msg) { super(msg || code); this.code = code; } // key | rate | network | bad | model
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function hashStr(s) { // small stable hash for cache keys
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

async function timedFetch(url, opts = {}, ms = 45000) {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); }
  catch { throw new TransError('network'); }
  finally { clearTimeout(tm); }
}

// ---- Gemini ----
// Thinking off as far as each generation allows: 2.x takes thinkingBudget:0, 3.x rejects it (400) and takes
// thinkingLevel:'minimal'. Shared by the probe and real requests so a model that passes the probe also translates.
const thinkCfg = (model) => (/^gemini-2\./.test(model || '') ? { thinkingBudget: 0 } : /^gemini-3/.test(model || '') ? { thinkingLevel: 'minimal' } : null);
async function geminiCall(key, model, contents, gen) { // POST generateContent; a 400 about thinking -> once more without it
  const send = (withThink) => {
    const tc = withThink ? thinkCfg(model) : null;
    return timedFetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents, generationConfig: { ...gen, ...(tc ? { thinkingConfig: tc } : {}) } }),
    }, gen.maxOutputTokens ? 15000 : 45000);
  };
  let r = await send(true);
  if (r.status === 400 && thinkCfg(model)) {
    const body = await r.clone().text().catch(() => '');
    if (/thinking/i.test(body)) r = await send(false);
  }
  return r;
}
async function geminiBatch(texts, lang, key, model) {
  const input = {};
  texts.forEach((t, i) => { input[String(i + 1)] = t; });
  const prompt = `You translate movie/TV subtitles into ${LANG_NAMES[lang] || lang}.
Translate naturally, like a professional subtitler: keep the tone, slang and meaning, keep names as they are, keep it short enough to read on screen.
Input is a JSON object of numbered subtitle lines. Return ONLY a JSON object with exactly the same keys, each value the translation of that key's line.
Keep the same number of line breaks (\\n) inside each value. Never merge, split, skip or add keys.

${JSON.stringify(input)}`;
  const r = await geminiCall(key, model || GEMINI_MODEL, [{ role: 'user', parts: [{ text: prompt }] }], { temperature: 0.3, responseMimeType: 'application/json' });
  if (r.status === 429) throw new TransError('rate');
  if (r.status === 404) throw new TransError('model', 'HTTP 404'); // model retired / not offered to this key: re-pick
  if (r.status === 400 || r.status === 401 || r.status === 403) {
    const body = await r.text().catch(() => '');
    if (/no longer available|not found|is not supported/i.test(body)) throw new TransError('model', body.slice(0, 160));
    if (/API_KEY|api key|PERMISSION_DENIED|UNAUTHENTICATED/i.test(body) || r.status !== 400) throw new TransError('key', body.slice(0, 160));
    throw new TransError('bad', body.slice(0, 160));
  }
  if (!r.ok) throw new TransError(r.status >= 500 ? 'rate' : 'bad', 'HTTP ' + r.status); // 5xx = overloaded: retry like a rate limit
  const j = await r.json().catch(() => null);
  const txt = j?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  let out;
  try { out = JSON.parse(txt.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new TransError('bad', 'not JSON'); }
  return texts.map((t, i) => (typeof out[String(i + 1)] === 'string' && out[String(i + 1)].trim() ? out[String(i + 1)] : null));
}

// Checks the user's key and picks a free Flash text model it can use (names change over time, so ask the API).
// -> { ok: true, model } | { ok: false, code: 'key' | 'network' }
const MODEL_PREF = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-lite-latest', 'gemini-flash-latest'];
// A model can be listed by /models yet answer 404 for new keys, so each candidate is probed with a tiny request.
async function probeModel(key, model) { // -> 'ok' | 'model' | 'key' | 'rate' | 'network'
  let r;
  try {
    r = await geminiCall(key, model, [{ role: 'user', parts: [{ text: 'Reply with: ok' }] }], { temperature: 0.3, responseMimeType: 'application/json', maxOutputTokens: 16 });
  } catch { return 'network'; }
  if (r.ok) return 'ok';
  if (r.status === 429) return 'rate'; // the model exists; the key is just busy
  const body = await r.text().catch(() => '');
  if (r.status === 404 || /no longer available|not found|is not supported/i.test(body)) return 'model';
  if (r.status === 401 || r.status === 403 || /API_KEY|api key|PERMISSION_DENIED|UNAUTHENTICATED/i.test(body)) return 'key';
  return 'model';
}
// -> { ok: true, model } | { ok: false, code: 'key' | 'network' | 'model' }. skip: models already known to fail.
export async function validateGeminiKey(key, skip = []) {
  if (!key) return { ok: false, code: 'key' };
  let r;
  try { r = await timedFetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } }, 15000); }
  catch { return { ok: false, code: 'network' }; }
  if (r.status === 400 || r.status === 401 || r.status === 403) return { ok: false, code: 'key' };
  if (!r.ok) return { ok: false, code: 'network' };
  const j = await r.json().catch(() => null);
  const names = (j?.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => String(m.name || '').replace(/^models\//, ''));
  const extra = names.filter((n) => /flash/.test(n) && !/(image|tts|audio|live|preview|exp|thinking|embedding)/.test(n))
    .sort((a, b) => (parseFloat(b.split('-')[1]) || 0) - (parseFloat(a.split('-')[1]) || 0)); // newest generation first
  const cands = [...new Set([...MODEL_PREF, ...extra])].filter((m) => !skip.includes(m));
  for (const m of cands.slice(0, 8)) {
    const res = await probeModel(key, m);
    if (res === 'ok' || res === 'rate') return { ok: true, model: m };
    if (res === 'key' || res === 'network') return { ok: false, code: res };
  }
  return { ok: false, code: 'model' };
}

// Source file for machine translation. Target-language file present -> show it as-is (direct). Else English, else the
// most translation-friendly other language, most downloads first. -> { sub, direct } | null
const L2 = { ara: 'ar', eng: 'en', spa: 'es', fre: 'fr', fra: 'fr', tur: 'tr', por: 'pt', pob: 'pt', ger: 'de', deu: 'de', ita: 'it', dut: 'nl', nld: 'nl',
  rus: 'ru', pol: 'pl', rum: 'ro', ron: 'ro', ind: 'id', urd: 'ur', hin: 'hi', jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', per: 'fa', fas: 'fa', heb: 'he', gre: 'el', ell: 'el' };
const norm = (l) => { const x = String(l || '').toLowerCase().split(/[-_]/)[0]; return L2[x] || x; };
const SRC_PREF = ['en', 'es', 'fr', 'pt', 'de', 'it', 'tr', 'nl', 'ru', 'pl', 'ro', 'id'];
const dlOf = (x) => +(x.downloads ?? x.download_count ?? x.downloadCount ?? x.dl ?? 0) || 0;
// opts.forceTranslate: never return the target-language file (explicit Google/Gemini choice)
export function pickTranslateSource(list, target = 'ar', opts = {}) {
  const L = (list || []).map((x, i) => ({ x, i, l: norm(x.lang) })).filter((o) => o.x && o.x.url && o.l);
  const byDl = (a, b) => dlOf(b.x) - dlOf(a.x) || a.i - b.i;
  const direct = L.filter((o) => o.l === norm(target)).sort(byDl)[0];
  if (direct && !opts.forceTranslate) return { sub: direct.x, direct: true };
  const rank = (l) => { const i = SRC_PREF.indexOf(l); return i < 0 ? 99 : i; };
  const src = L.filter((o) => o.l !== norm(target)).sort((a, b) => rank(a.l) - rank(b.l) || byDl(a, b))[0];
  return src ? { sub: src.x, direct: false } : null;
}

// ---- Google Translate (no key) ----
async function googleText(q, lang) {
  const r = await timedFetch('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&dt=t&tl=' + encodeURIComponent(lang), {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: 'q=' + encodeURIComponent(q),
  }, 20000);
  if (r.status === 429) throw new TransError('rate');
  if (!r.ok) throw new TransError(r.status >= 500 || r.status === 403 ? 'rate' : 'bad', 'HTTP ' + r.status);
  const j = await r.json().catch(() => null);
  if (!Array.isArray(j?.[0])) throw new TransError('bad');
  return j[0].map((x) => x?.[0] || '').join('');
}
// Lines go as "[n] text" (one per line, inner line breaks as " / "), parsed back by number; only numbers that
// came back missing are asked again, once, as one small request. Requests over GOOGLE_CHARS are split.
const NUM_RE = /^\s*\[\s*(\d+)\s*\]\s*(.*)$/;
async function googleNumbered(items, lang) { // items: [[n, text]] -> Map n -> text
  const got = new Map();
  let chunk = [], len = 0;
  const flush = async () => {
    if (!chunk.length) return;
    const body = chunk.map(([n, t]) => `[${n}] ${t.replace(/\s*\n\s*/g, ' / ')}`).join('\n');
    chunk = []; len = 0;
    const out = await googleText(body, lang);
    for (const line of out.split('\n')) { const m = line.match(NUM_RE); if (m) got.set(+m[1], m[2].replace(/\s*\/\s*/g, '\n').trim()); }
  };
  for (const it of items) {
    const l = it[1].length + 8;
    if (len + l > GOOGLE_CHARS && chunk.length) { await flush(); await sleep(GOOGLE_GAP); }
    chunk.push(it); len += l;
  }
  await flush();
  return got;
}
export async function googleBatch(texts, lang) {
  const items = texts.map((t, i) => [i + 1, t]);
  const got = await googleNumbered(items, lang);
  const miss = items.filter(([n]) => !got.get(n));
  if (miss.length && miss.length < items.length) { // one retry for the gaps only
    await sleep(GOOGLE_GAP);
    try { const g2 = await googleNumbered(miss, lang); g2.forEach((v, n) => got.set(n, v)); } catch (e) { if (e.code === 'rate') throw e; }
  }
  return texts.map((_, i) => got.get(i + 1) || null);
}

// cues: [{start,end,text}], returns a controller. onUpdate(map index->text, {done,total}); onError(code) for UI.
export function createTranslator({ cues, lang, engine, apiKey, model, cacheId, onUpdate, onError, onModel }) {
  const size = BATCH[engine] || 25;
  const nb = Math.ceil(cues.length / size);
  const done = new Array(nb).fill(false);
  const tr = {};
  const ck = `subtr:${engine}:${lang}:${hashStr(cacheId + '|' + cues.length + '|' + (cues[0]?.text || ''))}`;
  let queue = [];
  let stopped = false;
  let running = false;
  let saveT = null;
  let good = 0, bad = 0; // batches translated / skipped this session (all skipped -> 'failed')
  let repicked = false;
  const failedB = {}; // batch -> attempts that came back unusable (not counted as done)

  const progress = () => ({ done: done.filter(Boolean).length, total: nb, failed: Object.keys(failedB).filter((b) => !done[b]).length, gaveUp: Object.keys(failedB).filter((b) => !done[b] && failedB[b] >= 3).length });
  const emit = () => onUpdate && onUpdate({ ...tr }, progress());
  const save = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => AsyncStorage.setItem(ck, JSON.stringify({ tr, done })).catch(() => {}), 1500);
  };
  const order = (pos) => {
    let at = cues.findIndex((c) => c.end >= pos);
    if (at < 0) at = cues.length - 1;
    const b0 = Math.max(0, Math.floor(at / size));
    const o = [];
    for (let b = b0; b < nb; b++) o.push(b);
    for (let b = b0 - 1; b >= 0; b--) o.push(b);
    queue = o.filter((b) => !done[b]);
  };

  async function run() {
    if (running) return;
    running = true;
    let backoff = 0;
    while (!stopped && queue.length) {
      const b = queue[0];
      if (done[b]) { queue.shift(); continue; }
      const from = b * size;
      const texts = cues.slice(from, from + size).map((c) => c.text);
      try {
        const out = engine === 'gemini' ? await geminiBatch(texts, lang, apiKey, model) : await googleBatch(texts, lang);
        if (stopped) break;
        out.forEach((t, i) => { if (t) tr[from + i] = t; });
        done[b] = true;
        if (queue[0] === b) queue.shift();
        backoff = 0; good++; delete failedB[b];
        onError && onError(null);
        emit(); save();
        if (engine === 'google') await sleep(GOOGLE_GAP);
      } catch (e) {
        if (stopped) break;
        const code = e?.code || 'network';
        if (code === 'model' && engine === 'gemini' && !repicked) { // model retired for this key: pick another, retry once
          repicked = true;
          const v = await validateGeminiKey(apiKey, [model || GEMINI_MODEL]).catch(() => null);
          if (stopped) break;
          if (v?.ok) { model = v.model; onModel && onModel(v.model); continue; }
          if (v?.code === 'key') { onError && onError('key'); stopped = true; break; }
        }
        if (code === 'model') { onError && onError('failed'); stopped = true; break; } // no usable model: say so, don't pretend
        onError && onError(code);
        if (code === 'key') { stopped = true; break; } // nothing to retry until the key is fixed
        if (code === 'bad') { // skip a batch the model mangled; original text stays
          queue.shift(); bad++; failedB[b] = (failedB[b] || 0) + 1;
          if (failedB[b] < 3) queue.push(b); // retry later, after the rest
          emit();
          if (!good && (bad >= 3 || !queue.length)) { onError && onError('failed'); stopped = true; break; } // nothing works: tell the user
          continue;
        }
        backoff = Math.min(60000, backoff ? backoff * 2 : (code === 'rate' ? 15000 : 5000));
        await sleep(backoff);
      }
    }
    running = false;
  }

  const ready = (async () => {
    try {
      const raw = await AsyncStorage.getItem(ck);
      if (raw) {
        const c = JSON.parse(raw);
        Object.assign(tr, c.tr || {});
        (c.done || []).forEach((d, i) => { if (d && i < nb) done[i] = true; });
      }
    } catch {}
    emit();
  })();

  return {
    // translate starting at this playback position (call again after a seek)
    async focus(pos) { await ready; if (stopped) return; order(pos || 0); run(); },
    // resolves when the batch that covers `pos` is translated (or after ms)
    async waitFor(pos, ms = 12000) {
      await ready;
      const at = Math.max(0, cues.findIndex((c) => c.end >= pos));
      const b = Math.floor(at / size);
      const t0 = Date.now();
      while (!stopped && !done[b] && !(failedB[b] >= 3) && Date.now() - t0 < ms) await sleep(250);
    },
    retry() { if (stopped) return; run(); },
    stop() { stopped = true; clearTimeout(saveT); AsyncStorage.setItem(ck, JSON.stringify({ tr, done })).catch(() => {}); },
    progress,
  };
}
