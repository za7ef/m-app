// Small persistent diagnostics log shown in Settings ("Last crash log"): engine panics (Go), native exceptions,
// the last fatal JS error, iOS memory warnings, and whether the previous session ended while in the background
// (iOS kills suspended apps that use too much memory; that looks like a crash when you come back).
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Engine from '../modules/m-torrent/src';
import { APP_VERSION } from './config';

const LOG = 'm-app:diagLog';
const STATE = 'm-app:lifecycle';
const add = async (line) => {
  try {
    const old = (await AsyncStorage.getItem(LOG)) || '';
    await AsyncStorage.setItem(LOG, (old + `\n${new Date().toISOString()} v${APP_VERSION} ${line}`).slice(-8000));
  } catch {}
};
export const diag = add;

let started = false;
export function startDiag() {
  if (started) return; started = true;
  AsyncStorage.getItem(STATE).then((prev) => {
    if (!prev) return;
    const [st, at] = prev.split('|');
    const mins = at ? Math.round((Date.now() - Number(at)) / 60000) : '?';
    if (st === 'background') add(`previous session ended while in the background (${mins} min ago): closed by iOS (memory/suspension) or swiped away`);
    else if (st === 'active') add(`previous session ended while on screen (${mins} min ago): the app crashed or was force-closed`);
  }).catch(() => {}).finally(() => AsyncStorage.setItem(STATE, 'active|' + Date.now()).catch(() => {}));
  AppState.addEventListener('change', (st) => {
    if (st === 'background' || st === 'active') AsyncStorage.setItem(STATE, st + '|' + Date.now()).catch(() => {});
  });
  AppState.addEventListener('memoryWarning', () => add('iOS memory warning'));
}

export async function readDiag() {
  const [js, mine, eng] = await Promise.all([
    AsyncStorage.getItem('m-app:lastCrash').catch(() => null),
    AsyncStorage.getItem(LOG).catch(() => null),
    Engine.engineAvailable ? Engine.crashLog() : Promise.resolve(''),
  ]);
  const parts = [];
  if (mine) parts.push('— App —' + mine);
  if (js) parts.push('— JS —\n' + js);
  if (eng && eng.trim()) parts.push('— Engine/native —\n' + eng.slice(-6000));
  return parts.join('\n\n');
}
export async function clearDiag() {
  await Promise.all([AsyncStorage.removeItem(LOG), AsyncStorage.removeItem('m-app:lastCrash'), Engine.engineAvailable ? Engine.clearCrashLog() : null].map((p) => Promise.resolve(p).catch(() => {})));
}
