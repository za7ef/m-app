// «شورتس» home («الجميع»): the shared tab bar, genre chips, «تابع المشاهدة», «قائمتي», then one row of vertical posters per channel.
// Tapping a story opens the full-screen feed at it (resuming where it stopped).
import React, { useEffect, useState, useCallback } from 'react';
import { View, ScrollView, FlatList, ActivityIndicator, RefreshControl, Pressable } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../store';
import { Txt, Row, Press } from '../../components/ui';
import { CHANNELS, GENRES, GENRE_AI, GENRE_MISC, loadShorts, shortsState, onShortsState, continueList, savedList, titleOf, onTitles, translateTitles, toggleFollow, avatarOf, onAvatars, loadAvatars } from '../../shorts';
import FollowBtn from '../../components/FollowBtn';
import { t, getLang } from '../../i18n';
import ShortsTabs, { SHORTS_BAR_H } from '../../components/ShortsTabs';

const PW = 128, PH = 192;

export default function ShortsHome() {
  const th = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [all, setAll] = useState(null);
  const [st, setSt] = useState(null);
  const [genre, setGenre] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => { loadShorts().then(setAll).catch(() => setAll([])); shortsState().then((s) => setSt({ ...s })); return onShortsState((s) => setSt({ ...s })); }, []);
  const open = useCallback((v, extra = {}) => router.push({ pathname: '/shorts', params: { start: v?.id || '', ...(genre ? { genre } : {}), ...extra } }), [genre]);

  const shown = all ? (genre ? all.filter((v) => v.genres.includes(genre)) : all) : [];
  const genres = [...GENRES.map(([k, l]) => [k, l]), GENRE_AI, GENRE_MISC].filter(([k]) => all && all.some((v) => v.genres.includes(k)));
  const cont = continueList(st, all), mine = savedList(st, all);
  const lang = (getLang() || 'ar').split('-')[0];
  const [tick, bump] = useState(0);
  useEffect(() => { const a = onTitles(() => bump((x) => x + 1)), b = onAvatars(() => bump((x) => x + 1)); loadAvatars(); return () => { a(); b(); }; }, []);
  const follows = CHANNELS.filter((c) => st?.follows?.[c.id]);
  const goCh = (cid) => router.push({ pathname: '/channel', params: { cid } });
  useEffect(() => { if (all?.length) translateTitles([...cont, ...mine, ...all], lang); }, [all, lang]);

  return (
    <View style={{ flex: 1, backgroundColor: th.bg }}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: insets.top + SHORTS_BAR_H, paddingBottom: insets.bottom + 120 }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={th.text} onRefresh={() => { setRefreshing(true); loadShorts(true).then(setAll).finally(() => setRefreshing(false)); }} />}>
      {genres.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingTop: 14 }}>
          <GChip label={t('all')} on={!genre} onPress={() => setGenre(null)} th={th} />
          {genres.map(([k, l]) => <GChip key={k} label={l} on={genre === k} onPress={() => setGenre(genre === k ? null : k)} th={th} />)}
        </ScrollView>
      ) : null}
      {follows.length ? (
        <View style={{ flexDirection: 'row', paddingHorizontal: 18, paddingTop: 14 }}>
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => router.push('/following')} hitSlop={8}><Txt size={13} style={{ color: th.dim }}>{t('shShowMore')}</Txt></Pressable>
        </View>
      ) : null}
      {follows.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 14, paddingTop: 8 }}>
          {follows.map((c) => (
            <Pressable key={c.id} onPress={() => goCh(c.id)} style={{ alignItems: 'center', width: 70 }}>
              <View style={{ width: 62, height: 62, borderRadius: 31, borderWidth: 2, borderColor: '#e52b24', padding: 2 }}>
                <View style={{ flex: 1, borderRadius: 28, overflow: 'hidden', backgroundColor: th.card, alignItems: 'center', justifyContent: 'center' }}>
                  {avatarOf(c.id) ? <Image source={{ uri: avatarOf(c.id) }} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : <Txt bold size={20} style={{ color: th.text }}>{c.name.slice(0, 1)}</Txt>}
                </View>
              </View>
              <Txt size={11} numberOfLines={1} style={{ color: th.text, marginTop: 5 }}>{c.name}</Txt>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {!all ? <ActivityIndicator color={th.accent} style={{ marginTop: 60 }} />
        : !all.length ? <Txt style={{ color: th.dim, textAlign: 'center', marginTop: 60 }}>{t('shEmpty')}</Txt>
        : (
          <>
            {!genre && cont.length ? <Shelf title={t('continueWatching')} data={cont} lang={lang} tick={tick} th={th} onPress={(v) => open(v, { tab: 'following' })} /> : null}
            {!genre && mine.length ? <Shelf title={t('myList')} data={mine} lang={lang} tick={tick} th={th} onPress={(v) => open(v, { tab: 'following' })} /> : null}
            {CHANNELS.map((ch) => {
              const d = shown.filter((v) => v.cid === ch.id);
              return d.length ? <Shelf key={ch.id} title={ch.name} onTitle={() => goCh(ch.id)} follow={<FollowBtn on={!!st?.follows?.[ch.id]} onPress={() => toggleFollow({ cid: ch.id, channel: ch.name })} />} data={d} lang={lang} tick={tick} th={th} onPress={(v) => open(v)} /> : null;
            })}
            <Txt size={11} style={{ color: th.dim, paddingHorizontal: 18, marginTop: 20 }}>{t('shCredit')}</Txt>
          </>
        )}
    </ScrollView>
    <ShortsTabs tab="all" onTab={(k) => k !== 'all' && open(k === 'foryou' ? shown[0] : null, { tab: k })} color={th.dark === false ? th.text : '#fff'} bg={th.bg} />
    </View>
  );
}

function GChip({ label, on, onPress, th }) {
  return (
    <Pressable onPress={onPress} style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: on ? th.text : th.card }}>
      <Txt size={14} bold={on} style={{ color: on ? th.bg : th.text }}>{label}</Txt>
    </Pressable>
  );
}

function Shelf({ title, data, th, onPress, lang, tick, onTitle, follow }) {
  return (
    <View style={{ marginTop: 22 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, marginBottom: 10, gap: 10 }}>
        <Pressable onPress={onTitle} disabled={!onTitle} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
          <Txt bold size={19} numberOfLines={1} style={{ color: th.text, flexShrink: 1 }}>{title}</Txt>
          {onTitle ? <Ionicons name="chevron-forward" size={16} color={th.dim} /> : null}
        </Pressable>
        <View style={{ flex: 1 }} />
        {follow || null}
      </View>
      <FlatList horizontal data={data} extraData={tick} keyExtractor={(v) => v.id} showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }} initialNumToRender={4} windowSize={5}
        renderItem={({ item: v }) => (
          <Press onPress={() => onPress(v)} style={{ width: PW }}>
            <View style={{ width: PW, height: PH, borderRadius: 14, overflow: 'hidden', backgroundColor: th.card }}>
              <Image source={{ uri: v.thumb }} style={{ width: PW, height: PH }} contentFit="cover" transition={150} recyclingKey={v.id} />
              {v.resume && v.dur ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.3)' }}>
                <View style={{ height: 3, width: `${Math.min(100, 100 * v.resume / v.dur)}%`, backgroundColor: '#e50914' }} />
              </View> : null}
            </View>
            <Txt size={13} numberOfLines={2} style={{ color: th.text, marginTop: 6 }}>{titleOf(v, lang)}</Txt>
          </Press>
        )} />
    </View>
  );
}
