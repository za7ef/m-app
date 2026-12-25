import React, { useState } from 'react';
import { View, ScrollView, TextInput, Alert, ActivityIndicator, Pressable, Linking } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useStore, useTheme } from '../../store';
import { Txt, Row, Glass, Btn, Section, Item, Toggle } from '../../components/ui';
import { installAddon, SUGGESTED, normalizeUrl, KEYED, setKeyedKey, hasKeyedKey, validateKeyed } from '../../addons';
import { torrentReady } from '../../torrent';
import { t, isRTL } from '../../i18n';

// Inline panel under the SubDL / SubSource row: the user's own free API key, checked before the add-on is switched on.
function KeyPanel({ k, onClose, onSaved, onRemoved }) {
  const th = useTheme();
  const c = KEYED[k];
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [showKey, setShowKey] = useState(false);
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
    <View style={{ marginHorizontal: 12, marginTop: 2, marginBottom: 12, padding: 14, borderRadius: 16, backgroundColor: '#1c1c1e', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' }}>
                    <Txt size={13} style={{ color: '#c8c8cc', lineHeight: 19, marginBottom: 10 }}>{t('keyNeeded')}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', backgroundColor: '#2a2a2e', paddingStart: 8 }}>
            <Pressable onPress={async () => { try { const v = (await Clipboard.getStringAsync() || '').trim(); if (v) { setKey(v); setErr(''); } } catch {} }} hitSlop={6} style={{ paddingHorizontal: 8, paddingVertical: 10 }}>
              <Ionicons name="clipboard-outline" size={20} color="#fff" />
            </Pressable>
            <Pressable onPress={() => setShowKey((v) => !v)} hitSlop={6} style={{ paddingHorizontal: 8, paddingVertical: 10 }}>
              <Ionicons name={showKey ? 'eye-off-outline' : 'eye-outline'} size={20} color="#fff" />
            </Pressable>
            <TextInput value={key} onChangeText={(v) => { setKey(v); setErr(''); }} placeholder={had ? t('keyReplacePh') : t('keyPh')} placeholderTextColor="#9a9aa0"
              autoCapitalize="none" autoCorrect={false} secureTextEntry={!showKey} spellCheck={false} textContentType="none" autoComplete="off"
              returnKeyType="done" onSubmitEditing={() => { if (!busy && key.trim()) save(); }} blurOnSubmit={false}
              style={{ flex: 1, color: '#ffffff', fontSize: 16, paddingVertical: 12, paddingHorizontal: 10, textAlign: 'left', writingDirection: 'ltr' }} />
          </View>
          {err ? <Txt size={13} style={{ color: '#FF453A', marginTop: 8 }}>{err}</Txt> : null}
          <Pressable onPress={() => Linking.openURL(c.getKey)} style={{ paddingVertical: 12 }}>
            <Txt size={14} style={{ color: th.accent }}>{t('keyGet')}</Txt>
          </Pressable>
          {/* plain buttons with fixed colours (the themed Btn didn't show in the 1.4.28 sheet) */}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={save} disabled={busy || !key.trim()} style={{ flex: 1, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: busy || !key.trim() ? 'rgba(229,43,36,0.45)' : '#e52b24' }}>
              <Txt bold size={16} style={{ color: '#fff' }}>{busy ? t('keyChecking') : t('saveKey')}</Txt>
            </Pressable>
            <Pressable onPress={onClose} disabled={busy} style={{ flex: 1, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(127,127,127,0.25)' }}>
              <Txt bold size={16} style={{ color: '#fff' }}>{t('cancel')}</Txt>
            </Pressable>
          </View>
          {had ? <Pressable onPress={remove} style={{ paddingTop: 14, alignItems: 'center' }}><Txt size={14} style={{ color: '#FF453A' }}>{t('keyRemove')}</Txt></Pressable> : null}
          {busy ? <ActivityIndicator style={{ marginTop: 10 }} /> : null}
    </View>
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
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" style={{ flex: 1, backgroundColor: th.bg }} contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 150 }}>
      <Txt bold size={30} style={{ marginHorizontal: 16, marginBottom: 14 }}>{t('addonsTitle')}</Txt>

      <Glass radius={18} style={{ marginHorizontal: 16, padding: 12, marginBottom: 8 }}>
        <TextInput value={url} onChangeText={setUrl} placeholder={t('installUrlPh')} placeholderTextColor={th.dim}
          autoCapitalize="none" autoCorrect={false} keyboardType="url"
          style={{ color: th.text, fontSize: 15, paddingVertical: 8, textAlign: 'left', writingDirection: 'ltr' }} />
        <Btn title={busy ? t('installing') : t('install')} icon="download-outline" onPress={() => install(url)} disabled={busy} style={{ marginTop: 8 }} />
      </Glass>
      <Txt dim size={12} style={{ marginHorizontal: 20, marginBottom: 22, lineHeight: 18 }}>{t('addonDisclaimer')}</Txt>

      <Section title={t('installed')}>
        {addons.map((a, i) => (<React.Fragment key={a.transportUrl}>
          <Item last={i === addons.length - 1}
            label={a.manifest.name}
            hint={`${resNames(a.manifest).join(' · ')}${a.keyed ? ' · ' + (hasKeyedKey(a.keyed) ? t('keySaved') : t('keyMissing')) : a.core ? ' · ' + t('core') : ''}${isHttp(a.transportUrl) ? ' · ⚠️ ' + t('httpBadge') : ''}`}
            right={<Row gap={10}>
              {a.keyed && hasKeyedKey(a.keyed) ? <Ionicons name="key-outline" size={20} color={th.dim} onPress={() => setKeyFor(keyFor === a.keyed ? null : a.keyed)} /> : null}
              <Toggle value={!a.disabled && (!a.keyed || hasKeyedKey(a.keyed))} onChange={() => {
                if (a.keyed && (a.disabled || !hasKeyedKey(a.keyed)) && !hasKeyedKey(a.keyed)) { setKeyFor(a.keyed); return; }
                toggleAddon(a.transportUrl);
              }} />
              {!a.core ? <Ionicons name="trash-outline" size={20} color="#FF453A" onPress={() => Alert.alert(a.manifest.name, t('uninstallQ'), [
                { text: t('cancel'), style: 'cancel' }, { text: t('uninstall'), style: 'destructive', onPress: () => removeAddon(a.transportUrl) }])} /> : null}
            </Row>} />
          {a.keyed && keyFor === a.keyed ? <KeyPanel k={a.keyed} onClose={() => setKeyFor(null)}
            onSaved={() => { setAddonOn(a.transportUrl, true); setKeyFor(null); }}
            onRemoved={() => { setAddonOn(a.transportUrl, false); setKeyFor(null); }} /> : null}
        </React.Fragment>))}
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
    </ScrollView>
  );
}
