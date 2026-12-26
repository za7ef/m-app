// The «متابَعة | لك | الجميع» bar of the «شورتس» tab. Same component, same place on the home list and on the feed,
// so it does not move when switching. «الجميع» = the home list; «لك» / «متابَعة» = the feed.
import React from 'react';
import { View, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Txt, Row } from './ui';
import { t } from '../i18n';

export const SHORTS_BAR_H = 46; // below the safe area

export default function ShortsTabs({ tab, onTab, onClose, color = '#fff', bg }) {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20, backgroundColor: bg || 'transparent', paddingTop: insets.top + 6, height: insets.top + SHORTS_BAR_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 }}>
      <View style={{ width: 40 }}>
        {onClose ? <Pressable onPress={onClose} hitSlop={12} style={{ padding: 6 }}><Ionicons name="close" size={28} color={color} /></Pressable> : null}
      </View>
      <Row gap={22} style={{ flex: 1, justifyContent: 'center' }}>
        {[['following', t('shFollowing')], ['foryou', t('shForYou')], ['all', t('shAll')]].map(([k, l]) => (
          <Pressable key={k} onPress={() => onTab(k)} hitSlop={8}>
            <Txt bold={tab === k} size={tab === k ? 17 : 15} style={{ color: tab === k ? color : 'rgba(255,255,255,0.6)', textShadowColor: '#000', textShadowRadius: 4 }}>{l}</Txt>
          </Pressable>
        ))}
      </Row>
      <View style={{ width: 40 }} />
    </View>
  );
}
