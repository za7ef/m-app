// «+ متابعة» / «✓ متابَع» pill; follow state lives in shorts state (shared with the feed's avatar +).
import React from 'react';
import { Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Txt } from './ui';
import { t } from '../i18n';

export default function FollowBtn({ on, onPress, big, style }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={[{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 14,
      paddingHorizontal: big ? 22 : 10, paddingVertical: big ? 9 : 4, backgroundColor: on ? 'rgba(128,128,128,0.25)' : '#e52b24' }, style]}>
      <Ionicons name={on ? 'checkmark' : 'add'} size={big ? 17 : 14} color="#fff" />
      <Txt size={big ? 15 : 12} bold style={{ color: '#fff' }}>{on ? t('shFollowed') : t('shFollow')}</Txt>
    </Pressable>
  );
}
