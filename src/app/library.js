// «المكتبة» / Library: browse with combinable filters (tab, genre, origin, year, sort) over TMDB discover.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, FlatList, ActivityIndicator, Dimensions, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useStore, useTheme } from '../store';
import { Txt, Row, Glass, Press, IconBtn } from '../components/ui';
import { Poster } from '../components/media';
import { openMeta } from '../components/openMeta';
import { allowedFor } from '../addons';
import { browse, GENRES, ORIGINS, SORTS, libYears } from '../tmdb';
import { t } from '../i18n';

const { width: W } = Dimensions.get('window');
const COLS = 3, GAP = 10, PW = (W - 32 - GAP * (COLS - 1)) / COLS;
const DEF = { tab: 'movie', genre: 'all', origin: 'all', year: 'all', sort: 'popular' };

const yearText = (v) => (v === 'all' ? t('libAll') : /^\d{4}$/.test(v) ? v : v === 'old' ? t('yr_old80') : v === '1990s' ? t('yr90s') : t('yrDecade', { d: v.slice(0, 4) }));

function FChip({ label, active, filled, onPress }) {
  const th = useTheme();
  return (
    <Press onPress={onPress} scale={0.95}>
      <View style={{ paddingHorizontal: 16, height: 34, borderRadius: 17, justifyContent: 'center',
        backgroundColor: active && filled ? th.accent : 'rgba(255,255,255,0.04)',
        borderWidth: 1.2, borderColor: active ? th.accent : 'rgba(255,255,255,0.12)' }}>
        <Txt bold={active} size={14} style={{ color: active ? (filled ? th.onAccent : th.accent2 || th.accent) : th.sub }}>{label}</Txt>
      </View>
    </Press>
  );
}

function FRow({ icon, label, items, value, onChange, filled }) {
  const th = useTheme();
  return (
    <Row gap={0} style={{ marginTop: 12 }}>
      <Row gap={6} style={{ width: 92, paddingHorizontal: 12 }}>
        <Ionicons name={icon} size={18} color={th.sub} />
        <Txt bold size={14} sub numberOfLines={1}>{label}</Txt>
      </Row>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ gap: 8, paddingRight: 12 }}>
        {items.map(([v, l]) => <FChip key={v} label={l} active={value === v} filled={filled} onPress={() => onChange(v)} />)}
      </ScrollView>
    </Row>
  );
}

export default function Library() {
  const th = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { profile } = useStore();
  const [f, setF] = useState(DEF);
  const [grid, setGrid] = useState({ items: [], page: 0, more: true, loading: true });
  const gRef = useRef(grid); gRef.current = grid;
  const req = useRef(0);
  const set = (k) => (v) => setF((o) => {
    const n = { ...o, [k]: v };
    if (k === 'tab' && n.genre !== 'anime' && !GENRES[v === 'series' ? 'series' : 'movie'].some(([id]) => id === n.genre)) n.genre = 'all';
    return n;
  });

  const load = useCallback(async (reset) => {
    const g = gRef.current;
    if (!reset && (g.loading || !g.more)) return;
    const id = reset ? ++req.current : req.current;
    const page = reset ? 1 : g.page + 1;
    const base = reset ? [] : g.items;
    gRef.current = { items: base, page: reset ? 0 : g.page, more: true, loading: true };
    setGrid(gRef.current);
    try {
      const r = await browse(f, page);
      if (id !== req.current) return;
      const have = new Set(base.map((m) => m.id));
      setGrid({ items: [...base, ...r.items.filter((m) => !have.has(m.id))], page, more: r.more, loading: false });
    } catch { if (id === req.current) setGrid((x) => ({ ...x, loading: false, more: false })); }
  }, [f]);
  useEffect(() => { if (f.tab !== 'shorts') load(true); else setGrid({ items: [], page: 0, more: false, loading: false }); }, [f]);

  const gen = f.tab === 'series' ? GENRES.series : GENRES.movie;
  const head = (
    <View style={{ paddingHorizontal: 12, paddingBottom: 14 }}>
      <Row style={{ marginBottom: 8, marginHorizontal: 4 }}>
        <Txt bold size={26} style={{ flex: 1 }}>{t('library')}</Txt>
        <IconBtn name="close" onPress={() => router.back()} />
      </Row>
      <Glass radius={26} style={{ paddingBottom: 14 }}>
        <Row gap={28} style={{ paddingHorizontal: 20, paddingTop: 14 }}>
          {[['movie', t('catMovies')], ['series', t('catSeries')], ['shorts', t('libShorts')]].map(([v, l]) => (
            <Press key={v} onPress={() => set('tab')(v)} scale={0.96}>
              <View style={{ alignItems: 'center' }}>
                <Txt bold size={19} style={{ color: f.tab === v ? th.accent : th.sub }}>{l}</Txt>
                <View style={{ height: 3, width: 46, borderRadius: 2, marginTop: 8, backgroundColor: f.tab === v ? th.accent : 'transparent' }} />
              </View>
            </Press>
          ))}
        </Row>
        {f.tab === 'shorts' ? null : (<>
        <FRow icon="albums-outline" label={t('libGenre')} value={f.genre} onChange={set('genre')}
          items={[['all', t('libAll')], ['anime', t('cat_anime')], ...gen.map(([id, k]) => [id, t('g_' + k)])]} />
        <FRow icon="globe-outline" label={t('libOrigin')} value={f.origin} onChange={set('origin')}
          items={[['all', t('libAll')], ...ORIGINS.map(([k]) => [k, t('o_' + k)])]} />
        <FRow icon="calendar-outline" label={t('libYear')} value={f.year} onChange={set('year')}
          items={libYears().map((v) => [v, yearText(v)])} />
        <FRow icon="swap-vertical-outline" label={t('libSort')} value={f.sort} onChange={set('sort')} filled
          items={SORTS.map((v) => [v, t('sort_' + v)])} />
        </>)}
      </Glass>
      {f.tab === 'shorts' ? (
        <View style={{ alignItems: 'center', marginTop: 80 }}>
          <Ionicons name="phone-portrait-outline" size={44} color={th.dim} />
          <Txt bold size={18} center style={{ marginTop: 12 }}>{t('libSoon')}</Txt>
        </View>
      ) : null}
    </View>
  );
  const data = f.tab === 'shorts' ? [] : grid.items.filter((m) => allowedFor(profile, m));
  return (
    <View style={{ flex: 1, backgroundColor: th.bg, paddingTop: insets.top + 6 }}>
      <FlatList data={data} numColumns={COLS} keyExtractor={(m) => m.id} ListHeaderComponent={head}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: 16 }} contentContainerStyle={{ gap: 14, paddingBottom: 120 + insets.bottom }}
        onEndReached={() => load(false)} onEndReachedThreshold={0.6}
        initialNumToRender={12} maxToRenderPerBatch={12} windowSize={7} removeClippedSubviews
        ListEmptyComponent={!grid.loading && f.tab !== 'shorts' ? <Txt sub center style={{ marginTop: 40 }}>{t('noResults')}</Txt> : null}
        ListFooterComponent={grid.loading ? <ActivityIndicator color={th.accent} style={{ marginVertical: 24 }} /> : null}
        renderItem={({ item, index }) => (
          <View style={{ width: PW }}>
            <Poster meta={item} width={PW} height={PW * 1.5} index={index % 12} onPress={() => openMeta(router, item)} />
            <Txt bold size={13} numberOfLines={2} style={{ marginTop: 6 }}>{item.name}</Txt>
          </View>
        )} />
    </View>
  );
}
