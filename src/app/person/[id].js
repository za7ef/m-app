// Actor page: photo, name (Arabic when TMDB has it), short bio and all their movies and series.
import React, { useEffect, useState } from 'react';
import { View, FlatList, ActivityIndicator, Dimensions } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore, useTheme } from '../../store';
import { Txt, IconBtn, Row, Press } from '../../components/ui';
import { Poster } from '../../components/media';
import { openMeta } from '../../components/openMeta';
import { allowedFor } from '../../addons';
import { person, personCredits } from '../../tmdb';
import { t } from '../../i18n';

const { width: W } = Dimensions.get('window');
const COLS = 3, GAP = 10, PW = (W - 32 - GAP * (COLS - 1)) / COLS;

export default function Person() {
  const { id } = useLocalSearchParams();
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { profile } = useStore();
  const [p, setP] = useState(null);
  const [credits, setCredits] = useState(null);
  const [more, setMore] = useState(false);
  const [filter, setFilter] = useState('all');
  useEffect(() => {
    let ok = true;
    person(id).then((x) => ok && setP(x)).catch(() => ok && setP({ name: '', bio: '' }));
    personCredits(id).then((c) => ok && setCredits(c)).catch(() => ok && setCredits([]));
    return () => { ok = false; };
  }, [id]);
  const data = (credits || []).filter((m) => allowedFor(profile, m) && (filter === 'all' || m.type === filter));
  const head = (
    <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
      <Row style={{ justifyContent: 'flex-end', marginBottom: 6 }}><IconBtn name="close" onPress={() => router.back()} /></Row>
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: 132, height: 132, borderRadius: 66, overflow: 'hidden', backgroundColor: th.card, alignItems: 'center', justifyContent: 'center' }}>
          {p?.photo ? <Image source={{ uri: p.photo }} style={{ width: 132, height: 132 }} contentFit="cover" transition={250} />
            : <Txt bold size={44} style={{ color: th.sub }}>{(p?.name || '?').charAt(0)}</Txt>}
        </View>
        <Txt bold size={22} center style={{ marginTop: 12 }}>{p ? p.name : ' '}</Txt>
        {p && p.latin && p.latin !== p.name ? <Txt sub size={14} center style={{ marginTop: 2 }}>{p.latin}</Txt> : null}
        {p && (p.born || p.place) ? <Txt dim size={12} center style={{ marginTop: 4 }}>{[p.born, p.place].filter(Boolean).join(' · ')}</Txt> : null}
      </View>
      {p?.bio ? (
        <Press scale={0.99} onPress={() => setMore((v) => !v)}>
          <Txt size={14} style={{ marginTop: 14, lineHeight: 21 }} numberOfLines={more ? undefined : 4}>{p.bio}</Txt>
          <Txt bold size={13} style={{ marginTop: 4, color: th.accent }}>{more ? t('soonLess') : t('soonMore')}</Txt>
        </Press>
      ) : null}
      <Row gap={8} style={{ marginTop: 16 }}>
        {[['all', t('catAll')], ['movie', t('catMovies')], ['series', t('catSeries')]].map(([v, l]) => (
          <Press key={v} onPress={() => setFilter(v)} scale={0.95}>
            <View style={{ paddingHorizontal: 14, height: 32, borderRadius: 16, justifyContent: 'center', backgroundColor: filter === v ? th.accent : th.card }}>
              <Txt bold={filter === v} size={13} style={{ color: filter === v ? th.onAccent : th.text }}>{l}</Txt>
            </View>
          </Press>
        ))}
      </Row>
      {!credits ? <ActivityIndicator color={th.accent} style={{ marginTop: 30 }} /> : null}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: th.bg, paddingTop: insets.top + 6 }}>
      <FlatList data={data} numColumns={COLS} keyExtractor={(m) => m.id} ListHeaderComponent={head}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: 16 }} contentContainerStyle={{ gap: GAP, paddingBottom: 80 + insets.bottom }}
        initialNumToRender={12} maxToRenderPerBatch={12} windowSize={7} removeClippedSubviews
        renderItem={({ item, index }) => <Poster meta={item} width={PW} height={PW * 1.5} index={index % 12} onPress={() => openMeta(router, item)} />} />
    </View>
  );
}
