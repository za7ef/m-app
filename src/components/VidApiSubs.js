// Our own subtitles over the VidAPI player (their player is in a WebView we can't style or feed files to).
// Subtitles come from the enabled subtitle add-ons (OpenSubtitles, SubDL/SubSource when keyed), Arabic first.
// Timing: VidAPI's PLAYER_EVENT player_progress, interpolated with a local clock between events, frozen while
// paused, re-anchored on seeks. Position: one fixed spot with their bar up and one with it down (sent by the
// frame script), bottom-anchored so a new line never moves the text; no animation.
import React, { forwardRef, useImperativeHandle, useRef, useState, useEffect, useCallback } from 'react';
import { View, Modal, Pressable, ScrollView, ActivityIndicator, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Txt, Row } from './ui';
import { getSubtitles } from '../addons';
import { loadSubs } from '../subs';
import { t } from '../i18n';

const LANG_NAMES = { ara: 'العربية', ar: 'العربية', eng: 'English', en: 'English', fre: 'Français', fr: 'Français', tur: 'Türkçe', tr: 'Türkçe', spa: 'Español', es: 'Español', urd: 'اردو', ind: 'Indonesia', ger: 'Deutsch', jpn: '日本語', kor: '한국어' };
const RANK = { ara: 0, ar: 0, eng: 1, en: 1 };
const STOPPED = /^(paused|pause|completed|ended|end|stopped|buffering|waiting|idle)$/i;
const SIZES = { small: 15, medium: 19, large: 24, xl: 30 };

const VidApiSubs = forwardRef(function VidApiSubs({ type, videoId, addons, settings }, ref) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null); // null = not loaded yet
  const [sel, setSel] = useState(null);
  const [cues, setCues] = useState([]);
  const [loading, setLoading] = useState(false);
  const [offset, setOffset] = useState(0); // seconds; positive = subtitles later
  const [text, setText] = useState('');
  const [bar, setBar] = useState({ on: false, yOn: null, yOff: null });
  const [height, setHeight] = useState(0);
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
      setList(l.map((x, i) => ({ x, i })).sort((a, b) => r(a.x) - r(b.x) || a.i - b.i).map((o) => o.x).slice(0, 60));
    }).catch(() => alive && setList([]));
    return () => { alive = false; };
  }, [open, videoId]);

  const choose = useCallback(async (sub) => {
    const id = ++req.current;
    setSel(sub); setCues([]); setText('');
    if (!sub) return;
    setLoading(true);
    try { const c = await loadSubs(sub.url); if (id === req.current) setCues(c); } catch { if (id === req.current) setCues([]); }
    if (id === req.current) setLoading(false);
  }, []);

  // display tick: state only changes when the line changes
  useEffect(() => {
    if (!cues.length) return;
    let last = null;
    const iv = setInterval(() => {
      if (!clock.current.has) return;
      const at = now() - offRef.current, cs = cuesRef.current;
      let tx = '';
      for (let i = 0; i < cs.length; i++) { const c = cs[i]; if (at >= c.start && at <= c.end) { tx = c.text; break; } if (c.start > at + 30) break; }
      if (tx !== last) { last = tx; setText(tx); }
    }, 120);
    return () => clearInterval(iv);
  }, [cues]);

  const y = bar.on ? (bar.yOn ?? 0.8) : (bar.yOff ?? 0.95);
  const bottom = Math.max(6, Math.round((1 - y) * (height || 0)));
  const fs = SIZES[settings.subSize] || 19;
  const label = (x) => `${LANG_NAMES[x.lang] || x.lang || '?'} · ${x.addon || ''}`;

  return (
    <>
      <View pointerEvents="none" onLayout={(e) => setHeight(e.nativeEvent.layout.height)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 45, elevation: 45 }}>
      {sel && text ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom, alignItems: 'center' }}>
          <Text style={{ color: settings.subColor || '#fff', fontSize: fs, textAlign: 'center', fontWeight: '600',
            backgroundColor: settings.subBg === 'solid' ? 'rgba(0,0,0,0.85)' : settings.subBg === 'dim' ? 'rgba(0,0,0,0.45)' : 'transparent',
            textShadowColor: '#000', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 }, paddingHorizontal: 6, borderRadius: 4 }}>{text}</Text>
        </View>
      ) : null}
      </View>
      <Modal visible={open} transparent animationType="slide" supportedOrientations={['portrait', 'landscape']} onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={() => setOpen(false)} />
        <View style={{ backgroundColor: '#1b1b1d', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 12, paddingBottom: 26, maxHeight: '70%' }}>
          <Row gap={8} style={{ paddingHorizontal: 16, marginBottom: 8 }}>
            <Txt bold size={17} style={{ flex: 1, color: '#fff' }}>{t('vaSubs')}</Txt>
            {!list || loading ? <ActivityIndicator color="#fff" /> : null}
          </Row>
          {/* timing offset */}
          <Row gap={10} style={{ paddingHorizontal: 16, paddingBottom: 10, alignItems: 'center' }}>
            <Txt size={13} style={{ color: '#bbb', flex: 1 }}>{t('vaSubSync')}</Txt>
            <Pressable onPress={() => setOffset((o) => Math.round((o - 0.5) * 10) / 10)} hitSlop={8} style={btn}><Txt bold style={{ color: '#fff' }}>−0.5</Txt></Pressable>
            <Txt bold style={{ color: '#fff', minWidth: 54, textAlign: 'center' }}>{(offset > 0 ? '+' : '') + offset.toFixed(1)}s</Txt>
            <Pressable onPress={() => setOffset((o) => Math.round((o + 0.5) * 10) / 10)} hitSlop={8} style={btn}><Txt bold style={{ color: '#fff' }}>+0.5</Txt></Pressable>
            <Pressable onPress={() => setOffset(0)} hitSlop={8} style={btn}><Ionicons name="refresh" size={16} color="#fff" /></Pressable>
          </Row>
          <ScrollView>
            <Pressable onPress={() => { choose(null); setOpen(false); }} style={row}>
              <Txt style={{ color: '#fff', flex: 1 }}>{t('vaSubOff')}</Txt>
              {!sel ? <Ionicons name="checkmark" size={20} color="#e52b24" /> : null}
            </Pressable>
            {(list || []).map((x, i) => (
              <Pressable key={(x.id || x.url) + i} onPress={() => { choose(x); setOpen(false); }} style={row}>
                <Txt style={{ color: '#fff', flex: 1 }} numberOfLines={1}>{label(x)}</Txt>
                {sel && sel.url === x.url ? <Ionicons name="checkmark" size={20} color="#e52b24" /> : null}
              </Pressable>
            ))}
            {list && !list.length ? <Txt style={{ color: '#aaa', padding: 16 }}>{t('vaSubNone')}</Txt> : null}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
});

const btn = { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.12)' };
const row = { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 0.5, borderBottomColor: 'rgba(255,255,255,0.08)' };

export default VidApiSubs;
