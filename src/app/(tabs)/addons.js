import React, { useState } from 'react';
import { View, ScrollView, TextInput, Alert, ActivityIndicator, Modal, Pressable, Linking, KeyboardAvoidingView, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useStore, useTheme } from '../../store';
import { Txt, Row, Glass, Btn, Section, Item, Toggle } from '../../components/ui';
import { installAddon, SUGGESTED, normalizeUrl, KEYED, setKeyedKey, hasKeyedKey, validateKeyed } from '../../addons';
import { torrentReady } from '../../torrent';
import { t, isRTL } from '../../i18n';

// Sheet for SubDL / SubSource: the user's own free API key, checked before the add-on is switched on.
function KeySheet({ k, onClose, onSaved, onRemoved }) {
  const th = useTheme();
  const c = KEYED[k];
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const had = hasKeyedKey(k);
  const save = async () => {
    setErr(''); setBusy(true);
    const ok = await validateKeyed(k, key);
    if (!ok) { setBusy(false); setErr(t('keyInvalid')); return; }
    try { await SecureStore.setItemAsync('keyed_' + k, key.trim()); } catch {}
    setKeyedKey(k, key.trim());
    setBusy(false); onSaved();
  };
  const remove = async () => {
    try { await SecureStore.deleteItemAsync('keyed_' + k); } catch {}
    setKeyedKey(k, ''); onRemoved();
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.5)' }} onPress={onClose} />
        <View style={{ backgroundColor: th.bg2 || th.card || '#1c1c1e', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 34 }}>
          <Txt bold size={18} style={{ marginBottom: 6 }}>{c.name}</Txt>
          <Txt dim size={13} style={{ lineHeight: 19, marginBottom: 12 }}>{t('keyNeeded')}</Txt>
          <TextInput value={key} onChangeText={(v) => { setKey(v); setErr(''); }} placeholder={had ? t('keyReplacePh') : t('keyPh')} placeholderTextColor={th.dim}
            autoCapitalize="none" autoCorrect={false} secureTextEntry
            style={{ color: th.text, fontSize: 15, padding: 12, borderRadius: 12, backgroundColor: 'rgba(127,127,127,0.15)', textAlign: 'left', writingDirection: 'ltr' }} />
          {err ? <Txt size={13} style={{ color: '#FF453A', marginTop: 8 }}>{err}</Txt> : null}
          <Pressable onPress={() => Linking.openURL(c.getKey)} style={{ paddingVertical: 12 }}>
            <Txt size={14} style={{ color: th.accent }}>{t('keyGet')}</Txt>
          </Pressable>
          <Row gap={10}>
            <Btn title={busy ? t('keyChecking') : t('saveKey')} onPress={save} disabled={busy || !key.trim()} style={{ flex: 1 }} />
            <Btn title={t('cancel')} onPress={onClose} disabled={busy} style={{ flex: 1 }} />
          </Row>
          {had ? <Pressable onPress={remove} style={{ paddingTop: 14, alignItems: 'center' }}><Txt size={14} style={{ color: '#FF453A' }}>{t('keyRemove')}</Txt></Pressable> : null}
          {busy ? <ActivityIndicator style={{ marginTop: 10 }} /> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const resNames = (m) => (m.resources || []).map((r) => (typeof r === 'string' ? r : r.name));

export default function Addons() {
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const { addons, addAddon, removeAddon, toggleAddon, setAddonOn, settings } = useStore();
  const [keyFor, setKeyFor] = useState(null); // 'subdl' | 'subsource' while the key sheet is open
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const isHttp = (u) => /^http:\/\//i.test(u || '') && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(u);
  const install = async (u) => {
    if (!u.trim()) return;
    setBusy(true);
    try {
      const a = await installAddon(u);
      const rs = resNames(a.manifest);
      addAddon(a);
      setUrl('');
      const torrentOnly = /torrent/i.test(`${a.manifest.name} ${a.manifest.description}`) && rs.includes('stream');
      const msg = torrentOnly && !torrentReady(settings) ? t('addonTorrentWarn') : t('installedOk');
      Alert.alert(a.manifest.name, isHttp(a.transportUrl) ? `${msg}\n\n⚠️ ${t('httpAddonWarn')}` : msg);
    } catch { Alert.alert(t('install'), t('installFail')); }
    setBusy(false);
  };

  const installedUrls = new Set(addons.map((a) => a.transportUrl));
  return (
    <ScrollView style={{ flex: 1, backgroundColor: th.bg }} contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 150 }}>
      <Txt bold size={30} style={{ marginHorizontal: 16, marginBottom: 14 }}>{t('addonsTitle')}</Txt>

      <Glass radius={18} style={{ marginHorizontal: 16, padding: 12, marginBottom: 8 }}>
        <TextInput value={url} onChangeText={setUrl} placeholder={t('installUrlPh')} placeholderTextColor={th.dim}
          autoCapitalize="none" autoCorrect={false} keyboardType="url"
          style={{ color: th.text, fontSize: 15, paddingVertical: 8, textAlign: 'left', writingDirection: 'ltr' }} />
        <Btn title={busy ? t('installing') : t('install')} icon="download-outline" onPress={() => install(url)} disabled={busy} style={{ marginTop: 8 }} />
      </Glass>
      <Txt dim size={12} style={{ marginHorizontal: 20, marginBottom: 22, lineHeight: 18 }}>{t('addonDisclaimer')}</Txt>

      <Section title={t('installed')}>
        {addons.map((a, i) => (
          <Item key={a.transportUrl} last={i === addons.length - 1}
            label={a.manifest.name}
            hint={`${resNames(a.manifest).join(' · ')}${a.keyed ? ' · ' + (hasKeyedKey(a.keyed) ? t('keySaved') : t('keyMissing')) : a.core ? ' · ' + t('core') : ''}${isHttp(a.transportUrl) ? ' · ⚠️ ' + t('httpBadge') : ''}`}
            right={<Row gap={10}>
              {a.keyed && hasKeyedKey(a.keyed) ? <Ionicons name="key-outline" size={20} color={th.dim} onPress={() => setKeyFor(a.keyed)} /> : null}
              <Toggle value={!a.disabled && (!a.keyed || hasKeyedKey(a.keyed))} onChange={() => {
                if (a.keyed && (a.disabled || !hasKeyedKey(a.keyed)) && !hasKeyedKey(a.keyed)) { setKeyFor(a.keyed); return; }
                toggleAddon(a.transportUrl);
              }} />
              {!a.core ? <Ionicons name="trash-outline" size={20} color="#FF453A" onPress={() => Alert.alert(a.manifest.name, t('uninstallQ'), [
                { text: t('cancel'), style: 'cancel' }, { text: t('uninstall'), style: 'destructive', onPress: () => removeAddon(a.transportUrl) }])} /> : null}
            </Row>} />
        ))}
      </Section>

      <Section title={t('recommended')}>
        {SUGGESTED.map((s, i) => {
          const has = installedUrls.has(normalizeUrl(s.url));
          return (
            <Item key={s.url} last={i === SUGGESTED.length - 1} label={s.name} hint={s.desc}
              right={has ? <Ionicons name="checkmark-circle" size={22} color={th.accent} /> : <Btn small title={t('install')} onPress={() => install(s.url)} />} />
          );
        })}
      </Section>
      {keyFor ? <KeySheet k={keyFor} onClose={() => setKeyFor(null)}
        onSaved={() => { setAddonOn('keyed://' + keyFor, true); setKeyFor(null); }}
        onRemoved={() => { setAddonOn('keyed://' + keyFor, false); setKeyFor(null); }} /> : null}
    </ScrollView>
  );
}
