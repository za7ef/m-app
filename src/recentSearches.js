// Recent searches, stored on the device only (max 10, newest first).
import AsyncStorage from '@react-native-async-storage/async-storage';
const KEY = 'recentSearches.v1';
export async function getRecent() { try { const v = JSON.parse(await AsyncStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
export async function addRecent(q) {
  q = String(q || '').trim(); if (q.length < 2) return getRecent();
  const list = [q, ...(await getRecent()).filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 10);
  await AsyncStorage.setItem(KEY, JSON.stringify(list)).catch(() => {});
  return list;
}
export async function clearRecent() { await AsyncStorage.removeItem(KEY).catch(() => {}); return []; }
