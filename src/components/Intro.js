import React, { useEffect } from 'react';
import { StyleSheet, Pressable, Dimensions, Text } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path, Defs, LinearGradient as SvgGrad, Stop, G } from 'react-native-svg';
import Animated, {
  useSharedValue, useAnimatedStyle, useAnimatedProps, withTiming, withDelay, withSequence, withSpring, Easing, runOnJS,
  useReducedMotion, interpolate,
} from 'react-native-reanimated';

// Launch animation for «سهرة» (~2.1 s, tap to skip):
// the «س» stroke draws itself (teeth first, then the bowl, right to left) → red glow blooms →
// the white play triangle pops in with a small bounce and flash → the wordmark fades in → zoom/fade into the app.
// Reduce Motion: the finished logo simply fades in and out. The native splash is a plain screen of the same colour,
// so the hand-off is seamless.
export const INTRO_BG = '#10060D';
const { width: W } = Dimensions.get('window');
const MARK = Math.min(W * 0.5, 280);
const STROKE = 'M790 280 V420 Q790 480 735 480 Q680 480 680 420 V360 V420 Q680 480 625 480 Q570 480 570 420 V330 V430 Q570 500 500 500 H450 C240 500 230 820 430 820 C580 820 640 740 640 640';
const PLAY = 'M395 600 Q395 580 412 590 L490 640 Q505 652 490 664 L412 714 Q395 724 395 704 Z';
const LEN = 1800; // stroke length in viewBox units
const SHIFT = 'translate(-26 -38)'; // centres the mark in the 1024 box
const AnimatedPath = Animated.createAnimatedComponent(Path);
// play centre in viewBox units (after SHIFT), for scaling it around its own centre
const PCX = (450 - 26) / 1024, PCY = (652 - 38) / 1024;

export default function Intro({ onDone }) {
  const reduce = useReducedMotion();
  const draw = useSharedValue(0);
  const glow = useSharedValue(0);
  const play = useSharedValue(0);
  const flash = useSharedValue(0);
  const word = useSharedValue(0);
  const out = useSharedValue(0);
  const all = useSharedValue(reduce ? 0 : 1);

  const finish = () => onDone && onDone();
  const exit = (d = 0) => {
    out.value = withDelay(d, withTiming(1, { duration: reduce ? 250 : 420, easing: Easing.in(Easing.cubic) }, (f) => { if (f) runOnJS(finish)(); }));
  };

  useEffect(() => {
    if (reduce) {
      draw.value = 1; glow.value = 0.6; play.value = 1; word.value = 1;
      all.value = withTiming(1, { duration: 250 });
      exit(700);
      return;
    }
    draw.value = withTiming(1, { duration: 900, easing: Easing.inOut(Easing.cubic) });
    glow.value = withDelay(780, withSequence(withTiming(1, { duration: 280 }), withTiming(0.6, { duration: 400 })));
    play.value = withDelay(1000, withSpring(1, { damping: 9, stiffness: 220, mass: 0.6 }));
    flash.value = withDelay(1020, withSequence(withTiming(1, { duration: 90 }), withTiming(0, { duration: 320 })));
    word.value = withDelay(1200, withTiming(1, { duration: 350, easing: Easing.out(Easing.cubic) }));
    exit(1680);
  }, []);

  const strokeProps = useAnimatedProps(() => ({ strokeDashoffset: LEN * (1 - draw.value) }));
  const glowSt = useAnimatedStyle(() => ({ opacity: glow.value, transform: [{ scale: 0.9 + glow.value * 0.15 }] }));
  const playSt = useAnimatedStyle(() => ({ opacity: Math.min(1, play.value * 2), transform: [{ scale: play.value }] }));
  const flashSt = useAnimatedStyle(() => ({ opacity: flash.value * 0.55, transform: [{ scale: 0.6 + flash.value * 0.8 }] }));
  const wordSt = useAnimatedStyle(() => ({ opacity: word.value, transform: [{ translateY: (1 - word.value) * 10 }] }));
  const rootSt = useAnimatedStyle(() => ({ opacity: (1 - out.value) * all.value }));
  const zoomSt = useAnimatedStyle(() => ({ transform: [{ scale: 1 + out.value * 1.6 }] }));

  const px = PCX * MARK, py = PCY * MARK, ps = MARK * 0.24;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: INTRO_BG, zIndex: 100 }, rootSt]}>
      <Pressable style={styles.center} onPress={() => exit(0)}>
        <Animated.View style={[styles.center, zoomSt]}>
          <Animated.View style={{ width: MARK, height: MARK }}>
            <Animated.View style={[StyleSheet.absoluteFill, glowSt]} pointerEvents="none">
              <Image source={require('../../assets/intro-glow.png')} style={{ width: MARK, height: MARK }} contentFit="contain" />
            </Animated.View>
            <Svg width={MARK} height={MARK} viewBox="0 0 1024 1024">
              <Defs>
                <SvgGrad id="red" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor="#ff5a64" />
                  <Stop offset="0.5" stopColor="#E50914" />
                  <Stop offset="1" stopColor="#82063A" />
                </SvgGrad>
              </Defs>
              <G transform={SHIFT}>
                <AnimatedPath d={STROKE} fill="none" stroke="url(#red)" strokeWidth={78} strokeLinecap="round" strokeLinejoin="round"
                  strokeDasharray={`${LEN} ${LEN}`} animatedProps={strokeProps} />
              </G>
            </Svg>
            <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: px - ps, top: py - ps, width: ps * 2, height: ps * 2, borderRadius: ps, backgroundColor: '#fff' }, flashSt]} />
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transformOrigin: [px, py, 0] }, playSt]}>
              <Svg width={MARK} height={MARK} viewBox="0 0 1024 1024">
                <G transform={SHIFT}><Path d={PLAY} fill="#fff" /></G>
              </Svg>
            </Animated.View>
          </Animated.View>
          <Animated.View style={[{ marginTop: 18 }, wordSt]}>
            <Text style={styles.word}>سهرة</Text>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  word: { color: '#fff', fontSize: 30, fontWeight: '800', letterSpacing: 0.5, opacity: 0.92 },
});
