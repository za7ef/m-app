// Title page: a horizontal row of round actor photos with names (TMDB credits). Tap opens the actor page.
import React, { useEffect, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useTheme } from '../store';
import { Txt, Press } from './ui';
import { castFor, tmdbOn } from '../tmdb';
import { t } from '../i18n';

const SIZE = 64;

export default function CastRow({ type, imdbId, fallback }) {
  const th = useTheme();
  const router = useRouter();
  const [cast, setCast] = useState(null);
  useEffect(() => {
    let ok = true;
    if (!tmdbOn() || !imdbId) { setCast([]); return; }
    castFor(type, imdbId).then((c) => ok && setCast(c)).catch(() => ok && setCast([]));
    return () => { ok = false; };
  }, [type, imdbId]);
  // no TMDB data: keep the old one-line list
  if (cast && !cast.length) {
    return fallback?.length ? <Txt sub size={13} style={{ marginTop: 10 }} numberOfLines={2}>{t('cast')}: {fallback.slice(0, 5).join('، ')}</Txt> : null;
  }
  if (!cast) return <View style={{ height: SIZE + 44, marginTop: 12 }} />;
  return (
    <View style={{ marginTop: 14 }}>
      <Txt bold size={15} style={{ marginBottom: 8 }}>{t('cast')}</Txt>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
        {cast.map((c) => (
          <Press key={c.id} scale={0.94} onPress={() => router.push(`/person/${c.id}`)}>
            <View style={{ width: SIZE + 8, alignItems: 'center' }}>
              <View style={{ width: SIZE, height: SIZE, borderRadius: SIZE / 2, overflow: 'hidden', backgroundColor: th.card, alignItems: 'center', justifyContent: 'center' }}>
                {c.photo
                  ? <Image source={{ uri: c.photo }} style={{ width: SIZE, height: SIZE }} contentFit="cover" transition={200} recyclingKey={String(c.id)} />
                  : <Txt bold size={22} style={{ color: th.sub }}>{(c.name || '?').trim().charAt(0)}</Txt>}
              </View>
              <Txt size={12} center numberOfLines={2} style={{ marginTop: 6 }}>{c.name}</Txt>
            </View>
          </Press>
        ))}
      </ScrollView>
    </View>
  );
}
