// The player's bottom sheet and option row, shared by the native player and the VidAPI subtitle picker.
// header: optional content pinned above the scrolling list.
import React from 'react';
import { View, Pressable, ScrollView, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Txt, Row, Glass } from './ui';

export function Opt({ label, on, onPress }) {
  return (
    <Pressable onPress={onPress} style={{ paddingVertical: 13, paddingHorizontal: 18 }}>
      <Row gap={10}>
        <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={on ? '#fff' : '#777'} />
        <Txt style={{ color: '#fff', flex: 1 }} size={15} numberOfLines={1}>{label}</Txt>
      </Row>
    </Pressable>
  );
}

export function Sheet({ visible, onClose, children, header }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <Pressable style={{ flex: 1 }} onPress={onClose} />
      <Glass radius={28} style={{ maxHeight: '60%', marginHorizontal: 8, marginBottom: insets.bottom + 8 }}>
        <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#888', marginTop: 8 }} />
        {header || null}
        <ScrollView contentContainerStyle={{ paddingVertical: 8 }}>{children}</ScrollView>
      </Glass>
    </Modal>
  );
}

