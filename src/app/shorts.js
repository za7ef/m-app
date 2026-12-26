// «شورتس» feed: full-screen vertical pager of whole stories. Snap paging, at most 3 players alive (current, next,
// previous; the rest show their thumbnail), the thumbnail stays until the player is really playing.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, FlatList, StyleSheet, ActivityIndicator, Pressable, Share, AppState, TextInput, ScrollView } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Txt, Row, Press, Glass } from '../components/ui';
import { Sheet } from '../components/PlayerSheet';
import YtShort from '../components/YtShort';
import ShortsTabs from '../components/ShortsTabs';
import { ccPref, setCcPref, toggleFollow, followedList, avatarOf, onAvatars, loadAvatars, titleOf, onTitles, translateTitles, likedList, seriesOf, loadShorts, shortsState, onShortsState, setProgress, toggleLike, toggleSaved, continueList, savedList, genreLabel } from '../shorts';
import { t, getLang, isRTL } from '../i18n';

const VIEW = { itemVisiblePercentThreshold: 60 };
const soundOn = { v: true }; // remembered for the session: once sound is allowed (a tap), new players start unmuted

export default function ShortsFeed() {
  const p = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [all, setAll] = useState(null);
  const [st, setSt] = useState(null);
  const [tab, setTab] = useState(p.tab === 'following' ? 'following' : 'foryou'); // following | foryou («الجميع» goes back to the list)
  const [genre] = useState(p.genre || null);
  const [h, setH] = useState(0);
  const [index, setIndex] = useState(0);
  const [appOn, setAppOn] = useState(true);
  const [similar, setSimilar] = useState(null);
  const [serMode, setSerMode] = useState(null); // { story, k }: feed = this series' episodes, then the stories after it
  const listRef = useRef(null);
  const anchor = useRef(p.start || null); // the story to open at
  useEffect(() => { loadShorts().then(setAll).catch(() => setAll([])); shortsState().then((s) => setSt({ ...s })); return onShortsState((s) => setSt({ ...s })); }, []);
  const [tick, bump] = useState(0);
  useEffect(() => { const a = onAvatars(() => bump((x) => x + 1)), b = onTitles(() => bump((x) => x + 1)); loadAvatars(); return () => { a(); b(); }; }, []);
  useEffect(() => { const sub = AppState.addEventListener('change', (x) => setAppOn(x === 'active')); return () => sub.remove(); }, []);

  const items = useMemo(() => {
    if (!all || !st) return null;
    let base = all;
    if (genre) base = base.filter((v) => v.genres.includes(genre));
    if (tab === 'following') {
      // started, in «قائمتي», or liked
      const extra = [...continueList(st, all), ...savedList(st, all), ...likedList(st, all), ...followedList(st, all)];
      const seen = new Set(); base = extra.filter((v) => !seen.has(v.id) && seen.add(v.id));
      if (!base.length) return [];
    } else {
      // «لك»: all channels mixed (round-robin over channels, newest first in each) instead of one channel's run
      const by = new Map(); for (const v of base) { if (!by.has(v.cid)) by.set(v.cid, []); by.get(v.cid).push(v); }
      const qs = [...by.values()]; const mix = [];
      for (let k = 0; mix.length < base.length; k++) for (const q of qs) if (q[k]) mix.push(q[k]);
      base = mix;
    }
    // the story we were asked to open goes first (if it isn't in this list, add it)
    const a = anchor.current;
    if (a) {
      const i = base.findIndex((v) => v.id === a);
      if (i > 0) base = [base[i], ...base.slice(0, i), ...base.slice(i + 1)];
      else if (i < 0) { const v = all.find((x) => x.id === a) || continueList(st, all).find((x) => x.id === a) || savedList(st, all).find((x) => x.id === a); if (v) base = [v, ...base]; }
    }
    if (serMode) {
      const sv = serMode.story, ser = seriesOf(sv);
      const eps = ser.episodes.map((e) => ({ ...sv, id: e.id, title: e.title || sv.title, thumb: `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`, series: ser, epOf: sv.id }));
      const at = base.findIndex((v) => v.id === sv.id);
      base = [...eps.slice(serMode.k), ...(at >= 0 ? base.slice(at + 1) : base.filter((v) => v.id !== sv.id))];
    }
    return base;
  }, [all, !!st, tab, genre, serMode]); // st changes (likes/progress) must not rebuild the list
  const firstTab = useRef(true);
  useEffect(() => { if (firstTab.current) { firstTab.current = false; return; } anchor.current = null; setSerMode(null); setIndex(0); listRef.current?.scrollToOffset?.({ offset: 0, animated: false }); }, [tab]);
  useEffect(() => { if (serMode) { setIndex(0); listRef.current?.scrollToOffset?.({ offset: 0, animated: false }); } }, [serMode]);

  const onViewable = useRef(({ viewableItems }) => { const v = viewableItems.find((x) => x.isViewable); if (v) { setIndex(v.index); anchor.current = v.item.id; } }).current;
  const lang = (getLang() || 'ar').split('-')[0];
  useEffect(() => { if (items?.length) translateTitles(items, lang); }, [items, lang]);

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }} onLayout={(e) => setH(e.nativeEvent.layout.height)}>
      {!items || !h ? <View style={s.center}><ActivityIndicator color="#fff" size="large" /></View>
        : !items.length ? <View style={s.center}><Txt style={{ color: '#aaa', textAlign: 'center', paddingHorizontal: 30 }}>{tab === 'following' ? t('shFollowEmpty') : t('shEmpty')}</Txt></View>
        : (
          <FlatList ref={listRef} data={items} keyExtractor={(v) => v.id} pagingEnabled showsVerticalScrollIndicator={false}
            decelerationRate="fast" snapToInterval={h} snapToAlignment="start" disableIntervalMomentum
            getItemLayout={(_, i) => ({ length: h, offset: h * i, index: i })}
            windowSize={5} initialNumToRender={2} maxToRenderPerBatch={2} removeClippedSubviews={false}
            onViewableItemsChanged={onViewable} viewabilityConfig={VIEW} extraData={tick}
            renderItem={({ item, index: i }) => (
              <Story v={item} h={h} lang={lang} title={titleOf(item, lang)} av={avatarOf(item.cid)} live={Math.abs(i - index) <= 1} active={appOn && i === index} st={st}
                onSimilar={() => setSimilar(item)}
                onSeries={(k) => { const sv = item.epOf ? (all.find((x) => x.id === item.epOf) || item) : item; anchor.current = null; setSerMode({ story: sv, k }); }}
                onEnd={() => { if (i + 1 < items.length) listRef.current?.scrollToIndex({ index: i + 1, animated: true }); }} />
            )} />
        )}
      <ShortsTabs tab={tab} onTab={(k) => (k === 'all' ? router.back() : setTab(k))} onClose={() => router.back()} />
      {genre ? <View style={{ position: 'absolute', top: insets.top + 46, alignSelf: 'center' }} pointerEvents="none"><Txt size={12} style={{ color: '#ddd' }}>{genreLabel(genre)}</Txt></View> : null}
      <Sheet visible={!!similar} onClose={() => setSimilar(null)} header={<Txt bold style={{ color: '#fff', paddingHorizontal: 18, paddingVertical: 8 }}>{t('shSimilar')}</Txt>}>
        {similar && all ? all.filter((v) => v.id !== similar.id && (v.cid === similar.cid || v.genres.some((g) => g !== 'misc' && similar.genres.includes(g)))).slice(0, 30).map((v) => (
          <Pressable key={v.id} onPress={() => {
            setSimilar(null);
            const i = items.findIndex((x) => x.id === v.id);
            if (i >= 0) listRef.current?.scrollToIndex({ index: i, animated: false });
            else { anchor.current = v.id; setTab('foryou'); setAll((a) => [...a]); setIndex(0); setTimeout(() => listRef.current?.scrollToOffset?.({ offset: 0, animated: false }), 0); }
          }} style={{ paddingVertical: 8, paddingHorizontal: 14 }}>
            <Row gap={10}>
              <Image source={{ uri: v.thumb }} style={{ width: 96, height: 54, borderRadius: 8 }} contentFit="cover" />
              <View style={{ flex: 1 }}>
                <Txt size={14} numberOfLines={2} style={{ color: '#fff' }}>{titleOf(v, lang)}</Txt>
                <Txt size={12} style={{ color: '#aaa', marginTop: 2 }}>{v.channel}</Txt>
              </View>
            </Row>
          </Pressable>
        )) : null}
      </Sheet>
    </View>
  );
}

function fmt(sec) { sec = Math.max(0, Math.floor(sec || 0)); const hh = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, x = sec % 60; return (hh ? hh + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); }

const Story = React.memo(function Story({ v: v0, h, lang, title, av, live, active, st, onSimilar, onEnd, onSeries }) {
  const series = useMemo(() => seriesOf(v0), [v0]);
  const [ep, setEp] = useState(() => Math.max(0, series.episodes.findIndex((e) => e.id === v0.id)));
  const [epsOpen, setEpsOpen] = useState(false);
  const [ccOpen, setCcOpen] = useState(false);
  const [ccInfo, setCcInfo] = useState(null);
  const v = useMemo(() => ({ ...v0, id: series.episodes[ep].id, title: series.episodes.length > 1 ? series.episodes[ep].title || v0.title : v0.title }), [v0, series, ep]);
  const insets = useSafeAreaInsets();
  const yt = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [shown, setShown] = useState(false); // first real frame seen: player becomes visible
  const [muted, setMuted] = useState(!soundOn.v);
  const [pos, setPos] = useState({ t: 0, d: 0 });
  const [err, setErr] = useState(null);
  const [barW, setBarW] = useState(1);
  const lastSave = useRef(0);
  const start = st?.prog?.[v.id]?.t || 0;
  const liked = !!st?.likes?.[v.id], saved = !!st?.saved?.[v.id], followed = !!st?.follows?.[v.cid];

  useEffect(() => { if (active) { yt.current?.cmd('mute', !soundOn.v); setMuted(!soundOn.v); } yt.current?.cmd(active ? 'play' : 'pause'); if (!active) setPlaying(false); }, [active, live]);
  useEffect(() => { if (!live) { setShown(false); setPlaying(false); } }, [live]);

  const onMsg = useCallback((m) => {
    if (m.ready && active) yt.current?.cmd('play');
    if (m.st != null) { setPlaying(m.st === 1); if (m.st === 1) setShown(true); }
    if (m.st === 0) { // ended: next episode of this series, else the next story
      setProgress(v, pos.d || 1, pos.d || 1);
      if (!v0.epOf && ep + 1 < series.episodes.length) { setShown(false); setPos({ t: 0, d: 0 }); setEp(ep + 1); } else onEnd && onEnd();
    }
    if (m.forcedMute) { setMuted(true); soundOn.v = false; }
    if (m.ccInfo) setCcInfo(m.ccInfo);
    if (m.err != null) setErr(m.err);
    if (m.t != null) {
      setPos({ t: m.t, d: m.d || 0 });
      if (Date.now() - lastSave.current > 5000) { lastSave.current = Date.now(); setProgress(v, m.t, m.d); }
    }
  }, [active, v, ep, series, pos.d, onEnd]);

  const tap = () => { if (muted) { setMuted(false); soundOn.v = true; yt.current?.cmd('mute', false); return; } yt.current?.cmd('toggle'); };
  const side = isRTL() ? { left: 10 } : { right: 10 };
  const frac = pos.d ? Math.min(1, pos.t / pos.d) : (st?.prog?.[v.id] ? st.prog[v.id].t / st.prog[v.id].d : 0);

  return (
    <View style={{ height: h, backgroundColor: '#000', overflow: 'hidden' }}>
      {/* full-bleed (TikTok style): the player fills the screen behind our tabs, rail and info. YouTube's own
          labels/logo stay visible (not covered on purpose; small overlap accepted). Black until it plays. */}
      {live && !err ? <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: shown ? 1 : 0 }} pointerEvents="none">
        <YtShort key={v.id} ref={yt} id={v.id} start={start} lang={lang} muted={!soundOn.v} ccPref={ccPref.v} onMsg={onMsg} />
      </View> : null}
      <Pressable style={StyleSheet.absoluteFill} onPress={tap} />
      {!playing && shown && !err ? <View style={s.center2} pointerEvents="none"><Ionicons name="play" size={64} color="rgba(255,255,255,0.85)" /></View> : null}
      {live && !shown && !err ? <View style={s.center2} pointerEvents="none"><ActivityIndicator color="#fff" /></View> : null}
      {muted ? <View style={[s.center2, { top: undefined, bottom: h * 0.45 }]} pointerEvents="none"><Glass radius={18} style={{ paddingHorizontal: 14, paddingVertical: 8 }}><Row gap={6}><Ionicons name="volume-mute" size={16} color="#fff" /><Txt size={13} style={{ color: '#fff' }}>{t('shTapSound')}</Txt></Row></Glass></View> : null}
      {err ? <View style={s.center2} pointerEvents="none"><Txt style={{ color: '#ddd', textAlign: 'center', paddingHorizontal: 40 }}>{t('shUnavailable')}</Txt></View> : null}

      <LinearGradient colors={['rgba(0,0,0,0.45)', 'transparent']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: insets.top + 90 }} pointerEvents="none" />
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.8)']} locations={[0, 0.45, 1]} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: insets.bottom + 200 }} pointerEvents="none" />
      {/* side rail (TikTok style): channel avatar with + (follow), then plain white filled icons with a shadow */}
      <View style={[{ position: 'absolute', bottom: insets.bottom + 140, alignItems: 'center', gap: 14 }, side]} pointerEvents="box-none">
        <Pressable onPress={() => toggleFollow(v)} hitSlop={6} style={{ alignItems: 'center', marginBottom: 6 }}>
          <View style={[s.av, s.shadow]}>
            {av ? <Image source={{ uri: av }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
              : <Txt bold size={18} style={{ color: '#fff' }}>{(v.channel || '?').slice(0, 1)}</Txt>}
          </View>
          <View style={[s.plus, followed && { backgroundColor: '#fff' }]}><Ionicons name={followed ? 'checkmark' : 'add'} size={14} color={followed ? '#e52b24' : '#fff'} /></View>
        </Pressable>
        <SideBtn icon="heart" color={liked ? '#ff2d55' : '#fff'} label={t('shLike')} onPress={() => toggleLike(v)} />
        <SideBtn icon="list" label={t('shEps')} onPress={() => setEpsOpen(true)} />
        <SideBtn icon="albums" label={t('shSimilar')} onPress={onSimilar} />
        <SideBtn icon="bookmark" color={saved ? '#ffcc00' : '#fff'} label={t('myList')} onPress={() => toggleSaved(v)} />
        <SideBtn icon="arrow-redo" label={t('shShare')} onPress={() => Share.share({ message: v.title + '\nhttps://youtu.be/' + v.id }).catch(() => {})} />
        <SideBtn icon="text" label={t('shCC')} onPress={() => { setCcInfo(null); setCcOpen(true); yt.current?.cmd('ccInfo'); }} />
      </View>
      {/* bottom info */}
      <View style={{ position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 36 }} pointerEvents="box-none">
        <Txt bold size={16} style={[{ color: '#fff' }, s.tsh]}>{v.channel}</Txt>
        <Txt size={14} numberOfLines={2} style={[{ color: '#fff', marginTop: 4, marginEnd: 70 }, s.tsh]}>{series.episodes.length > 1 ? v.title : title}</Txt>
        <Row gap={6} style={{ marginTop: 8, flexWrap: 'wrap' }}>
          {v.genres.slice(0, 3).map((g) => <View key={g} style={s.chip}><Txt size={11} style={{ color: '#fff' }}>{genreLabel(g)}</Txt></View>)}
          {pos.d ? <Txt size={12} style={[{ color: '#eee', writingDirection: 'ltr' }, s.tsh]}>{fmt(pos.t)} / {fmt(pos.d)}</Txt> : null}
          <View style={{ flex: 1 }} />
          {series.episodes.length > 1 ? <Pressable onPress={() => setEpsOpen(true)} hitSlop={8} style={[s.chip, { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 5 }]}>
            <Ionicons name="list" size={14} color="#fff" /><Txt size={12} bold style={{ color: '#fff' }}>{t('shAllEps')}</Txt>
          </Pressable> : null}
        </Row>
      </View>
      <Sheet visible={epsOpen} onClose={() => setEpsOpen(false)} header={<View style={{ paddingHorizontal: 18, paddingVertical: 8 }}>
        <Txt bold style={{ color: '#fff' }} numberOfLines={1}>{title}</Txt>
        <Txt size={12} style={{ color: '#aaa', marginTop: 2 }}>{series.channel} · {t('shEpCount', { n: series.episodes.length })}</Txt>
      </View>}>
        {series.episodes.map((e, k) => {
          const pg = st?.prog?.[e.id], fin = !!st?.done?.[e.id], f = k === ep && pos.d ? pos.t / pos.d : pg ? pg.t / pg.d : fin ? 1 : 0;
          return (
            <Pressable key={e.id} onPress={() => { setEpsOpen(false); if (k !== ep || !v0.epOf) onSeries && onSeries(k); }} style={{ paddingVertical: 8, paddingHorizontal: 18 }}>
              <Row gap={10}>
                <View style={{ width: 112, height: 63, borderRadius: 8, overflow: 'hidden', backgroundColor: '#222', borderWidth: k === ep ? 2 : 0, borderColor: '#e52b24' }}>
                  <Image source={{ uri: `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg` }} style={{ width: '100%', height: '100%' }} contentFit="cover" recyclingKey={e.id} />
                  <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.25)' }}><View style={{ height: 3, width: `${Math.round(Math.min(1, f) * 100)}%`, backgroundColor: '#e52b24' }} /></View>
                  {k === ep ? <View style={s.center2}><Ionicons name="play" size={22} color="#fff" style={s.iconShadow} /></View> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Txt size={15} bold={k === ep} style={{ color: '#fff' }}>{t('episode', { n: k + 1 })}{fin ? '  ✓' : ''}</Txt>
                  {series.episodes.length > 1 && e.title ? <Txt size={12} numberOfLines={2} style={{ color: '#aaa', marginTop: 2 }}>{e.title}</Txt> : null}
                </View>
              </Row>
            </Pressable>
          );
        })}
        {series.episodes.length === 1 ? <Txt size={12} style={{ color: '#aaa', paddingHorizontal: 18, paddingTop: 4, paddingBottom: 8 }}>{t('shFullStory')}</Txt> : null}
      </Sheet>
      <CcSheet visible={ccOpen} info={ccInfo} lang={lang} onClose={() => setCcOpen(false)}
        onPick={(p) => { const keep = ccPref.v.size; setCcPref({ ...p, ...(keep != null ? { size: keep } : {}) }); yt.current?.cmd('cc', ccPref.v); setCcOpen(false); }}
        onSize={(n) => { setCcPref({ ...ccPref.v, size: n }); yt.current?.cmd('ccSize', n); }} />
      {/* progress (tap to seek) */}
      <Pressable onLayout={(e) => setBarW(e.nativeEvent.layout.width || 1)} hitSlop={{ top: 14, bottom: 10 }}
        onPress={(e) => { if (pos.d) { let f = e.nativeEvent.locationX / barW; if (isRTL()) f = 1 - f; yt.current?.cmd('seek', Math.max(0, Math.min(1, f)) * pos.d); } }}
        style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 18, height: 4, backgroundColor: 'rgba(255,255,255,0.25)' }}>
        <View style={{ position: 'absolute', top: 0, bottom: 0, [isRTL() ? 'right' : 'left']: 0, width: `${frac * 100}%`, backgroundColor: '#fff' }} />
      </Pressable>
    </View>
  );
});

function CcSheet({ visible, info, lang, onClose, onPick, onSize }) {
  const [q, setQ] = useState('');
  const [size, setSize] = useState(ccPref.v.size ?? 0);
  const p = ccPref.v;
  const Opt = ({ on, label, sub, onPress }) => (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 11, paddingHorizontal: 18, gap: 10 }}>
      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? '#e52b24' : '#888'} />
      <View style={{ flex: 1 }}><Txt size={15} style={{ color: '#fff' }}>{label}</Txt>{sub ? <Txt size={12} style={{ color: '#999' }}>{sub}</Txt> : null}</View>
    </Pressable>
  );
  const src = info?.tracks?.find((x) => x.tr) || info?.tracks?.[0];
  const langs = (info?.langs || []).filter((l) => !q || (l.name + ' ' + l.code).toLowerCase().includes(q.toLowerCase()));
  return (
    <Sheet visible={visible} onClose={onClose} header={<Txt bold style={{ color: '#fff', paddingHorizontal: 18, paddingVertical: 8 }}>{t('shCC')}</Txt>}>
      <Opt on={p.mode === 'off'} label={t('shCcOff')} onPress={() => onPick({ mode: 'off' })} />
      <Opt on={p.mode === 'auto'} label={t('shCcAuto')} onPress={() => onPick({ mode: 'auto' })} />
      {!info ? <ActivityIndicator color="#fff" style={{ marginVertical: 14 }} /> : null}
      {info && !info.tracks.length ? <Txt size={13} style={{ color: '#999', paddingHorizontal: 18, paddingVertical: 8 }}>{t('shCcNone')}</Txt> : null}
      {info?.tracks?.length ? <Txt size={12} bold style={{ color: '#999', paddingHorizontal: 18, paddingTop: 10 }}>{t('shCcOriginal')}</Txt> : null}
      {(info?.tracks || []).map((tr) => <Opt key={tr.code + tr.kind} on={p.mode === 'track' && p.code === tr.code} label={tr.name} sub={tr.kind === 'asr' ? t('shCcAsr') : null} onPress={() => onPick({ mode: 'track', code: tr.code })} />)}
      {/* caption size (YouTube's fontSize option: -1 … 3) */}
      <Txt size={12} bold style={{ color: '#999', paddingHorizontal: 18, paddingTop: 14 }}>{t('shCcSize')}</Txt>
      <Row gap={8} style={{ paddingHorizontal: 18, paddingVertical: 8 }}>
        {[-1, 0, 1, 2, 3].map((n) => (
          <Pressable key={n} onPress={() => { setSize(n); onSize(n); }} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: size === n ? '#fff' : 'rgba(255,255,255,0.12)' }}>
            <Txt size={11 + (n + 1) * 2} bold style={{ color: size === n ? '#000' : '#fff' }}>A</Txt>
          </Pressable>
        ))}
      </Row>
      {src && info?.langs?.length ? <>
        <Txt size={12} bold style={{ color: '#999', paddingHorizontal: 18, paddingTop: 14 }}>{t('shCcTranslate')}</Txt>
        <TextInput value={q} onChangeText={setQ} placeholder={t('shCcSearch')} placeholderTextColor="#777"
          style={{ marginHorizontal: 18, marginVertical: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.1)', color: '#fff', textAlign: 'right' }} />
        {langs.slice(0, 120).map((l) => <Opt key={l.code} on={p.mode === 'tr' && p.to === l.code} label={l.name} onPress={() => onPick({ mode: 'tr', code: src.code, to: l.code })} />)}
      </> : null}
    </Sheet>
  );
}

function SideBtn({ icon, label, onPress, color = '#fff' }) {
  return (
    <Press onPress={onPress} style={{ alignItems: 'center' }}>
      <Ionicons name={icon} size={32} color={color} style={s.iconShadow} />
      <Txt size={11} bold style={{ color: '#fff', marginTop: 2, textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 1 } }}>{label}</Txt>
    </Press>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  center2: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  av: { width: 46, height: 46, borderRadius: 23, borderWidth: 1.5, borderColor: '#fff', overflow: 'hidden', backgroundColor: '#333', alignItems: 'center', justifyContent: 'center' },
  plus: { position: 'absolute', bottom: -8, width: 20, height: 20, borderRadius: 10, backgroundColor: '#e52b24', alignItems: 'center', justifyContent: 'center' },
  shadow: { shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 3 },
  iconShadow: { textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  tsh: { textShadowColor: 'rgba(0,0,0,0.75)', textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
  chip: { backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
});
