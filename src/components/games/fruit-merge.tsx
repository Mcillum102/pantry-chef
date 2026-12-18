import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuroraBackdrop } from '@/components/aurora-backdrop';
import { GradientSurface } from '@/components/gradient-surface';
import { FadeInUp } from '@/components/motion';
import { Colors, DisplayText, Shadows } from '@/constants/theme';
import {
  canDrop,
  clampAim,
  createMergeGame,
  dropFruit,
  FRUITS,
  isInDanger,
  stepMergeGame,
  WATERMELON,
  WORLD,
  type MergeEvent,
  type MergeGame,
} from '@/data/fruit-merge';
import { usePersistentState } from '@/hooks/use-persistent-state';

/** 每个水果的 [x, y, r, angle]，按 id 存，界面线程直接读，不触发 React 重新渲染 */
type Positions = Record<number, [number, number, number, number]>;
type Pop = { key: number; x: number; y: number; score: number; level: number };

/** 合成大西瓜（水果版）：拖动选位置，松手放下，两个一样的碰到就合成更大的 */
export function FruitMerge({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const gameRef = useRef<MergeGame>(createMergeGame());
  const [fruitList, setFruitList] = useState<{ id: number; level: number }[]>([]);
  const [hand, setHand] = useState({ current: gameRef.current.current, next: gameRef.current.next, ready: true });
  const [score, setScore] = useState(0);
  const [danger, setDanger] = useState(false);
  const [over, setOver] = useState(false);
  const [pops, setPops] = useState<Pop[]>([]);
  const [banner, setBanner] = useState<string | null>(null);
  const [best, setBest] = usePersistentState<number>('game-fruit-merge-best-v1', 0);
  const [newRecord, setNewRecord] = useState(false);
  const [round, setRound] = useState(0);
  const positions = useSharedValue<Positions>({});
  const aimX = useSharedValue(WORLD.width / 2);
  const popKey = useRef(0);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bestRef = useRef(best);
  bestRef.current = best;

  // 布局：容器按世界比例缩放，尽量占满屏幕又不超出
  const reserved = insets.top + insets.bottom + 210;
  const boardWidth = Math.floor(Math.min(width - 24, 440, ((height - reserved) * WORLD.width) / WORLD.height));
  const scale = boardWidth / WORLD.width;
  const boardHeight = Math.round(WORLD.height * scale);

  // 游戏主循环
  useEffect(() => {
    const game = gameRef.current;
    let frame = 0;
    let last = performance.now();
    let version = -1;
    let wasReady = true;
    let wasDanger = false;

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const events = stepMergeGame(game, dt);

      const next: Positions = {};
      for (const f of game.fruits) next[f.id] = [f.x, f.y, f.r, f.angle];
      positions.set(next);

      if (game.version !== version) {
        version = game.version;
        setFruitList(game.fruits.map((f) => ({ id: f.id, level: f.level })));
      }
      if (events.length) onMerge(events, game.score);
      const ready = canDrop(game);
      if (ready !== wasReady) {
        wasReady = ready;
        setHand((h) => ({ ...h, ready }));
      }
      const inDanger = isInDanger(game);
      if (inDanger !== wasDanger) {
        wasDanger = inDanger;
        setDanger(inDanger);
      }
      if (game.over) {
        finish(game.score);
        return;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
    // round 变了说明重开了一局
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  useEffect(() => () => {
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
  }, []);

  function onMerge(events: MergeEvent[], total: number) {
    setScore(total);
    const added = events.map((event) => ({ key: popKey.current++, ...event }));
    setPops((items) => [...items.slice(-12), ...added]);
    const top = Math.max(...events.map((event) => event.level));
    if (top === WATERMELON) flash('🍉 合成了大西瓜！');
    else if (top > WATERMELON) flash('🍉🍉 两个西瓜消掉了！+100');
    else if (top >= 7) flash(`${FRUITS[top].emoji} 合成了${FRUITS[top].name}！`);
  }

  function flash(text: string) {
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    setBanner(text);
    bannerTimer.current = setTimeout(() => setBanner(null), 1600);
  }

  function finish(finalScore: number) {
    setOver(true);
    setDanger(false);
    const record = finalScore > bestRef.current;
    setNewRecord(record);
    if (record) setBest(finalScore);
  }

  function restart() {
    gameRef.current = createMergeGame();
    const game = gameRef.current;
    positions.set({});
    setFruitList([]);
    setHand({ current: game.current, next: game.next, ready: true });
    setScore(0);
    setDanger(false);
    setOver(false);
    setPops([]);
    setBanner(null);
    setNewRecord(false);
    setRound((value) => value + 1);
  }

  function aim(xPx: number) {
    aimX.set(clampAim(gameRef.current.current, xPx / scale));
  }

  function release() {
    const game = gameRef.current;
    if (!dropFruit(game, aimX.value)) return;
    aimX.set(clampAim(game.current, aimX.value));
    setHand({ current: game.current, next: game.next, ready: false });
  }

  const handlers = useRef({ aim, release });
  handlers.current = { aim, release };
  const [gesture] = useState(() =>
    Gesture.Pan()
      .minDistance(0)
      .runOnJS(true)
      .onBegin((event) => handlers.current.aim(event.x))
      .onUpdate((event) => handlers.current.aim(event.x))
      .onFinalize(() => handlers.current.release()),
  );

  return (
    <GestureHandlerRootView style={styles.page}>
      <AuroraBackdrop height={360} />
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭游戏"
          onPress={onClose}
          hitSlop={6}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Ionicons name="close" size={22} color={Colors.light.text} />
        </Pressable>
        <Text style={[styles.title, DisplayText]}>合成大西瓜</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="重新开始"
          onPress={restart}
          hitSlop={6}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Ionicons name="refresh" size={20} color={Colors.light.text} />
        </Pressable>
      </View>

      <View style={[styles.hud, { width: boardWidth }]}>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{score}</Text>
          <Text style={styles.statLabel}>分数</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{best}</Text>
          <Text style={styles.statLabel}>最好</Text>
        </View>
        <View style={styles.stat}>
          <View style={[styles.nextBall, { backgroundColor: FRUITS[hand.next].color }]}>
            <Text style={styles.nextEmoji}>{FRUITS[hand.next].emoji}</Text>
          </View>
          <Text style={styles.statLabel}>下一个</Text>
        </View>
      </View>

      <GestureDetector gesture={gesture} userSelect="none" touchAction="none" enableContextMenu={false}>
        <View
          accessibilityLabel="游戏区域：左右拖动选位置，松手放下水果"
          style={[styles.board, { width: boardWidth, height: boardHeight }]}>
          <View
            pointerEvents="none"
            style={[styles.dangerLine, { top: WORLD.dangerY * scale }, danger && styles.dangerLineActive]}
          />
          <AimGuide aimX={aimX} scale={scale} level={hand.current} ready={hand.ready && !over} boardHeight={boardHeight} />
          {fruitList.map((fruit) => (
            <FruitBall key={fruit.id} id={fruit.id} level={fruit.level} positions={positions} scale={scale} />
          ))}
          {pops.map((pop) => (
            <MergePop
              key={pop.key}
              pop={pop}
              scale={scale}
              onDone={() => setPops((items) => items.filter((item) => item.key !== pop.key))}
            />
          ))}
          {danger ? (
            <View pointerEvents="none" style={styles.dangerTag}>
              <Text style={styles.dangerText}>快满了！</Text>
            </View>
          ) : null}
          {banner ? (
            <View pointerEvents="none" style={styles.banner}>
              <Text style={styles.bannerText}>{banner}</Text>
            </View>
          ) : null}
        </View>
      </GestureDetector>

      <View style={[styles.chain, { width: boardWidth }]}>
        {FRUITS.map((fruit, index) => (
          <Text key={fruit.name} style={[styles.chainEmoji, index === WATERMELON && styles.chainGoal]}>
            {fruit.emoji}
          </Text>
        ))}
      </View>
      <Text style={styles.tip}>左右拖动选位置，松手放下。两个一样的碰到就会合成。</Text>

      {over ? (
        <View style={styles.overlay}>
          <FadeInUp style={styles.overCard}>
            <Text style={styles.overEmoji}>{newRecord ? '🏆' : '🍉'}</Text>
            <Text style={[styles.overTitle, DisplayText]}>{newRecord ? '新纪录！' : '装满了'}</Text>
            <Text style={styles.overScore}>{`${score} 分`}</Text>
            <Text style={styles.overText}>
              {`最大合成到 ${FRUITS[gameRef.current.biggest].emoji}${FRUITS[gameRef.current.biggest].name}`}
              {!newRecord && best > 0 ? ` · 最好 ${best} 分` : ''}
            </Text>
            <Pressable accessibilityRole="button" onPress={restart} style={({ pressed }) => [styles.overButtonWrap, pressed && styles.pressed]}>
              <GradientSurface style={styles.overButton}>
                <Text style={styles.overButtonText}>再来一局</Text>
              </GradientSurface>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.overSecondary, pressed && styles.pressed]}>
              <Text style={styles.overSecondaryText}>回到游戏列表</Text>
            </Pressable>
          </FadeInUp>
        </View>
      ) : null}
    </GestureHandlerRootView>
  );
}

function Ball({ level, size }: { level: number; size: number }) {
  const fruit = FRUITS[level];
  return (
    <View style={[styles.ball, { width: size, height: size, borderRadius: size / 2, backgroundColor: fruit.color }]}>
      <Text style={[styles.ballEmoji, { fontSize: size * 0.72, lineHeight: size }]}>{fruit.emoji}</Text>
    </View>
  );
}

function FruitBall({ id, level, positions, scale }: { id: number; level: number; positions: SharedValue<Positions>; scale: number }) {
  const size = FRUITS[level].radius * 2 * scale;
  const style = useAnimatedStyle(() => {
    const p = positions.value[id];
    if (!p) return { opacity: 0 };
    const [x, y, r, angle] = p;
    return {
      opacity: 1,
      transform: [
        { translateX: x * scale - size / 2 },
        { translateY: y * scale - size / 2 },
        { scale: r / FRUITS[level].radius },
        { rotate: `${angle}rad` },
      ],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.fruit, { width: size, height: size }, style]}>
      <Ball level={level} size={size} />
    </Animated.View>
  );
}

function AimGuide({ aimX, scale, level, ready, boardHeight }: { aimX: SharedValue<number>; scale: number; level: number; ready: boolean; boardHeight: number }) {
  const size = FRUITS[level].radius * 2 * scale;
  const ballStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: aimX.value * scale - size / 2 }, { translateY: WORLD.dropY * scale - size / 2 }],
  }));
  const lineStyle = useAnimatedStyle(() => ({ transform: [{ translateX: aimX.value * scale - 1 }] }));
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.guide, { height: boardHeight, opacity: ready ? 1 : 0.25 }, lineStyle]} />
      <Animated.View pointerEvents="none" style={[styles.fruit, { width: size, height: size, opacity: ready ? 1 : 0.35 }, ballStyle]}>
        <Ball level={level} size={size} />
      </Animated.View>
    </>
  );
}

/** 合成时的「+分」和一圈光 */
function MergePop({ pop, scale, onDone }: { pop: Pop; scale: number; onDone: () => void }) {
  const progress = useSharedValue(0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    progress.set(withSequence(withTiming(1, { duration: 650, reduceMotion: ReduceMotion.System })));
    const timer = setTimeout(() => doneRef.current(), 700);
    return () => clearTimeout(timer);
  }, [progress]);

  const ring = Math.max(30, (FRUITS[Math.min(pop.level, WATERMELON)].radius * 2 + 16) * scale);
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.55 * (1 - progress.value),
    transform: [{ scale: 0.7 + progress.value * 0.6 }],
  }));
  const textStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.value * progress.value,
    transform: [{ translateY: -progress.value * 34 }],
  }));

  return (
    <View pointerEvents="none" style={[styles.pop, { left: pop.x * scale, top: pop.y * scale }]}>
      <Animated.View style={[styles.popRing, { width: ring, height: ring, borderRadius: ring / 2, left: -ring / 2, top: -ring / 2 }, ringStyle]} />
      <Animated.Text style={[styles.popText, textStyle]}>{`+${pop.score}`}</Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', backgroundColor: Colors.light.background },
  header: { width: '100%', maxWidth: 480, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: 'rgba(255, 255, 255, 0.85)', boxShadow: Shadows.card },
  title: { color: Colors.light.text, fontSize: 22 },
  hud: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  stat: { flex: 1, minHeight: 58, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 18, backgroundColor: 'rgba(255, 255, 255, 0.85)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.95)' },
  statValue: { color: Colors.light.text, fontSize: 18, fontWeight: '700' },
  statLabel: { color: Colors.light.textSecondary, fontSize: 12 },
  nextBall: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 13 },
  nextEmoji: { fontSize: 17, lineHeight: 26 },

  board: { overflow: 'hidden', borderRadius: 24, backgroundColor: '#FFFBF2', borderWidth: 1.5, borderColor: '#EADFC8', boxShadow: 'inset 0 -10px 24px rgba(214, 192, 150, 0.25), ' + Shadows.card },
  dangerLine: { position: 'absolute', left: 0, right: 0, height: 0, borderTopWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(214, 96, 77, 0.28)' },
  dangerLineActive: { borderColor: 'rgba(214, 96, 77, 0.9)' },
  dangerTag: { position: 'absolute', top: 6, right: 10, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#F8D7D0' },
  dangerText: { color: '#B3412F', fontSize: 12, fontWeight: '700' },
  guide: { position: 'absolute', left: 0, top: 0, width: 2, backgroundColor: 'rgba(46, 107, 79, 0.12)' },
  fruit: { position: 'absolute', left: 0, top: 0 },
  ball: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.7)', boxShadow: '0 2px 6px rgba(80, 60, 30, 0.12)' },
  ballEmoji: { textAlign: 'center' },
  pop: { position: 'absolute', width: 0, height: 0, alignItems: 'center' },
  popRing: { position: 'absolute', borderWidth: 3, borderColor: '#F5C451', backgroundColor: 'rgba(255, 236, 170, 0.35)' },
  popText: { position: 'absolute', top: -12, width: 60, left: -30, textAlign: 'center', color: '#B9791A', fontSize: 15, fontWeight: '800' },
  banner: { position: 'absolute', top: '34%', alignSelf: 'center', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 18, backgroundColor: 'rgba(255, 255, 255, 0.95)', boxShadow: Shadows.raised },
  bannerText: { color: Colors.light.text, fontSize: 17, fontWeight: '700' },

  chain: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  chainEmoji: { fontSize: 18, opacity: 0.85 },
  chainGoal: { fontSize: 22, opacity: 1 },
  tip: { marginTop: 6, color: Colors.light.textSecondary, fontSize: 12 },

  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(22, 34, 28, 0.35)' },
  overCard: { width: '100%', maxWidth: 340, alignItems: 'center', gap: 6, padding: 24, borderRadius: 28, backgroundColor: Colors.light.surface, boxShadow: Shadows.raised },
  overEmoji: { fontSize: 52 },
  overTitle: { color: Colors.light.text, fontSize: 26 },
  overScore: { color: Colors.light.primary, fontSize: 34, fontWeight: '800' },
  overText: { color: Colors.light.textSecondary, fontSize: 14, marginBottom: 10, textAlign: 'center' },
  overButtonWrap: { width: '100%', borderRadius: 18, boxShadow: Shadows.glow },
  overButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
  overButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  overSecondary: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  overSecondaryText: { color: Colors.light.primary, fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
});
