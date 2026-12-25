// On launch: compare the latest GitHub Release with this build and offer the update. Silent on any failure.
import React, { useEffect, useState } from 'react';
import { View, ScrollView, Linking, StyleSheet, Platform, Dimensions, BackHandler, Pressable } from 'react-native';
const AND = Platform.OS === 'android';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Txt, Btn, Glass } from './ui';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { APP_VERSION } from '../config';

// "Later" hides the prompt for that version for a day (a newer version still shows right away).
const SNOOZE = 'm.updateSnooze';
const snoozed = async (tag) => { try { const v = JSON.parse((await AsyncStorage.getItem(SNOOZE)) || 'null'); return !!v && v.tag === tag && Date.now() - v.at < 864e5; } catch { return false; } };
const snooze = (tag) => AsyncStorage.setItem(SNOOZE, JSON.stringify({ tag, at: Date.now() })).catch(() => {});
import { t, isRTL } from '../i18n';

import * as Notifications from 'expo-notifications';
import { fetchLatest, isNewer, markNotified, setupUpdateChecks, registerUpdateTask, rememberLang } from '../updateTask';
import { getLang } from '../i18n';

export default function UpdatePrompt({ enabled }) {
  const [rel, setRel] = useState(null);
  // Tapping the "update available" notification opens this prompt. Listened for from launch (also a tap that
  // cold-started the app); the prompt itself waits until the intro is gone.
  const [tapped, setTapped] = useState(false);
  useEffect(() => {
    registerUpdateTask(); // early: the app may be closed before the intro ends
    Notifications.getLastNotificationResponseAsync().then((r) => { if (r) setTapped(true); }).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(() => setTapped(true));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!enabled || !tapped) return;
    fetchLatest(8000).then((j) => { setTapped(false); if (j && isNewer(j.tag_name, APP_VERSION)) setRel(j); }).catch(() => setTapped(false));
  }, [enabled, tapped]);
  useEffect(() => {
    if (!enabled) return;
    let ok = true;
    rememberLang(getLang());
    fetchLatest(8000).then(async (j) => {
      if (ok && j && isNewer(j.tag_name, APP_VERSION) && !(await snoozed(j.tag_name))) { setRel(j); markNotified(j.tag_name); } // seen in-app: no extra notification
    }).catch(() => {});
    setupUpdateChecks();
    return () => { ok = false; };
  }, [enabled]);
  if (!rel) return null;
  const rtl = isRTL();
  const later = () => { snooze(rel.tag_name); setRel(null); };
  // Install: Android opens the APK file directly; iOS opens the release page (the IPA is installed via SideStore).
  const install = () => {
    const apk = (rel.assets || []).find((a) => /\.apk$/i.test(a.name || ''));
    const url = Platform.OS === 'android' && apk ? apk.browser_download_url : rel.html_url;
    Linking.openURL(url).catch(() => Linking.openURL(rel.html_url).catch(() => {}));
    setRel(null);
  };
  // While a profile picker, PIN, intro or another full-screen page is up, `enabled` is false: the found release
  // waits here and the prompt shows once the home screen is back (never two modal layers at once).
  if (!enabled) return null;
  return <Card rel={rel} rtl={rtl} later={later} install={install} />;
}

// Plain overlay inside the app's root view, not a native <Modal>: on iOS a Modal that closes while another
// full-screen page is being presented could stay mounted invisibly and swallow every touch. When the prompt is
// dismissed this whole tree unmounts, so nothing is left behind. Liquid Glass card, backdrop dimmed 40 %.
function Card({ rel, rtl, later, install }) {
  useEffect(() => { const sub = BackHandler.addEventListener('hardwareBackPress', () => { later(); return true; }); return () => sub.remove(); }, []);
  return (
    <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(150)} style={styles.back}>
      <Glass radius={26} style={[styles.card, AND && { maxHeight: Dimensions.get('window').height - 80 }]}>
        <Txt bold size={20} center>{t('updateTitle')}</Txt>
        <Txt sub center size={14} style={{ marginTop: 4, writingDirection: 'ltr' }}>{rel.tag_name.replace(/^v?/, 'v')}</Txt>
        <Txt bold size={16} style={{ marginTop: 14 }}>{t('whatsNew')}</Txt>
        <ScrollView style={[{ maxHeight: Math.min(320, Dimensions.get('window').height * 0.4), marginTop: 8 }, AND && { flexGrow: 0, flexShrink: 1 }]} contentContainerStyle={{ paddingBottom: 4 }}>
          <Markdown text={rel.body || ''} rtl={rtl} />
        </ScrollView>
        {AND ? (
          // Android: plain, solid buttons with a fixed height and their own layer, always kept inside the card
          <View style={{ flexDirection: 'row', marginTop: 16, flexShrink: 0, minHeight: 48 }}>
            <Pressable onPress={later} android_ripple={{ color: 'rgba(255,255,255,0.15)' }} style={[styles.aBtn, { backgroundColor: 'rgba(255,255,255,0.14)', marginEnd: 10 }]}>
              <Txt bold size={16} style={{ color: '#fff' }}>{t('updLater')}</Txt>
            </Pressable>
            <Pressable onPress={install} android_ripple={{ color: 'rgba(0,0,0,0.12)' }} style={[styles.aBtn, { backgroundColor: '#fff' }]}>
              <Txt bold size={16} style={{ color: '#000' }}>{t('updInstall')}</Txt>
            </Pressable>
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <Btn kind="glass" title={t('updLater')} onPress={later} style={{ flex: 1 }} />
            <Btn kind="light" title={t('updInstall')} onPress={install} style={{ flex: 1 }} />
          </View>
        )}
      </Glass>
    </Animated.View>
  );
}

// Small markdown renderer: headings, bullets, numbered lists, **bold**; HTML tags are dropped.
function Inline({ text, size, bold }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return (
    <Txt size={size} bold={bold} style={{ lineHeight: size * 1.5 }}>
      {parts.map((p, i) => (/^\*\*.*\*\*$/.test(p) ? <Txt key={i} bold size={size}>{p.slice(2, -2)}</Txt> : p.replace(/`/g, '')))}
    </Txt>
  );
}
function Markdown({ text }) {
  const lines = text.replace(/\r/g, '').replace(/<[^>]+>/g, '').split('\n');
  return lines.map((l, i) => {
    const s = l.trim();
    if (!s) return <View key={i} style={{ height: 6 }} />;
    const h = /^(#{1,6})\s+(.*)$/.exec(s);
    if (h) return <View key={i} style={{ marginTop: 6 }}><Inline text={h[2]} size={h[1].length <= 2 ? 17 : 15} bold /></View>;
    const b = /^[-*•]\s+(.*)$/.exec(s) || /^(\d+[.)]\s+.*)$/.exec(s);
    if (b) return <View key={i} style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}><Txt size={14}>{/^\d/.test(b[1]) ? '' : '•'}</Txt><View style={{ flex: 1 }}><Inline text={b[1]} size={14} /></View></View>;
    return <Inline key={i} text={s} size={14} />;
  });
}

const styles = StyleSheet.create({
  back: { ...StyleSheet.absoluteFillObject, zIndex: 200, elevation: 200, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 22 },
  card: { width: '100%', maxWidth: 440, padding: 20 },
  aBtn: { flex: 1, minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', elevation: 2 },
});
