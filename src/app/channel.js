// Shorts channel page: avatar, name, follow toggle, then the channel's stories (2-column grid). Tap -> feed at that story.
import React, { useEffect, useState } from 'react';
import { View, FlatList, Pressable, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../store';
import { Txt, Press } from '../components/ui';
import { CHANNELS, loadShorts, shortsState, onShortsState, toggleFollow, avatarOf, onAvatars, loadAvatars, titleOf, onTitles, translateTitles } from '../shorts';
import { t, getLang } from '../i18n';
import FollowBtn from '../components/FollowBtn';

export default function ChannelPage() {
  const { cid } = useLocalSearchParams();
  const th = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const ch = CHANNELS.find((c) => c.id === cid) || { id: cid, name: '' };
  const [all, setAll] = useState(null);
  const [st, setSt] = useState(null);
  const [tick, bump] = useState(0);
  const lang = (getLang() || 'ar').split('-')[0];
  useEffect(() => {
    loadShorts().then(setAll).catch(() => setAll([])); shortsState().then((s) => setSt({ ...s }));
    const a = onShortsState((s) => setSt({ ...s })), b = onAvatars(() => bump((x) => x + 1)), c = onTitles(() => bump((x) => x + 1));
    loadAvatars(); return () => { a(); b(); c(); };
  }, []);
  const list = all ? all.filter((v) => v.cid === cid) : null;
  useEffect(() => { if (list?.length) translateTitles(list, lang); }, [all]);
  const followed = !!st?.follows?.[cid];
  const av = avatarOf(cid);

  const header = (
    <View style={{ alignItems: 'center', paddingTop: 8, paddingBottom: 18 }}>
      <View style={{ width: 92, height: 92, borderRadius: 46, overflow: 'hidden', backgroundColor: th.card, alignItems: 'center', justifyContent: 'center' }}>
        {av ? <Image source={{ uri: av }} style={{ width: 92, height: 92 }} contentFit="cover" /> : <Txt bold size={34} style={{ color: th.text }}>{ch.name.slice(0, 1)}</Txt>}
      </View>
      <Txt bold size={20} style={{ color: th.text, marginTop: 10 }}>{ch.name}</Txt>
      <Txt size={13} style={{ color: th.dim, marginTop: 2 }}>{t('shStoriesN', { n: list ? list.length : 0 })}</Txt>
      <FollowBtn on={followed} big onPress={() => toggleFollow({ cid, channel: ch.name })} style={{ marginTop: 12 }} />
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: th.bg }}>
      <Pressable onPress={() => router.back()} hitSlop={12} style={{ position: 'absolute', zIndex: 5, top: insets.top + 6, start: 12, padding: 6 }}>
        <Ionicons name="chevron-back" size={28} color={th.text} style={{ transform: [{ scaleX: 1 }] }} />
      </Pressable>
      {!list ? <ActivityIndicator color={th.accent} style={{ marginTop: insets.top + 80 }} /> : (
        <FlatList data={list} numColumns={2} keyExtractor={(v) => v.id} extraData={tick} ListHeaderComponent={header}
          contentContainerStyle={{ paddingTop: insets.top + 40, paddingBottom: insets.bottom + 40, paddingHorizontal: 12 }}
          columnWrapperStyle={{ gap: 10 }}
          ListEmptyComponent={<Txt style={{ color: th.dim, textAlign: 'center', marginTop: 30 }}>{t('shEmpty')}</Txt>}
          renderItem={({ item: v }) => (
            <Press onPress={() => router.push({ pathname: '/shorts', params: { start: v.id } })} style={{ flex: 1, marginBottom: 14 }}>
              <View style={{ aspectRatio: 16 / 9, borderRadius: 12, overflow: 'hidden', backgroundColor: th.card }}>
                <Image source={{ uri: v.thumb }} style={{ width: '100%', height: '100%' }} contentFit="cover" recyclingKey={v.id} transition={150} />
                {st?.prog?.[v.id] ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: 'rgba(255,255,255,0.3)' }}>
                  <View style={{ height: 3, width: `${Math.min(100, 100 * st.prog[v.id].t / (st.prog[v.id].d || 1))}%`, backgroundColor: '#e50914' }} /></View> : null}
              </View>
              <Txt size={13} numberOfLines={2} style={{ color: th.text, marginTop: 6 }}>{titleOf(v, lang)}</Txt>
            </Press>
          )} />
      )}
    </View>
  );
}
