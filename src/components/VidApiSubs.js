// Our own subtitles over the VidAPI player (their player is in a WebView we can't style or feed files to).
// Subtitles come from the enabled subtitle add-ons (OpenSubtitles, SubDL/SubSource when keyed), Arabic first.
// Timing: VidAPI's PLAYER_EVENT player_progress, interpolated with a local clock between events, frozen while
// paused, re-anchored on seeks. Position: one fixed spot with their bar up and one with it down (sent by the
// frame script), bottom-anchored so a new line never moves the text; no animation.
import React, { forwardRef, useImperativeHandle, useRef, useState, useEffect, useCallback } from 'react';
import { View, Pressable, ActivityIndicator, Text, TextInput, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Txt, Row } from './ui';
import { getSubtitles, hasKeyedKey } from '../addons';
import { Sheet, Opt } from './PlayerSheet';
import { loadSubs } from '../subs';
import { t, isRTL, CONTENT_LANGS, getLang } from '../i18n';
import { createTranslator, validateGeminiKey } from '../subtrans';
import { useStore } from '../store';

const ISO3 = { ar: 'ara', en: 'eng', fr: 'fre', es: 'spa', tr: 'tur', ur: 'urd', hi: 'hin', id: 'ind', de: 'ger', ja: 'jpn', ko: 'kor' };
const RANK = { ara: 0, ar: 0, eng: 1, en: 1 };
const STOPPED = /^(paused|pause|completed|ended|end|stopped|buffering|waiting|idle)$/i;
const SIZES = { small: 15, medium: 19, large: 24, xl: 30 };

const isEn = (l) => l === 'eng' || l === 'en';
const dlOf = (x) => +(x.downloads ?? x.download_count ?? x.downloadCount ?? x.dl ?? 0) || 0;
// best English file for machine translation: most downloads (when the add-on gives it), else the add-on's own order
function bestEnglish(list) {
  const en = (list || []).map((x, i) => ({ x, i })).filter((o) => isEn(o.x.lang));
  en.sort((a, b) => dlOf(b.x) - dlOf(a.x) || a.i - b.i);
  return en[0]?.x || null;
}

const VidApiSubs = forwardRef(function VidApiSubs({ type, videoId, addons, settings }, ref) {
  const { setSetting } = useStore();
  const [trEng, setTrEng] = useState(null); // 'google' | 'gemini' while a machine translation is the chosen track
  const [trMap, setTrMap] = useState({});
  const [trProg, setTrProg] = useState(null); // { done, total }
  const [trMsg, setTrMsg] = useState(null); // short on-screen notice (errors, fallback)
  const [askKey, setAskKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyErr, setKeyErr] = useState(null);
  const trCtl = useRef(null);
  const trFocus = useRef(0);
  const trMapRef = useRef(trMap); trMapRef.current = trMap;
  const msgT = useRef(null);
  const notice = (m) => { clearTimeout(msgT.current); setTrMsg(m); msgT.current = setTimeout(() => setTrMsg(null), 4500); };
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null); // null = not loaded yet
  const [sel, setSel] = useState(null);
  const [cues, setCues] = useState([]);
  const [loading, setLoading] = useState(false);
  const [offset, setOffset] = useState(0); // seconds; positive = subtitles later
  const [text, setText] = useState('');
  const [bar, setBar] = useState({ on: false, yOn: null, yOff: null });
  const [height, setHeight] = useState(0);
  const [level, setLevel] = useState(null); // null = add-on list, else the add-on name whose subtitles are listed
  const subAddons = (addons || []).filter((a) => !a.disabled && (!a.keyed || hasKeyedKey(a.keyed))
    && (a.manifest.resources || []).some((r) => (typeof r === 'string' ? r : r.name) === 'subtitles'));
  const inLevel = level && list ? list.filter((x) => x.addon === level) : [];
  const clock = useRef({ pos: 0, at: 0, playing: false, has: false });
  const req = useRef(0);
  const cuesRef = useRef(cues); cuesRef.current = cues;
  const offRef = useRef(offset); offRef.current = offset;

  const now = () => { const c = clock.current; return c.playing ? c.pos + (Date.now() - c.at) / 1000 : c.pos; };

  useImperativeHandle(ref, () => ({
    openPicker: () => setOpen(true),
    // m: parsed bridge message ({ status, pos, dur } or { bar })
    onMsg: (m) => {
      if (m?.bar) { setBar((b) => (b.on === m.bar.on && b.yOn === m.bar.yOn && b.yOff === m.bar.yOff ? b : m.bar)); return; }
      if (!m || !Number.isFinite(m.pos)) return;
      const c = clock.current, playing = !STOPPED.test(m.status || '');
      const drift = Math.abs(now() - m.pos);
      // small drift while playing: keep the smooth local clock; otherwise (pause, seek, first event) re-anchor
      if (!c.has || !playing || !c.playing || drift > 0.4 || m.status === 'seeked') { c.pos = m.pos; c.at = Date.now(); }
      c.playing = playing; c.has = true;
      if (trCtl.current && Math.abs(m.pos - trFocus.current) > 45) { trFocus.current = m.pos; trCtl.current.focus(m.pos); }
    },
  }), []);

  // load the list the first time the picker opens
  useEffect(() => {
    if (!open || list || !videoId) return;
    let alive = true;
    const langs = ['ara', 'eng', ...[settings.subLang, settings.subFallback].filter((l) => l && l !== 'off')];
    getSubtitles(type, videoId, addons, langs).then((l) => {
      if (!alive) return;
      const r = (x) => (RANK[x.lang] ?? 9);
      setList(l.map((x, i) => ({ x, i })).sort((a, b) => r(a.x) - r(b.x) || a.i - b.i).map((o) => o.x));
    }).catch(() => alive && setList([]));
    return () => { alive = false; };
  }, [open, videoId]);

  const choose = useCallback(async (sub) => {
    const id = ++req.current;
    setSel(sub); setCues([]); setText(''); if (!sub || !sub.__tr) setTrEng(null);
    if (!sub) return;
    setLoading(true);
    try { const c = await loadSubs(sub.url); if (id === req.current) setCues(c); } catch { if (id === req.current) setCues([]); }
    if (id === req.current) setLoading(false);
  }, []);

  // machine translation of the chosen English file (Google: no key; Gemini: the user's own key)
  const chooseTr = useCallback((engine) => {
    const src = bestEnglish(list);
    if (!src) { notice(t('trNoEnglish')); return; }
    if (engine === 'gemini' && !settings.geminiKey) { setAskKey(true); setKeyErr(null); return; }
    setTrEng(engine); setOpen(false); setLevel(null); setAskKey(false);
    choose({ ...src, __tr: engine });
  }, [list, settings.geminiKey, choose]);

  useEffect(() => {
    setTrMap({}); setTrProg(null);
    if (!trEng || !cues.length) return;
    const app = getLang() || 'ar';
    const ctl = createTranslator({ cues, lang: app === 'en' ? 'ar' : app, engine: trEng, apiKey: settings.geminiKey, model: settings.geminiModel,
      cacheId: 'va|' + type + '|' + videoId + '|' + (sel?.id || sel?.url || ''),
      onUpdate: (m, p) => { setTrMap(m); setTrProg(p); },
      onError: (e) => {
        if (!e) return;
        if (e === 'key') { notice(t('trErr_key') + ' ' + t('trFallbackEn')); return; }
        if (e === 'rate' || e === 'network') notice(t('trErr_' + e));
      } });
    trCtl.current = ctl;
    trFocus.current = now();
    ctl.focus(trFocus.current);
    return () => { ctl.stop(); if (trCtl.current === ctl) trCtl.current = null; };
  }, [trEng, cues, settings.geminiKey]);

  const saveKey = async () => {
    const k = keyDraft.trim();
    if (!k) return;
    setKeyBusy(true); setKeyErr(null);
    const r = await validateGeminiKey(k);
    setKeyBusy(false);
    if (!r.ok) { setKeyErr(r.code === 'key' ? t('trErr_key') : t('trErr_network')); return; }
    setSetting('geminiKey', k); setSetting('geminiModel', r.model);
    setKeyDraft(''); setAskKey(false);
    const src = bestEnglish(list);
    if (!src) { notice(t('trNoEnglish')); return; }
    setTrEng('gemini'); setOpen(false); setLevel(null);
    choose({ ...src, __tr: 'gemini' });
  };

  // display tick: state only changes when the line changes
  useEffect(() => {
    if (!cues.length) return;
    let last = null;
    const iv = setInterval(() => {
      if (!clock.current.has) return;
      const at = now() - offRef.current, cs = cuesRef.current;
      let tx = '';
      for (let i = 0; i < cs.length; i++) { const c = cs[i]; if (at >= c.start && at <= c.end) { tx = trMapRef.current[i] || c.text; break; } if (c.start > at + 30) break; }
      if (tx !== last) { last = tx; setText(tx); }
    }, 120);
    return () => clearInterval(iv);
  }, [cues]);

  const y = bar.on ? (bar.yOn ?? 0.8) : (bar.yOff ?? 0.95);
  const bottom = Math.max(6, Math.round((1 - y) * (height || 0)));
  const fs = SIZES[settings.subSize] || 19;

  return (
    <>
      <View pointerEvents="none" onLayout={(e) => setHeight(e.nativeEvent.layout.height)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 45, elevation: 45 }}>
      {trEng && trProg && trProg.total && trProg.done < trProg.total || trMsg ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 14, alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.65)' }}>
          <Text style={{ color: '#fff', fontSize: 13 }}>{trMsg || t('trPct').replace('{n}', String(Math.round(100 * trProg.done / trProg.total)))}</Text>
        </View>
      ) : null}
      {sel && text ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom, alignItems: 'center' }}>
          <Text style={{ color: settings.subColor || '#fff', fontSize: fs, textAlign: 'center', fontWeight: '600',
            backgroundColor: settings.subBg === 'solid' ? 'rgba(0,0,0,0.85)' : settings.subBg === 'dim' ? 'rgba(0,0,0,0.45)' : 'transparent',
            textShadowColor: '#000', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 }, paddingHorizontal: 6, borderRadius: 4 }}>{text}</Text>
        </View>
      ) : null}
      </View>
      <Sheet visible={open} onClose={() => { setOpen(false); setLevel(null); }} header={
        <View style={{ paddingHorizontal: 14, paddingTop: 6, paddingBottom: 8 }}>
          <Row gap={8}>
            <Txt bold style={{ color: '#fff', flex: 1 }}>{t('subTiming')}</Txt>
            {open && (!list || loading) ? <ActivityIndicator color="#fff" /> : null}
          </Row>
          <Row gap={8} style={{ marginTop: 8, flexWrap: 'wrap' }}>
            <TBtn label="-0.5" onPress={() => setOffset((o) => Math.round((o - 0.5) * 10) / 10)} />
            <View style={[stBtn, { minWidth: 70, alignItems: 'center', backgroundColor: 'transparent' }]}><Txt size={14} style={{ color: '#fff', writingDirection: 'ltr' }}>{(offset > 0 ? '+' : '') + offset.toFixed(1) + (t('secShort') || 's')}</Txt></View>
            <TBtn label="+0.5" onPress={() => setOffset((o) => Math.round((o + 0.5) * 10) / 10)} />
            {offset ? <TBtn label={t('reset')} onPress={() => setOffset(0)} /> : null}
          </Row>
          <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.15)', marginTop: 12 }} />
        </View>
      }>
        {level == null ? (
          <>
            <Opt label={t('off')} on={!sel} onPress={() => { choose(null); setOpen(false); }} />
            {subAddons.map((a) => {
              const n = list ? list.filter((x) => x.addon === a.manifest.name).length : null;
              return (
                <Pressable key={a.transportUrl} onPress={() => setLevel(a.manifest.name)} style={{ paddingVertical: 13, paddingHorizontal: 18 }}>
                  <Row gap={10}>
                    <Ionicons name={sel && !sel.__tr && sel.addon === a.manifest.name ? 'checkmark-circle' : 'albums-outline'} size={20} color={sel && sel.addon === a.manifest.name ? '#fff' : '#999'} />
                    <Txt style={{ color: '#fff', flex: 1 }} size={15} numberOfLines={1}>{a.manifest.name}</Txt>
                    {n != null ? <Txt size={13} style={{ color: '#aaa' }}>{n}</Txt> : null}
                    <Ionicons name="chevron-forward" size={18} color="#888" style={{ transform: [{ scaleX: isRTL() ? -1 : 1 }] }} />
                  </Row>
                </Pressable>
              );
            })}
            {!subAddons.length ? <Txt style={{ color: '#aaa', padding: 14 }}>{t('vaSubNone')}</Txt> : null}
            <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.15)', marginVertical: 6, marginHorizontal: 14 }} />
            <TrRow label={t('trGoogle')} on={trEng === 'google'} disabled={!list} onPress={() => chooseTr('google')} />
            <TrRow label={t('trGemini')} on={trEng === 'gemini'} disabled={!list} onPress={() => chooseTr('gemini')} />
            {askKey ? (
              <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
                <Txt size={13} style={{ color: '#bbb' }}>{t('geminiKeyHint')}</Txt>
                <Row gap={8} style={{ marginTop: 8 }}>
                  <TextInput value={keyDraft} onChangeText={setKeyDraft} placeholder="AIza…" placeholderTextColor="#777" autoCapitalize="none" autoCorrect={false} secureTextEntry
                    style={{ flex: 1, color: '#fff', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, textAlign: 'left', writingDirection: 'ltr' }} />
                  <Pressable onPress={saveKey} disabled={keyBusy}><View style={stBtn}>{keyBusy ? <ActivityIndicator color="#fff" /> : <Txt size={14} bold style={{ color: '#fff' }}>{t('save')}</Txt>}</View></Pressable>
                </Row>
                {keyErr ? <Txt size={13} style={{ color: '#ff7a7a', marginTop: 6 }}>{keyErr}</Txt> : null}
                <Pressable onPress={() => Linking.openURL('https://aistudio.google.com/apikey').catch(() => {})} style={{ marginTop: 8 }}>
                  <Txt size={13} style={{ color: '#8ab4ff' }}>{t('geminiGetKey')}</Txt>
                </Pressable>
              </View>
            ) : null}
          </>
        ) : (
          <>
            <Pressable onPress={() => setLevel(null)} style={{ paddingVertical: 12, paddingHorizontal: 18 }}>
              <Row gap={8}>
                <Ionicons name="chevron-back" size={18} color="#fff" style={{ transform: [{ scaleX: isRTL() ? -1 : 1 }] }} />
                <Txt bold style={{ color: '#fff' }}>{level}</Txt>
              </Row>
            </Pressable>
            {inLevel.map((x, i) => (
              <Opt key={(x.id || x.url) + i} label={langName(x.lang) + (x.release || x.title ? ' · ' + (x.release || x.title) : '')} on={!!sel && sel.url === x.url}
                onPress={() => { choose(x); setOpen(false); setLevel(null); }} />
            ))}
            {list && !inLevel.length ? <Txt style={{ color: '#aaa', padding: 14 }}>{t('noSubs')}</Txt> : null}
          </>
        )}
      </Sheet>
    </>
  );
});

function TrRow({ label, on, disabled, onPress }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={{ paddingVertical: 13, paddingHorizontal: 18, opacity: disabled ? 0.5 : 1 }}>
      <Row gap={10}>
        <Ionicons name={on ? 'checkmark-circle' : 'language-outline'} size={20} color={on ? '#fff' : '#999'} />
        <Txt style={{ color: '#fff', flex: 1 }} size={15} numberOfLines={1}>{label}</Txt>
      </Row>
    </Pressable>
  );
}
const stBtn = { backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8 };
function TBtn({ label, onPress }) {
  return <Pressable onPress={onPress}><View style={stBtn}><Txt size={14} bold style={{ color: '#fff' }}>{label}</Txt></View></Pressable>;
}
function langName(code) {
  const two = Object.keys(ISO3).find((k) => ISO3[k] === code) || code;
  const f = CONTENT_LANGS.find(([c]) => c === two);
  return f ? f[1] : (code || '?');
}

export default VidApiSubs;
