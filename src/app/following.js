// All followed shorts channels: avatar, name, story count, follow toggle; tap -> channel page.
import React, { useEffect, useState } from 'react';
import { View, FlatList, Pressable } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../store';
import { Txt } from '../components/ui';
import { CHANNELS, loadShorts, shortsState, onShortsState, toggleFollow, avatarOf, onAvatars, loadAvatars } from '../shorts';
import { t } from '../i18n';
import FollowBtn from '../components/FollowBtn';

export default function FollowingPage() {
  const th = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [all, setAll] = useState([]);
  const [st, setSt] = useState(null);
  const [tick, bump] = useState(0);
  const [ids, setIds] = useState(null); // kept for the visit, so an unfollowed row stays (as «+ متابعة») until leaving
  useEffect(() => {
    loadShorts().then(setAll).catch(() => {});
    shortsState().then((s) => { setSt({ ...s }); setIds(Object.entries(s.follows || {}).sort((a, b) => b[1].at - a[1].at).map(([k]) => k)); });
    const a = onShortsState((s) => setSt({ ...s })), b = onAvatars(() => bump((x) => x + 1));
    loadAvatars(); return () => { a(); b(); };
  }, []);
  const rows = (ids || []).map((id) => CHANNELS.find((c) => c.id === id) || { id, name: st?.follows?.[id]?.name || '' });
  return (
    <View style={{ flex: 1, backgroundColor: th.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 48 }}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={{ padding: 6 }}><Ionicons name="chevron-back" size={28} color={th.text} /></Pressable>
        <Txt bold size={18} style={{ color: th.text, marginStart: 6 }}>{t('shFollowedChannels')}</Txt>
      </View>
      <FlatList data={rows} keyExtractor={(c) => c.id} extraData={[tick, st]} contentContainerStyle={{ paddingBottom: insets.bottom + 30 }}
        ListEmptyComponent={ids ? <Txt style={{ color: th.dim, textAlign: 'center', marginTop: 40 }}>{t('shNoFollows')}</Txt> : null}
        renderItem={({ item: c }) => (
          <Pressable onPress={() => router.push({ pathname: '/channel', params: { cid: c.id } })} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 12 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, overflow: 'hidden', backgroundColor: th.card, alignItems: 'center', justifyContent: 'center' }}>
              {avatarOf(c.id) ? <Image source={{ uri: avatarOf(c.id) }} style={{ width: 52, height: 52 }} contentFit="cover" /> : <Txt bold size={20} style={{ color: th.text }}>{c.name.slice(0, 1)}</Txt>}
            </View>
            <View style={{ flex: 1 }}>
              <Txt bold size={15} numberOfLines={1} style={{ color: th.text }}>{c.name}</Txt>
              <Txt size={12} style={{ color: th.dim, marginTop: 2 }}>{t('shStoriesN', { n: all.filter((v) => v.cid === c.id).length })}</Txt>
            </View>
            <FollowBtn on={!!st?.follows?.[c.id]} onPress={() => toggleFollow({ cid: c.id, channel: c.name })} />
          </Pressable>
        )} />
    </View>
  );
}
