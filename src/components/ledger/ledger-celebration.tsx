import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { Colors } from '@/constants/theme';
import type { LedgerType } from '@/data/ledger';

const CATEGORY_EMOJI: Record<string, string> = {
  餐饮: '🍜', 买菜: '🥬', 交通: '🚌', 购物: '🛍️', 娱乐: '🎮', 旅行: '✈️', 房租水电: '🏠', 礼物: '🎁', 医疗: '💊',
  工资: '💼', 红包: '🧧', 退款: '↩️', 结清: '🤝',
};

export function categoryEmoji(category: string) {
  return CATEGORY_EMOJI[category] ?? '🧾';
}

export type LedgerCelebrationData = {
  type: LedgerType;
  /** 显示在飞进去的小票上，比如「$38.60」 */
  amount: string;
  /** 「晚饭 日料」；一次记了多笔时是「3 笔」 */
  title: string;
  emoji: string;
};

/**
 * 记完一笔的小动画（和「放进冰箱」同一个风格）：
 * 支出 → 小票飞进账本；收入 → 硬币掉进小猪存钱罐；结清 → 两个人击掌。
 * 大约 1.5 秒自己消失，点一下马上关掉。
 */
export function LedgerCelebration({ data, onComplete }: { data: LedgerCelebrationData; onComplete: () => void }) {
  const backdrop = useSharedValue(0);
  const scene = useSharedValue(0);
  const lid = useSharedValue(0);
  const item = useSharedValue(0);
  const sparkle = useSharedValue(0);
  const success = useSharedValue(0);
  const reaction = useSharedValue(0);
  const kind = data.type === 'in' ? 'piggy' : data.type === 'settle' ? 'highfive' : 'book';

  useEffect(() => {
    const rm = ReduceMotion.System;
    backdrop.set(withTiming(1, { duration: 160, easing: Easing.out(Easing.quad), reduceMotion: rm }));
    scene.set(withSpring(1, { damping: 13, stiffness: 140, reduceMotion: rm }));
    lid.set(withSequence(
      withDelay(60, withTiming(1, { duration: 200, easing: Easing.out(Easing.cubic), reduceMotion: rm })),
      withDelay(380, withTiming(0, { duration: 200, easing: Easing.inOut(Easing.cubic), reduceMotion: rm })),
    ));
    item.set(withDelay(120, withTiming(1, { duration: 460, easing: Easing.inOut(Easing.cubic), reduceMotion: rm })));
    reaction.set(withDelay(560, withSequence(
      withTiming(1, { duration: 100, reduceMotion: rm }),
      withTiming(-0.8, { duration: 100, reduceMotion: rm }),
      withTiming(0.4, { duration: 90, reduceMotion: rm }),
      withSpring(0, { damping: 8, stiffness: 190, reduceMotion: rm }),
    )));
    sparkle.set(withDelay(640, withSequence(
      withSpring(1, { damping: 8, stiffness: 180, reduceMotion: rm }),
      withDelay(240, withTiming(0, { duration: 180, reduceMotion: rm })),
    )));
    success.set(withDelay(660, withSpring(1, { damping: 10, stiffness: 160, reduceMotion: rm })));
    const exit = setTimeout(() => {
      backdrop.set(withTiming(0, { duration: 220, reduceMotion: rm }, (finished) => {
        if (finished) runOnJS(onComplete)();
      }));
    }, 1350);
    return () => clearTimeout(exit);
  }, [backdrop, item, lid, onComplete, reaction, scene, sparkle, success]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));
  const sceneStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scene.value, [0, 0.2, 1], [0, 1, 1], Extrapolation.CLAMP),
    transform: [
      { translateY: interpolate(scene.value, [0, 1], [30, 0], Extrapolation.CLAMP) },
      { scale: interpolate(scene.value, [0, 1], [0.7, 1], Extrapolation.CLAMP) },
    ],
  }));
  // 账本封面翻开再合上
  const coverStyle = useAnimatedStyle(() => ({
    opacity: interpolate(lid.value, [0, 1], [1, 0.8], Extrapolation.CLAMP),
    transform: [
      { perspective: 800 },
      { translateX: interpolate(lid.value, [0, 1], [0, -46], Extrapolation.CLAMP) },
      { rotateY: `${interpolate(lid.value, [0, 1], [0, -74], Extrapolation.CLAMP)}deg` },
    ],
  }));
  // 飞进去的东西：小票 / 硬币
  const itemStyle = useAnimatedStyle(() => {
    const endY = kind === 'piggy' ? -18 : 20;
    return {
      opacity: interpolate(item.value, [0, 0.6, 0.88, 1], [1, 1, 0.15, 0], Extrapolation.CLAMP),
      transform: [
        { translateX: interpolate(item.value, [0, 1], [kind === 'piggy' ? -70 : 86, 0], Extrapolation.CLAMP) },
        { translateY: interpolate(item.value, [0, 1], [-140, endY], Extrapolation.CLAMP) },
        { rotate: `${interpolate(item.value, [0, 1], [kind === 'piggy' ? -30 : 16, 0], Extrapolation.CLAMP)}deg` },
        { scale: interpolate(item.value, [0, 1], [1.12, 0.45], Extrapolation.CLAMP) },
      ],
    };
  });
  const reactionStyle = useAnimatedStyle(() => ({
    transform: kind === 'piggy'
      ? [{ rotate: `${reaction.value * 5}deg` }, { translateY: -Math.abs(reaction.value) * 6 }]
      : [{ translateY: -Math.abs(reaction.value) * 8 }, { scale: 1 + Math.abs(reaction.value) * 0.03 }],
  }));
  // 击掌：两只手从两边拍到中间
  const leftHand = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(item.value, [0, 0.8, 1], [-90, -14, -20], Extrapolation.CLAMP) },
      { rotate: `${interpolate(item.value, [0, 1], [-30, 8], Extrapolation.CLAMP)}deg` },
    ],
  }));
  const rightHand = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(item.value, [0, 0.8, 1], [90, 14, 20], Extrapolation.CLAMP) },
      { rotate: `${interpolate(item.value, [0, 1], [30, -8], Extrapolation.CLAMP)}deg` },
      { scaleX: -1 },
    ],
  }));
  const clapStyle = useAnimatedStyle(() => ({
    opacity: interpolate(item.value, [0.7, 0.85, 1], [0, 1, 0.9], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(item.value, [0.7, 1], [0.4, 1.1], Extrapolation.CLAMP) }],
  }));
  const sparkleStyle = useAnimatedStyle(() => ({
    opacity: sparkle.value,
    transform: [
      { rotate: `${interpolate(sparkle.value, [0, 1], [-20, 12], Extrapolation.CLAMP)}deg` },
      { scale: interpolate(sparkle.value, [0, 1], [0.2, 1], Extrapolation.CLAMP) },
    ],
  }));
  const successStyle = useAnimatedStyle(() => ({
    opacity: success.value,
    transform: [
      { translateY: interpolate(success.value, [0, 1], [12, 0], Extrapolation.CLAMP) },
      { scale: interpolate(success.value, [0, 1], [0.7, 1], Extrapolation.CLAMP) },
    ],
  }));

  const particles = kind === 'piggy' ? ['✦', '¥', '✧'] : kind === 'highfive' ? ['♡', '✦', '♡'] : ['✦', '★', '✧'];
  const title = kind === 'piggy' ? `收入 ${data.amount} 记好了` : kind === 'highfive' ? `结清 ${data.amount}` : `记下 ${data.title} ${data.amount}`;
  const subtitle = kind === 'piggy' ? '小猪存钱罐 +1 🐷' : kind === 'highfive' ? '两清啦，谁也不欠谁 🤝' : '账本收好啦，月底不迷糊 📒';

  return (
    <Modal transparent animationType="none" visible statusBarTranslucent onRequestClose={onComplete}>
      <Pressable accessibilityRole="button" accessibilityLabel="关闭" onPress={onComplete} style={styles.fill}>
        <Animated.View accessibilityViewIsModal accessibilityLiveRegion="polite" style={[styles.backdrop, backdropStyle]}>
          <Animated.View style={[styles.scene, sceneStyle]}>
            <Animated.Text style={[styles.sparkle, styles.sparkleLeft, sparkleStyle]}>{particles[0]}</Animated.Text>
            <Animated.Text style={[styles.sparkle, styles.sparkleRight, sparkleStyle]}>{particles[1]}</Animated.Text>
            <Animated.Text style={[styles.sparkle, styles.sparkleTop, sparkleStyle]}>{particles[2]}</Animated.Text>

            <View style={styles.stage}>
              {kind === 'book' ? (
                <>
                  <Animated.View style={[styles.slip, itemStyle]}>
                    <Text style={styles.slipEmoji}>{data.emoji}</Text>
                    <Text style={styles.slipAmount} numberOfLines={1}>{data.amount}</Text>
                  </Animated.View>
                  <Animated.View style={[styles.book, reactionStyle]}>
                    <View style={styles.bookPages}>
                      <View style={styles.pageLine} />
                      <View style={[styles.pageLine, styles.pageLineShort]} />
                      <View style={styles.pageLine} />
                      <View style={[styles.pageLine, styles.pageLineShort]} />
                    </View>
                    <Animated.View style={[styles.cover, coverStyle]}>
                      <View style={styles.coverBand} />
                      <View style={styles.coverFace}>
                        <View style={styles.faceRow}>
                          <Text style={styles.faceEye}>•</Text>
                          <Text style={styles.faceMouth}>ᴗ</Text>
                          <Text style={styles.faceEye}>•</Text>
                        </View>
                        <View style={styles.blushRow}>
                          <View style={styles.blush} />
                          <View style={styles.blush} />
                        </View>
                      </View>
                      <View style={styles.coverLabel}><Text style={styles.coverLabelText}>账本</Text></View>
                    </Animated.View>
                  </Animated.View>
                </>
              ) : kind === 'piggy' ? (
                <>
                  <Animated.Text style={[styles.coin, itemStyle]}>🪙</Animated.Text>
                  <Animated.View style={[styles.piggy, reactionStyle]}>
                    <View style={[styles.ear, styles.earLeft]} />
                    <View style={[styles.ear, styles.earRight]} />
                    <View style={styles.piggyBody}>
                      <View style={styles.slot} />
                      <View style={styles.piggyFaceRow}>
                        <Text style={styles.piggyEye}>•</Text>
                        <View style={styles.snout}><View style={styles.nostril} /><View style={styles.nostril} /></View>
                        <Text style={styles.piggyEye}>•</Text>
                      </View>
                      <View style={styles.blushRow}>
                        <View style={styles.blush} />
                        <View style={styles.blush} />
                      </View>
                    </View>
                    <View style={[styles.leg, styles.legLeft]} />
                    <View style={[styles.leg, styles.legRight]} />
                  </Animated.View>
                </>
              ) : (
                <View style={styles.highfive}>
                  <Animated.Text style={[styles.hand, leftHand]}>🖐️</Animated.Text>
                  <Animated.Text style={[styles.hand, rightHand]}>🖐️</Animated.Text>
                  <Animated.Text style={[styles.clap, clapStyle]}>💥</Animated.Text>
                </View>
              )}
            </View>

            <Animated.View style={[styles.successPill, successStyle]}>
              <View style={styles.checkCircle}><Text style={styles.checkText}>✓</Text></View>
              <View style={styles.successCopy}>
                <Text style={styles.successTitle} numberOfLines={1}>{title}</Text>
                <Text style={styles.successText}>{subtitle}</Text>
              </View>
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, backgroundColor: 'rgba(25, 43, 33, 0.56)' },
  scene: { width: '100%', maxWidth: 360, alignItems: 'center', gap: 22, paddingTop: 30 },
  stage: { width: 250, height: 250, alignItems: 'center', justifyContent: 'flex-end' },
  // 账本
  book: { zIndex: 2, width: 170, height: 196, shadowColor: '#102A20', shadowOffset: { width: 0, height: 16 }, shadowOpacity: 0.28, shadowRadius: 20, elevation: 9 },
  bookPages: { position: 'absolute', inset: 0, gap: 16, paddingTop: 40, paddingHorizontal: 22, borderRadius: 18, backgroundColor: '#FFFDF5', borderWidth: 4, borderColor: '#F1E7CF' },
  pageLine: { height: 5, borderRadius: 3, backgroundColor: '#E8DFC6' },
  pageLineShort: { width: '60%' },
  cover: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#3A8562', borderWidth: 4, borderColor: '#8CC7A4' },
  coverBand: { position: 'absolute', left: 14, top: 0, bottom: 0, width: 10, backgroundColor: '#2E6B4F' },
  coverFace: { alignItems: 'center', gap: 1, marginTop: -16 },
  faceRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  faceEye: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  faceMouth: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  blushRow: { flexDirection: 'row', justifyContent: 'space-between', width: 52, marginTop: -3 },
  blush: { width: 12, height: 6, borderRadius: 5, backgroundColor: '#F5A7A9C0' },
  coverLabel: { position: 'absolute', bottom: 30, paddingHorizontal: 14, paddingVertical: 4, borderRadius: 8, backgroundColor: '#FFF4D6' },
  coverLabelText: { color: '#2E6B4F', fontSize: 14, fontWeight: '700' },
  slip: { position: 'absolute', top: 18, zIndex: 3, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: '#F1E7CF', shadowColor: '#102A20', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 10, elevation: 6 },
  slipEmoji: { fontSize: 28 },
  slipAmount: { maxWidth: 140, color: Colors.light.text, fontSize: 20, fontWeight: '700' },
  // 存钱罐
  coin: { position: 'absolute', top: 20, zIndex: 1, fontSize: 56 },
  piggy: { zIndex: 2, width: 200, height: 170, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 12 },
  piggyBody: { width: 180, height: 132, alignItems: 'center', justifyContent: 'center', borderRadius: 66, backgroundColor: '#F6B7C1', borderWidth: 5, borderColor: '#FFE1E6', shadowColor: '#4B1C26', shadowOffset: { width: 0, height: 14 }, shadowOpacity: 0.24, shadowRadius: 18, elevation: 8 },
  slot: { position: 'absolute', top: 10, width: 46, height: 8, borderRadius: 4, backgroundColor: '#C9798A' },
  piggyFaceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  piggyEye: { color: '#6B2E3B', fontSize: 20, fontWeight: '700' },
  snout: { width: 42, height: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14, backgroundColor: '#F28FA2' },
  nostril: { width: 6, height: 9, borderRadius: 3, backgroundColor: '#B65A6E' },
  ear: { position: 'absolute', top: 20, width: 34, height: 34, borderTopLeftRadius: 6, borderTopRightRadius: 26, borderBottomLeftRadius: 26, borderBottomRightRadius: 26, backgroundColor: '#F28FA2', borderWidth: 4, borderColor: '#FFE1E6', zIndex: -1 },
  earLeft: { left: 32, transform: [{ rotate: '-18deg' }] },
  earRight: { right: 32, transform: [{ rotate: '78deg' }] },
  leg: { position: 'absolute', bottom: 2, width: 26, height: 18, borderRadius: 8, backgroundColor: '#E99AAA' },
  legLeft: { left: 44 },
  legRight: { right: 44 },
  // 击掌
  highfive: { width: 250, height: 200, alignItems: 'center', justifyContent: 'center' },
  hand: { position: 'absolute', fontSize: 84 },
  clap: { position: 'absolute', top: 10, fontSize: 52 },
  sparkle: { position: 'absolute', zIndex: 30, color: '#FFF4A8', fontSize: 39, textShadowColor: '#FFF5B0', textShadowRadius: 12 },
  sparkleLeft: { left: 26, top: 44 },
  sparkleRight: { right: 22, top: 101 },
  sparkleTop: { right: 66, top: 10, color: '#FFCFD4', fontSize: 32 },
  successPill: { width: '100%', minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 23, backgroundColor: '#FFFFFF', shadowColor: '#102A20', shadowOffset: { width: 0, height: 13 }, shadowOpacity: 0.22, shadowRadius: 20, elevation: 9 },
  checkCircle: { width: 43, height: 43, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: Colors.light.primary },
  checkText: { color: '#FFFFFF', fontSize: 21, fontWeight: '600' },
  successCopy: { flex: 1, minWidth: 0, gap: 4 },
  successTitle: { color: Colors.light.text, fontSize: 14, fontWeight: '600' },
  successText: { color: Colors.light.textSecondary, fontSize: 12, fontWeight: '500' },
});
