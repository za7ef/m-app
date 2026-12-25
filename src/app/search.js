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
import { tmdbOn, smartSearch, discover, CATEGORIES, YEAR_OPTIONS, inYears } from '../tmdb';
import { t } from '../i18n';

const { width: W } = Dimensions.get('window');
const COLS = 3, GAP = 10, PW = (W - 32 - GAP * (COLS - 1)) / COLS;
const TILE_W = (W - 32 - 10) / 2;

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
  const [cat, setCat] = useState(null); // category object while browsing one
  const [ctype, setCtype] = useState('movie');
  const [grid, setGrid] = useState({ items: [], page: 0, more: true, loading: false });
  const timer = useRef(null);
  const reqId = useRef(0); // only the latest query may set results / busy
  const gridReq = useRef(0);
  const useTmdb = tmdbOn();

  useEffect(() => {
    const cm = addons.find((a) => a.id === 'com.linvo.cinemeta');
    if (cm) fetchCatalog(cm, 'movie', 'top').then((m) => setTrending(m.slice(0, 30))).catch(() => {});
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
    }, 450);
    return () => clearTimeout(timer.current);
  }, [q, year]);

  // category grid with infinite scroll
  const gRef = useRef(grid); gRef.current = grid;
  const loadPage = useCallback(async (reset) => {
    if (!cat) return;
    const g = gRef.current;
    if (!reset && (g.loading || !g.more)) return;
    const id = reset ? ++gridReq.current : gridReq.current;
    const page = reset ? 1 : g.page + 1;
    const base = reset ? [] : g.items;
    gRef.current = { items: base, page: reset ? 0 : g.page, more: true, loading: true };
    setGrid(gRef.current);
    try {
      const r = await discover(cat, cat.fixed || ctype, page, year);
      if (id !== gridReq.current) return;
      const have = new Set(base.map((m) => m.id));
      setGrid({ items: [...base, ...r.items.filter((m) => !have.has(m.id))], page, more: r.more, loading: false });
    } catch { if (id === gridReq.current) setGrid((g2) => ({ ...g2, loading: false, more: false })); }
  }, [cat, ctype, year]);
  useEffect(() => { if (cat) loadPage(true); }, [cat, ctype, year]);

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

  // 2) one category open
  if (cat) {
    const data = grid.items.filter((m) => allowedFor(profile, m));
    return (
      <View style={{ flex: 1, backgroundColor: th.bg, paddingTop: insets.top + 8 }}>
        {header}
        <Row gap={10} style={{ marginHorizontal: 16, marginBottom: 10 }}>
          <IconBtn name="chevron-forward" onPress={() => setCat(null)} />
          <Txt bold size={20} style={{ flex: 1 }}>{t('cat_' + cat.id)}</Txt>
        </Row>
        {!cat.fixed ? (
          <ChipRow>
            <Chip label={t('catMovies')} active={ctype === 'movie'} onPress={() => setCtype('movie')} />
            <Chip label={t('catSeries')} active={ctype === 'series'} onPress={() => setCtype('series')} />
          </ChipRow>
        ) : null}
        {yearRow}
        {!grid.loading && !data.length ? <Txt sub center style={{ marginTop: 40 }}>{t('noResults')}</Txt> : null}
        {posterGrid(data, {
          onEndReached: () => loadPage(false), onEndReachedThreshold: 0.6,
          ListFooterComponent: grid.loading ? <ActivityIndicator color={th.accent} style={{ marginVertical: 24 }} /> : null,
        })}
      </View>
    );
  }

  // 3) empty: categories (TMDB) or the old top list
  if (useTmdb) {
    return (
      <View style={{ flex: 1, backgroundColor: th.bg, paddingTop: insets.top + 8 }}>
        {header}
        {yearRow}
        <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 120 }}>
          <Txt bold size={18} style={{ marginBottom: 10 }}>{t('categories')}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {CATEGORIES.map((c) => (
              <Press key={c.id} scale={0.96} onPress={() => { setCtype(c.fixed || 'movie'); setCat(c); }}>
                <Glass radius={16} style={{ width: TILE_W }}>
                  <Row gap={10} style={{ height: 58, paddingHorizontal: 14 }}>
                    <Ionicons name={c.icon} size={22} color={th.accent} />
                    <Txt bold size={15} numberOfLines={1} style={{ flex: 1 }}>{t('cat_' + c.id)}</Txt>
                  </Row>
                </Glass>
              </Press>
            ))}
          </View>
        </ScrollView>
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
