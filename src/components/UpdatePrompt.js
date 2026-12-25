// On launch: compare the latest GitHub Release with this build and offer the update. Silent on any failure.
import React, { useEffect, useState } from 'react';
import { View, ScrollView, Linking, StyleSheet, Platform, Dimensions, BackHandler, Pressable } from 'react-native';
const AND = Platform.OS === 'android';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Txt, Btn, Glass } from './ui';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { APP_VERSION } from '../config';
import * as LegacyFS from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';

// Android self-update: download the APK into the cache (progress shown in the card), then hand it to the system
// installer through Expo's FileProvider (content:// URI + read grant). Same release key every build, so it updates
// in place. If "install unknown apps" isn't allowed yet, the installer can't open; we send him to that setting for
// our package and retry once he comes back.
const FLAG_GRANT_READ_URI_PERMISSION = 1;
const FLAG_ACTIVITY_NEW_TASK = 0x10000000;
async function openInstaller(fileUri) {
  const uri = await LegacyFS.getContentUriAsync(fileUri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: uri, type: 'application/vnd.android.package-archive', flags: FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK,
  });
}
async function openUnknownSourcesSetting() {
  await IntentLauncher.startActivityAsync('android.settings.MANAGE_UNKNOWN_APP_SOURCES', { data: 'package:com.za7ef.mapp' });
}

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
  // every hook stays above the early return: rel goes null -> release, and a hook after it changed the hook count
  const [dl, setDl] = useState(null); // Android: null | { p: 0..1 } | { file } (downloaded) | { err }
  if (!rel) return null;
  const rtl = isRTL();
  const later = () => { snooze(rel.tag_name); setRel(null); };
  // Install: Android opens the APK file directly; iOS opens the release page (the IPA is installed via SideStore).
  const androidInstall = async (apk) => {
    if (dl && dl.p != null) return;
    try {
      const file = LegacyFS.cacheDirectory + (apk.name || 'Sahra.apk').replace(/[^\w.-]/g, '_');
      await LegacyFS.deleteAsync(file, { idempotent: true }).catch(() => {});
      setDl({ p: 0 });
      const task = LegacyFS.createDownloadResumable(apk.browser_download_url, file, {}, (e) => {
        const tot = e.totalBytesExpectedToWrite || apk.size || 0;
        if (tot > 0) setDl({ p: Math.min(1, e.totalBytesWritten / tot) });
      });
      const r = await task.downloadAsync();
      if (!r || (r.status && r.status >= 400)) throw new Error('download ' + (r && r.status));
      setDl({ file });
      await runInstaller(file);
    } catch (e) { setDl({ err: true }); }
  };
  const runInstaller = async (file) => {
    try { await openInstaller(file); }
    catch { // installer couldn't open: most likely "install unknown apps" not allowed yet
      try { await openUnknownSourcesSetting(); await openInstaller(file); } catch { setDl({ file, err: true }); }
    }
  };
  const install = () => {
    const apk = (rel.assets || []).find((a) => /\.apk$/i.test(a.name || ''));
    if (AND && apk) { androidInstall(apk); return; }
    const url = Platform.OS === 'android' && apk ? apk.browser_download_url : rel.html_url;
    Linking.openURL(url).catch(() => Linking.openURL(rel.html_url).catch(() => {}));
    setRel(null);
  };
  // While a profile picker, PIN, intro or another full-screen page is up, `enabled` is false: the found release
  // waits here and the prompt shows once the home screen is back (never two modal layers at once).
  if (!enabled) return null;
  const allow = async () => { try { await openUnknownSourcesSetting(); if (dl?.file) await runInstaller(dl.file); } catch {} };
  return <Card rel={rel} rtl={rtl} later={later} install={install} dl={dl} allow={allow} />;
}

// Plain overlay inside the app's root view, not a native <Modal>: on iOS a Modal that closes while another
// full-screen page is being presented could stay mounted invisibly and swallow every touch. When the prompt is
// dismissed this whole tree unmounts, so nothing is left behind. Liquid Glass card, backdrop dimmed 40 %.
function Card({ rel, rtl, later, install, dl, allow }) {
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
        {AND && dl ? (
          <View style={{ marginTop: 14 }}>
            {dl.p != null ? (
              <>
                <Txt size={14} center style={{ marginBottom: 8 }}>{t('updDownloading')} {Math.round(dl.p * 100)}%</Txt>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
                  <View style={{ width: `${Math.round(dl.p * 100)}%`, height: 6, backgroundColor: '#fff' }} />
                </View>
              </>
            ) : dl.err ? (
              <Txt size={13} center style={{ marginBottom: 4 }}>{dl.file ? t('updAllowHint') : t('updFailed')}</Txt>
            ) : null}
          </View>
        ) : null}
        {AND ? (
          // Android: plain, solid buttons with a fixed height and their own layer, always kept inside the card
          <View style={{ flexDirection: 'row', marginTop: 16, flexShrink: 0, minHeight: 48 }}>
            <Pressable onPress={later} android_ripple={{ color: 'rgba(255,255,255,0.15)' }} style={[styles.aBtn, { backgroundColor: 'rgba(255,255,255,0.14)', marginEnd: 10 }]}>
              <Txt bold size={16} style={{ color: '#fff' }}>{t('updLater')}</Txt>
            </Pressable>
            <Pressable onPress={dl?.err && dl?.file ? allow : install} disabled={dl?.p != null} android_ripple={{ color: 'rgba(0,0,0,0.12)' }} style={[styles.aBtn, { backgroundColor: '#fff' }]}>
              <Txt bold size={16} style={{ color: '#000' }}>{dl?.err && dl?.file ? t('updAllow') : dl?.p != null ? '…' : t('updInstall')}</Txt>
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
