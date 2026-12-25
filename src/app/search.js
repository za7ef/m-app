import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, TextInput, FlatList, ActivityIndicator, Dimensions, ScrollView, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useStore, useTheme } from '../store';
import { Txt, Row, Glass, IconBtn, Press } from '../components/ui';
import { Poster } from '../components/media';
import { openMeta } from '../components/openMeta';
import { search, fetchCatalog, allowedFor } from '../addons';
import { tmdbOn, smartSearch, YEAR_OPTIONS, inYears } from '../tmdb';
import { getRecent, addRecent, clearRecent } from '../recentSearches';
import { t } from '../i18n';

const { width: W } = Dimensions.get('window');
const COLS = 3, GAP = 10, PW = (W - 32 - GAP * (COLS - 1)) / COLS;

const yearLabel = (v) => {
  const now = new Date().getFullYear();
  if (v === 'this') return String(now);
  if (v === 'last') return String(now - 1);
  if (/^\d{4}s$/.test(v)) return v === '1990s' ? t('yr90s') : t('yrDecade', { d: v.slice(0, 4) });
  return t('yr_' + v);
};

function Chip({ label, active, onPress }) {
  const th = useTheme();
  return (
    <Press onPress={onPress} scale={0.95}>
      <View style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center',
        backgroundColor: active ? th.accent : th.card, borderWidth: active ? 0 : 1, borderColor: 'rgba(255,255,255,0.08)' }}>
        <Txt bold={active} size={14} style={{ color: active ? th.onAccent : th.text }}>{label}</Txt>
      </View>
    </Press>
  );
}

function ChipRow({ children }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }} style={{ flexGrow: 0, marginBottom: 12 }}>
      {children}
    </ScrollView>
  );
}

export default function Search() {
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { addons, profile } = useStore();
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [trending, setTrending] = useState([]);
  const [busy, setBusy] = useState(false);
  const [year, setYear] = useState('all');
  const [recent, setRecent] = useState([]);
  const timer = useRef(null);
  const reqId = useRef(0); // only the latest query may set results / busy
  const useTmdb = tmdbOn();

  useEffect(() => {
    const cm = addons.find((a) => a.id === 'com.linvo.cinemeta');
    if (cm) fetchCatalog(cm, 'movie', 'top').then((m) => setTrending(m.slice(0, 30))).catch(() => {});
    getRecent().then(setRecent);
  }, []);

  // text search (debounced); TMDB smart search first, the add-ons' own search merged in after it
  useEffect(() => {
    clearTimeout(timer.current);
    const id = ++reqId.current;
    if (q.trim().length < 2) { setRes(null); setBusy(false); return; }
    timer.current = setTimeout(async () => {
      setBusy(true);
      const [a, b] = await Promise.all([
        useTmdb ? smartSearch(q.trim(), year).catch(() => []) : Promise.resolve([]),
        search(addons, q.trim()).catch(() => []),
      ]);
      if (id !== reqId.current) return; // a newer query is running
      const key = (m) => `${String(m.name || '').toLowerCase()}|${String(m.releaseInfo || '').slice(0, 4)}`;
      const seen = new Set(a.map(key));
      const merged = [...a, ...b.filter((m) => inYears(m, year) && !seen.has(key(m)))];
      setRes(merged); setBusy(false);
      if (merged.length) addRecent(q.trim()).then(setRecent);
    }, 450);
    return () => clearTimeout(timer.current);
  }, [q, year]);

  const searching = q.trim().length >= 2;
  const yearRow = useTmdb ? (
    <ChipRow>
      {YEAR_OPTIONS.map((v) => <Chip key={v} label={yearLabel(v)} active={year === v} onPress={() => setYear(v)} />)}
    </ChipRow>
  ) : null;

  const header = (
    <Row gap={10} style={{ marginHorizontal: 16, marginBottom: 12 }}>
      <Glass radius={23} style={{ flex: 1 }}>
        <Row gap={8} style={{ paddingHorizontal: 14, height: 46 }}>
          <Ionicons name="search" size={19} color={th.sub} />
          <TextInput value={q} onChangeText={setQ} placeholder={t('searchPh')} placeholderTextColor={th.dim} autoFocus
            style={{ flex: 1, color: th.text, fontSize: 16 }} autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing" />
          {busy ? <ActivityIndicator color={th.accent} /> : null}
          {useTmdb ? (
            <Press onPress={() => router.push('/library')} scale={0.9} hitSlop={10}>
              <Ionicons name="options-outline" size={22} color={th.sub} />
            </Press>
          ) : null}
        </Row>
      </Glass>
      <IconBtn name="close" onPress={() => router.back()} />
    </Row>
  );

  const posterGrid = (data, extra = {}) => (
    <FlatList data={data} numColumns={COLS} keyExtractor={(m) => m.id}
      columnWrapperStyle={{ gap: GAP, paddingHorizontal: 16 }} contentContainerStyle={{ gap: GAP, paddingBottom: 120 }}
      keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      initialNumToRender={12} maxToRenderPerBatch={12} windowSize={7} removeClippedSubviews
      renderItem={({ item, index }) => <Poster meta={item} width={PW} height={PW * 1.5} index={index % 12}
        onPress={() => openMeta(router, item)} />}
      {...extra} />
  );

  // 1) typing: results
  if (searching) {
    const data = (res || []).filter((m) => allowedFor(profile, m));
    return (
      <View style={{ flex: 1, backgroundColor: th.bg, paddingTop: insets.top + 8 }}>
        {header}
        {yearRow}
        {res && !data.length && !busy ? <Txt sub center style={{ marginTop: 40 }}>{t('noResults')}</Txt> : null}
        {posterGrid(data)}
      </View>
    );
  }

  // 2) empty: recent searches (and the old top list when TMDB is off)
  if (useTmdb) {
    return (
      <View style={{ flex: 1, backgroundColor: th.bg, paddingTop: insets.top + 8 }}>
        {header}
        {recent.length ? (
          <View style={{ paddingHorizontal: 16 }}>
            <Row style={{ marginBottom: 10 }}>
              <Txt bold size={18} style={{ flex: 1 }}>{t('recentSearches')}</Txt>
              <Press onPress={() => clearRecent().then(setRecent)} scale={0.9} hitSlop={10}>
                <Ionicons name="trash-outline" size={20} color={th.sub} />
              </Press>
            </Row>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {recent.map((r) => <Chip key={r} label={r} onPress={() => setQ(r)} />)}
            </View>
          </View>
        ) : null}
      </View>
    );
  }
  const data = trending.filter((m) => allowedFor(profile, m));
  return (
    <View style={{ flex: 1, backgroundColor: th.bg, paddingTop: insets.top + 8 }}>
      {header}
      <Txt bold size={18} style={{ marginHorizontal: 16, marginBottom: 10 }}>{t('topSearches')}</Txt>
      {posterGrid(data)}
    </View>
  );
}
