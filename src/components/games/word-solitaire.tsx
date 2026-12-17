import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuroraBackdrop } from '@/components/aurora-backdrop';
import { GradientSurface } from '@/components/gradient-surface';
import { FadeInUp } from '@/components/motion';
import { Colors, DisplayText, Shadows } from '@/constants/theme';
import {
  applyMove,
  betterWordSolitaireResult,
  dealLevel,
  dealWordSolitaire,
  drawCard,
  findHint,
  isWordSolitaireWon,
  labelWidth,
  pickCards,
  WS_DEFAULT_CONFIG,
  WS_PACKS,
  type WSCard,
  type WSCategoryInfo,
  type WSHint,
  type WSPackChoice,
  type WSSlot,
  type WSSource,
  type WSState,
  type WSTarget,
} from '@/data/word-solitaire';
import { usePersistentState } from '@/hooks/use-persistent-state';

const GAP = 6;
const GOLD = '#E5B967';
const GOLD_SOFT = '#FFF6DF';
const GOLD_TEXT = '#8A5A12';

type Mode = 'levels' | WSPackChoice;
type LevelProgress = { level: number; unlocked: number; best: Record<string, number> };
type Rect = { x: number; y: number; width: number; height: number };

const START_PROGRESS: LevelProgress = { level: 1, unlocked: 1, best: {} };

const sourceKey = (source: WSSource) => (source.from === 'waste' ? 'waste' : `c${source.col}-${source.index}`);
const targetKey = (target: WSTarget) => (target.to === 'slot' ? `slot${target.slot}` : `col${target.col}`);
const dealFor = (mode: Mode, level: number) =>
  mode === 'levels' ? dealLevel(level) : dealWordSolitaire({ ...WS_DEFAULT_CONFIG, pack: mode });

/** 分类接龙：类别牌放进槽，再把同类的词一张张收进去，全部收齐就赢 */
export function WordSolitaire({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [started, setStarted] = useState(false);
  const [mode, setMode] = useState<Mode>('levels');
  const [progress, setProgress, progressHydrated] = usePersistentState<LevelProgress>('game-word-solitaire-levels-v1', START_PROGRESS);
  const [game, setGame] = useState<WSState>(() => dealFor('levels', 1));
  const [history, setHistory] = useState<WSState[]>([]);
  const [selected, setSelected] = useState<WSSource | null>(null);
  const [dragging, setDragging] = useState<WSSource | null>(null);
  const [hint, setHint] = useState<WSHint | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [shake, setShake] = useState<{ key: string; n: number } | null>(null);
  const [freeBest, setFreeBest] = usePersistentState<{ moves: number } | null>('game-word-solitaire-best-v1', null);
  const [newRecord, setNewRecord] = useState(false);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const topRowRef = useRef<View>(null);
  const tableauRef = useRef<View>(null);
  const rects = useRef<{ top?: Rect; tableau?: Rect }>({});
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);

  const level = progress.level;
  const won = isWordSolitaireWon(game);
  const totalCategories = Object.keys(game.info).length;
  const best = mode === 'levels' ? (progress.best[String(level)] != null ? { moves: progress.best[String(level)] } : null) : freeBest;

  // 换了牌局（移动成功、撤销、重开）后，拖动偏移归零
  useEffect(() => {
    dragX.set(0);
    dragY.set(0);
  }, [game, dragX, dragY]);

  useEffect(() => () => {
    if (messageTimer.current) clearTimeout(messageTimer.current);
    if (dragTimer.current) clearTimeout(dragTimer.current);
  }, []);

  function flash(text: string, ms = 1800) {
    if (messageTimer.current) clearTimeout(messageTimer.current);
    setMessage(text);
    messageTimer.current = setTimeout(() => setMessage(null), ms);
  }

  function commit(next: WSState, completed: string | null = null) {
    setHistory((items) => [...items.slice(-99), game]);
    setGame(next);
    setSelected(null);
    setDragging(null);
    setHint(null);
    if (completed) {
      const info = next.info[completed];
      flash(`🎉 ${info.emoji} ${info.name}收齐了！`);
    }
    if (!isWordSolitaireWon(next)) return;
    const record = betterWordSolitaireResult(best, next.moves);
    setNewRecord(record);
    if (mode === 'levels') {
      setProgress((value) => ({
        ...value,
        unlocked: Math.max(value.unlocked, value.level + 1),
        best: record ? { ...value.best, [String(value.level)]: next.moves } : value.best,
      }));
    } else if (record) {
      setFreeBest({ moves: next.moves });
    }
  }

  function tryMove(source: WSSource, target: WSTarget) {
    const result = applyMove(game, source, target);
    if (!result) {
      setShake((value) => ({ key: sourceKey(source), n: (value?.n ?? 0) + 1 }));
      setSelected(null);
      const cards = pickCards(game, source);
      const col = target.to === 'column' ? game.columns[target.col] : null;
      const full = cards && col && col.down.length + col.up.length + cards.length > game.maxColumnCards;
      flash(full ? `这一列满了，每列最多 ${game.maxColumnCards} 张` : '放不上去：只能叠在同类别的牌上，或者放进打开的类别槽');
      return false;
    }
    commit(result.state, result.completed);
    return true;
  }

  /**
   * 点一下只负责选中，不会自动放：
   * 没选中时选中这张；再点同一张取消；已选中时点别的列的牌，就是把选中的牌放到那一列（放不上就改选这张）。
   */
  function pressCard(source: WSSource) {
    if (won || dragging) return;
    if (selected && sourceKey(selected) === sourceKey(source)) {
      setSelected(null);
      return;
    }
    if (selected && source.from === 'column' && !(selected.from === 'column' && selected.col === source.col)) {
      const result = applyMove(game, selected, { to: 'column', col: source.col });
      if (result) {
        commit(result.state, result.completed);
        return;
      }
    }
    if (!pickCards(game, source)) return;
    setSelected(source);
    setHint(null);
  }

  // ---------- 拖动 ----------
  function measure(ref: React.RefObject<View | null>, key: 'top' | 'tableau') {
    ref.current?.measureInWindow((x, y, w, h) => {
      rects.current[key] = { x, y, width: w, height: h };
    });
  }

  function startDrag(source: WSSource) {
    if (won || !pickCards(game, source)) return;
    if (dragTimer.current) clearTimeout(dragTimer.current);
    measure(topRowRef, 'top');
    measure(tableauRef, 'tableau');
    setDragging(source);
    setSelected(source);
    setHint(null);
  }

  /** 手指松开的位置落在哪个槽 / 哪一列 */
  function hitTest(x: number, y: number): WSTarget | null {
    const { top, tableau } = rects.current;
    if (top && y >= top.y - 20 && y <= top.y + top.height + 10 && x >= top.x - 10 && x <= top.x + top.width + 10) {
      const index = Math.floor((x - top.x + GAP / 2) / (topW + GAP));
      return index >= 0 && index < game.slots.length ? { to: 'slot', slot: index } : null;
    }
    if (tableau && y >= tableau.y - 10 && x >= tableau.x - 10 && x <= tableau.x + tableau.width + 10) {
      const index = Math.floor((x - tableau.x + GAP / 2) / (cardW + GAP));
      return { to: 'column', col: Math.min(game.columns.length - 1, Math.max(0, index)) };
    }
    return null;
  }

  function springBack() {
    const spring = { damping: 16, stiffness: 220, reduceMotion: ReduceMotion.System };
    dragX.set(withSpring(0, spring));
    dragY.set(withSpring(0, spring));
    if (dragTimer.current) clearTimeout(dragTimer.current);
    dragTimer.current = setTimeout(() => setDragging(null), 280);
  }

  function endDrag(source: WSSource, x: number, y: number) {
    const target = hitTest(x, y);
    const sameColumn = target?.to === 'column' && source.from === 'column' && target.col === source.col;
    if (target && !sameColumn && tryMove(source, target)) return;
    setSelected(null);
    springBack();
  }

  function cancelDrag() {
    setSelected(null);
    springBack();
  }

  // ---------- 其他操作 ----------
  function pressColumn(col: number) {
    if (selected) tryMove(selected, { to: 'column', col });
  }

  function pressSlot(slot: number) {
    if (selected) tryMove(selected, { to: 'slot', slot });
  }

  function pressStock() {
    if (won || (game.stock.length === 0 && game.waste.length === 0)) return;
    commit(drawCard(game));
  }

  function undo() {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory((items) => items.slice(0, -1));
    setGame(previous);
    setSelected(null);
    setHint(null);
  }

  function showHint() {
    if (won) return;
    setSelected(null);
    const next = findHint(game);
    setHint(next);
    if (next?.kind === 'draw') flash('翻一下牌堆看看');
    else if (next?.kind === 'stuck') flash('好像走不通了，撤销几步或者重新开一局吧', 3200);
    else if (next?.kind === 'unknown') flash('这局有点绕，我也没算出来，先翻翻牌堆试试', 3200);
  }

  function startGame(nextMode: Mode, nextLevel: number) {
    setGame(dealFor(nextMode, nextLevel));
    setHistory([]);
    setSelected(null);
    setDragging(null);
    setHint(null);
    setNewRecord(false);
    setMessage(null);
  }

  /** 开始页：开始闯关（当前关卡）或者某个自由模式 */
  function launch(next: Mode) {
    setMode(next);
    startGame(next, level);
    setStarted(true);
  }

  function goToLevel(next: number) {
    if (next < 1 || next > progress.unlocked) return;
    setProgress((value) => ({ ...value, level: next }));
    startGame('levels', next);
  }

  // ---------- 布局 ----------
  const columnCount = game.columns.length;
  const boardWidth = Math.min(width - 24, 460);
  const cardW = Math.floor((boardWidth - GAP * (columnCount - 1)) / columnCount);
  const cardH = Math.round(cardW * 1.34);
  const topCells = game.slots.length + 2;
  const topW = Math.min(cardW, Math.floor((boardWidth - GAP * (topCells - 1)) / topCells));
  const downStep = Math.round(cardH * 0.13);
  const upStep = Math.round(cardH * 0.34);
  const columnHeight = Math.max(
    cardH,
    ...game.columns.map((col) => col.down.length * downStep + Math.max(0, col.up.length - 1) * upStep + cardH),
  );

  // 不标出能放的位置，自己判断；只有点了「提示」才用黄框标出来源和目标
  const hintSource = hint?.kind === 'move' ? sourceKey(hint.source) : hint?.kind === 'draw' ? 'stock' : null;
  const hintTarget = hint?.kind === 'move' ? targetKey(hint.target) : null;
  const shakeFor = (key: string) => (shake?.key === key ? shake.n : 0);
  const inRun = (active: WSSource | null, source: WSSource) => {
    if (!active) return false;
    if (active.from === 'waste' || source.from === 'waste') return active.from === source.from;
    return active.col === source.col && source.index >= active.index;
  };

  const wasteTop = game.waste[game.waste.length - 1];
  const dragFromTop = dragging?.from === 'waste';
  const dragCol = dragging?.from === 'column' ? dragging.col : -1;
  const levelInfo = mode === 'levels' ? `${totalCategories} 类 · ${game.slots.length} 个槽` : null;

  if (!started) {
    const levelBest = progress.best[String(level)];
    const inProgress = game.moves > 0 && !won;
    return (
      <View style={styles.page}>
        <AuroraBackdrop height={420} />
        <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭游戏"
            onPress={onClose}
            hitSlop={6}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
            <Ionicons name="close" size={22} color={Colors.light.text} />
          </Pressable>
          <View style={styles.iconButtonSpacer} />
        </View>
        <ScrollView contentContainerStyle={[styles.introContent, { paddingBottom: insets.bottom + 28 }]} showsVerticalScrollIndicator={false}>
          <FadeInUp style={styles.introHero}>
            <Text style={styles.introEmoji}>👑</Text>
            <Text style={[styles.introTitle, DisplayText]}>分类接龙</Text>
            <Text style={styles.introSubtitle}>把类别牌放进槽里，再把同类的牌一张张收进去</Text>
          </FadeInUp>

          <FadeInUp delay={80} style={styles.introCard}>
            <Text style={styles.introCardLabel}>当前关卡</Text>
            <Text style={[styles.introLevel, DisplayText]}>{progressHydrated ? `第 ${level} 关` : '…'}</Text>
            <Text style={styles.introCardSub}>
              {levelBest != null ? `本关最好 ${levelBest} 步` : '这一关还没通过'}
              {progress.unlocked > 1 ? ` · 已解锁到第 ${progress.unlocked} 关` : ''}
            </Text>
            {inProgress ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setStarted(true)}
                style={({ pressed }) => [styles.introButtonWrap, pressed && styles.pressed]}>
                <GradientSurface style={styles.introButton}>
                  <Text style={styles.introButtonText}>{mode === 'levels' ? `继续第 ${level} 关` : '继续这一局'}</Text>
                </GradientSurface>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={!progressHydrated}
              onPress={() => launch('levels')}
              style={({ pressed }) => [inProgress ? styles.introSecondary : styles.introButtonWrap, pressed && styles.pressed]}>
              {inProgress ? (
                <Text style={styles.introSecondaryText}>{`重新开始第 ${level} 关`}</Text>
              ) : (
                <GradientSurface style={styles.introButton}>
                  <Text style={styles.introButtonText}>开始闯关</Text>
                </GradientSurface>
              )}
            </Pressable>
          </FadeInUp>

          <FadeInUp delay={160} style={styles.introFree}>
            <Text style={styles.introFreeTitle}>自由模式（每局随机，不算关卡）</Text>
            <View style={styles.introChips}>
              {WS_PACKS.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={`自由模式：${item.name}`}
                  onPress={() => launch(item.id)}
                  style={({ pressed }) => [styles.packChip, pressed && styles.pressed]}>
                  <Text style={styles.packText}>{item.name}</Text>
                </Pressable>
              ))}
            </View>
          </FadeInUp>
        </ScrollView>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={styles.page}>
      <AuroraBackdrop height={420} />
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回开始页"
          onPress={() => setStarted(false)}
          hitSlop={6}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Ionicons name="chevron-back" size={22} color={Colors.light.text} />
        </Pressable>
        <Text style={[styles.title, DisplayText]}>分类接龙</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="重新开始"
          onPress={() => startGame(mode, level)}
          hitSlop={6}
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
          <Ionicons name="refresh" size={20} color={Colors.light.text} />
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
        scrollEnabled={!dragging}
        showsVerticalScrollIndicator={false}>
        {mode === 'levels' ? (
          <View style={[styles.levelBar, { width: boardWidth }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="上一关"
              disabled={level <= 1}
              onPress={() => goToLevel(level - 1)}
              hitSlop={6}
              style={({ pressed }) => [styles.levelArrow, level <= 1 && styles.disabled, pressed && styles.pressed]}>
              <Ionicons name="chevron-back" size={18} color={Colors.light.primary} />
            </Pressable>
            <View style={styles.levelCenter}>
              <Text style={[styles.levelTitle, DisplayText]}>{`第 ${level} 关`}</Text>
              <Text style={styles.levelSub}>{levelInfo}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="下一关"
              disabled={level >= progress.unlocked}
              onPress={() => goToLevel(level + 1)}
              hitSlop={6}
              style={({ pressed }) => [styles.levelArrow, level >= progress.unlocked && styles.disabled, pressed && styles.pressed]}>
              <Ionicons name={level >= progress.unlocked ? 'lock-closed' : 'chevron-forward'} size={16} color={Colors.light.primary} />
            </Pressable>
          </View>
        ) : (
          <Text style={[styles.freeLabel, { width: boardWidth }]}>
            {`自由模式 · ${WS_PACKS.find((item) => item.id === mode)?.name ?? ''} · 每局随机`}
          </Text>
        )}

        <View style={[styles.stats, { width: boardWidth }]}>
          <Stat label="步数" value={String(game.moves)} />
          <Stat label="已收齐" value={`${game.cleared}/${totalCategories}`} />
          <Stat label={mode === 'levels' ? '本关最好' : '最好'} value={best ? `${best.moves}步` : '—'} />
        </View>

        {/* 上排：类别槽 + 弃牌堆 + 牌堆 */}
        <View ref={topRowRef} collapsable={false} style={[styles.topRow, { gap: GAP, zIndex: dragFromTop ? 20 : 1 }]}>
          {game.slots.map((slot, index) => (
            <SlotCell
              key={`slot-${index}`}
              slot={slot}
              info={slot ? game.info[slot.cat] : null}
              width={topW}
              height={cardH}
              hinted={hintTarget === `slot${index}`}
              onPress={() => pressSlot(index)}
            />
          ))}
          <View style={{ width: topW, height: cardH, zIndex: dragFromTop ? 20 : 0 }}>
            {wasteTop ? (
              <PlayingCard
                key={wasteTop.id}
                card={wasteTop}
                info={game.info[wasteTop.cat]}
                width={topW}
                height={cardH}
                top={0}
                selected={inRun(selected, { from: 'waste' })}
                dragging={dragFromTop}
                hinted={hintSource === 'waste'}
                shakeToken={shakeFor('waste')}
                dragX={dragX}
                dragY={dragY}
                onPress={() => pressCard({ from: 'waste' })}
                onDragStart={() => startDrag({ from: 'waste' })}
                onDragEnd={(x, y) => endDrag({ from: 'waste' }, x, y)}
                onDragCancel={cancelDrag}
              />
            ) : (
              <View style={[styles.placeholder, { width: topW, height: cardH }]} />
            )}
          </View>
          <StockCell
            count={game.stock.length}
            canRecycle={game.stock.length === 0 && game.waste.length > 0}
            width={topW}
            height={cardH}
            hinted={hintSource === 'stock'}
            onPress={pressStock}
          />
        </View>

        {/* 牌列 */}
        <View
          ref={tableauRef}
          collapsable={false}
          style={[styles.tableau, { width: boardWidth, gap: GAP, height: columnHeight, zIndex: dragCol >= 0 ? 20 : 1 }]}>
          {game.columns.map((col, c) => {
            const empty = col.down.length === 0 && col.up.length === 0;
            const hinted = hintTarget === `col${c}`;
            return (
              <View key={`col-${c}`} style={{ width: cardW, height: columnHeight, zIndex: dragCol === c ? 20 : 0 }}>
                {empty ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`第${c + 1}列，空列`}
                    onPress={() => pressColumn(c)}
                    style={[styles.placeholder, { width: cardW, height: cardH }, hinted && styles.hint]}>
                    <Text style={styles.placeholderText}>空列</Text>
                  </Pressable>
                ) : null}
                {col.down.map((card, i) => (
                  <View
                    key={card.id}
                    pointerEvents="none"
                    style={[styles.cardBack, { width: cardW, height: cardH, top: i * downStep }]}>
                    <Text style={styles.cardBackMark}>🌿</Text>
                  </View>
                ))}
                {col.up.map((card, j) => {
                  const source: WSSource = { from: 'column', col: c, index: j };
                  const isTop = j === col.up.length - 1;
                  return (
                    <PlayingCard
                      key={card.id}
                      card={card}
                      info={game.info[card.cat]}
                      width={cardW}
                      height={cardH}
                      top={col.down.length * downStep + j * upStep}
                      selected={inRun(selected, source)}
                      dragging={inRun(dragging, source)}
                      hinted={hintSource === sourceKey(source) || (isTop && hinted)}
                      shakeToken={shakeFor(sourceKey(source))}
                      dragX={dragX}
                      dragY={dragY}
                      onPress={() => pressCard(source)}
                      onDragStart={() => startDrag(source)}
                      onDragEnd={(x, y) => endDrag(source, x, y)}
                      onDragCancel={cancelDrag}
                    />
                  );
                })}
              </View>
            );
          })}
        </View>

        <Text style={[styles.message, message ? styles.messageActive : null]}>
          {message ?? (selected ? '已选中：点想放的位置，再点这张牌取消选中' : '按住拖到想放的位置；也可以先点一下选中，再点目标位置。')}
        </Text>

        <View style={styles.toolbar}>
          <ToolButton icon="arrow-undo" label="撤销" disabled={history.length === 0 || won} onPress={undo} />
          <ToolButton icon="bulb-outline" label="提示" disabled={won} onPress={showHint} />
        </View>

        <View style={[styles.rules, { width: boardWidth }]}>
          <Text style={styles.rulesTitle}>怎么玩</Text>
          <Text style={styles.rulesText}>1. 先把 👑 类别牌拖进上面的空槽，槽里会显示要收几张。</Text>
          <Text style={styles.rulesText}>2. 把属于这个类别的牌放进去（算式类就是结果等于它的算式），收满就清空。</Text>
          <Text style={styles.rulesText}>{`3. 牌列里只能把牌叠在同类别的牌上，空列放什么都行；每列最多 ${game.maxColumnCards} 张。`}</Text>
          <Text style={styles.rulesText}>4. 卡住了就点牌堆翻牌；翻完再点一下会洗回去。</Text>
          <Text style={styles.rulesText}>5. 闯关模式每关的牌是固定的，越往后类别越多、槽越少。</Text>
        </View>
      </ScrollView>

      {won ? (
        <View style={styles.winOverlay}>
          <FadeInUp style={styles.winCard}>
            <Text style={styles.winEmoji}>{newRecord ? '🏆' : '🎉'}</Text>
            <Text style={[styles.winTitle, DisplayText]}>
              {mode === 'levels' ? `第 ${level} 关通过！` : newRecord ? '新纪录！' : '全部收齐了'}
            </Text>
            <Text style={styles.winText}>
              {`${totalCategories} 个类别，用了 ${game.moves} 步${mode === 'levels' && newRecord ? '，本关新纪录' : ''}`}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => (mode === 'levels' ? goToLevel(level + 1) : startGame(mode, level))}
              style={({ pressed }) => [styles.winButtonWrap, pressed && styles.pressed]}>
              <GradientSurface style={styles.winButton}>
                <Text style={styles.winButtonText}>{mode === 'levels' ? '下一关' : '再来一局'}</Text>
              </GradientSurface>
            </Pressable>
            {mode === 'levels' ? (
              <Pressable accessibilityRole="button" onPress={() => startGame(mode, level)} style={({ pressed }) => [styles.winSecondary, pressed && styles.pressed]}>
                <Text style={styles.winSecondaryText}>这关再玩一次</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.winSecondary, pressed && styles.pressed]}>
              <Text style={styles.winSecondaryText}>回到游戏列表</Text>
            </Pressable>
          </FadeInUp>
        </View>
      ) : null}
    </GestureHandlerRootView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function ToolButton({ icon, label, disabled, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.toolButton, disabled && styles.disabled, pressed && styles.pressed]}>
      <Ionicons name={icon} size={18} color={Colors.light.primary} />
      <Text style={styles.toolLabel}>{label}</Text>
    </Pressable>
  );
}

type PlayingCardProps = {
  card: WSCard;
  info: WSCategoryInfo;
  width: number;
  height: number;
  top: number;
  selected?: boolean;
  /** 这张牌正跟着手指走（拖动的那叠里） */
  dragging?: boolean;
  hinted?: boolean;
  shakeToken: number;
  dragX: SharedValue<number>;
  dragY: SharedValue<number>;
  onPress: () => void;
  onDragStart: () => void;
  onDragEnd: (absoluteX: number, absoluteY: number) => void;
  onDragCancel: () => void;
};

function PlayingCard({ card, info, width, height, top, selected, dragging, hinted, shakeToken, dragX, dragY, ...handlers }: PlayingCardProps) {
  const x = useSharedValue(0);
  const lift = useSharedValue(0);
  // 手势只建一次，回调通过 ref 拿最新的，避免拖到一半手势被重建
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const gesture = useMemo(() => {
    const pan = Gesture.Pan()
      .minDistance(5)
      .runOnJS(true)
      .onStart(() => handlersRef.current.onDragStart())
      .onUpdate((event) => {
        dragX.set(event.translationX);
        dragY.set(event.translationY);
      })
      .onEnd((event, success) => {
        if (success) handlersRef.current.onDragEnd(event.absoluteX, event.absoluteY);
        else handlersRef.current.onDragCancel();
      });
    const tap = Gesture.Tap()
      .maxDuration(350)
      .runOnJS(true)
      .onEnd((_event, success) => {
        if (success) handlersRef.current.onPress();
      });
    // 拖动一开始，点击就作废
    return Gesture.Race(pan, tap);
  }, [dragX, dragY]);

  useEffect(() => {
    if (!shakeToken) return;
    const step = (to: number) => withTiming(to, { duration: 50, reduceMotion: ReduceMotion.System });
    x.set(withSequence(step(-7), step(7), step(-4), step(4), step(0)));
  }, [shakeToken, x]);

  useEffect(() => {
    lift.set(withSpring(selected && !dragging ? -5 : 0, { damping: 14, stiffness: 260, reduceMotion: ReduceMotion.System }));
  }, [selected, dragging, lift]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value + (dragging ? dragX.value : 0) },
      { translateY: lift.value + (dragging ? dragY.value : 0) },
      { scale: dragging ? 1.05 : 1 },
    ],
  }));

  const isCategory = card.kind === 'category';
  const units = labelWidth(card.label);
  const labelSize = units > 3.5 ? 11 : width < 56 ? 11.5 : width < 62 ? 12 : 13;

  return (
    <GestureDetector gesture={gesture} userSelect="none" touchAction="none" enableContextMenu={false}>
      <Animated.View
        accessible
        accessibilityRole="button"
        accessibilityLabel={isCategory ? `类别：${info.name}，要收 ${info.total} 张` : card.label}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={() => handlers.onPress()}
        style={[styles.cardWrap, { width, height, top, zIndex: dragging ? 30 : undefined }, animatedStyle]}>
        <View
          style={[
            styles.card,
            isCategory ? styles.categoryCard : styles.wordCard,
            selected && styles.selected,
            dragging && styles.draggingCard,
            hinted && styles.hint,
          ]}>
          {isCategory ? (
            <>
              <Text style={styles.categoryLabel} numberOfLines={1}>{`👑${info.name}`}</Text>
              <Text style={[styles.categoryEmoji, { fontSize: Math.round(width * 0.38) }]}>{info.emoji}</Text>
              <Text style={styles.categoryCount}>{`收 ${info.total} 张`}</Text>
            </>
          ) : (
            <Text style={[styles.wordLabel, { fontSize: labelSize }]} numberOfLines={1}>
              {card.label}
            </Text>
          )}
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

function SlotCell({
  slot,
  info,
  width,
  height,
  hinted,
  onPress,
}: {
  slot: WSSlot;
  info: WSCategoryInfo | null;
  width: number;
  height: number;
  hinted: boolean;
  onPress: () => void;
}) {
  const pop = useSharedValue(1);
  const done = slot?.done ?? -1;

  useEffect(() => {
    if (done <= 0) return;
    pop.set(1.1);
    pop.set(withSpring(1, { damping: 9, stiffness: 240, reduceMotion: ReduceMotion.System }));
  }, [done, pop]);

  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));

  if (!slot || !info) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="空的类别槽"
        onPress={onPress}
        style={[styles.slotEmpty, { width, height }, hinted && styles.hint]}>
        <Text style={styles.slotEmptyCrown}>👑</Text>
        <Text style={styles.placeholderText}>类别槽</Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${info.name}，已收 ${slot.done} / ${info.total}`}
      onPress={onPress}
      style={[styles.slotOpen, { width, height }, hinted && styles.hint]}>
      <Text style={styles.categoryLabel} numberOfLines={1}>{`${info.emoji}${info.name}`}</Text>
      <Animated.Text style={[styles.slotCount, popStyle]}>{`${slot.done}/${info.total}`}</Animated.Text>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.round((slot.done / info.total) * 100)}%` }]} />
      </View>
    </Pressable>
  );
}

function StockCell({
  count,
  canRecycle,
  width,
  height,
  hinted,
  onPress,
}: {
  count: number;
  canRecycle: boolean;
  width: number;
  height: number;
  hinted: boolean;
  onPress: () => void;
}) {
  if (count === 0) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={canRecycle ? '把弃牌堆洗回牌堆' : '牌堆已空'}
        disabled={!canRecycle}
        onPress={onPress}
        style={({ pressed }) => [styles.placeholder, { width, height }, hinted && styles.hint, pressed && styles.pressed]}>
        {canRecycle ? (
          <>
            <Ionicons name="refresh" size={20} color={Colors.light.primary} />
            <Text style={styles.recycleText}>洗回去</Text>
          </>
        ) : null}
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`翻一张牌，牌堆还剩 ${count} 张`}
      onPress={onPress}
      style={({ pressed }) => [styles.stock, { width, height }, hinted && styles.hint, pressed && styles.pressed]}>
      <Text style={styles.cardBackMark}>🌿</Text>
      <View style={styles.stockBadge}>
        <Text style={styles.stockBadgeText}>{count}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.light.background },
  header: { width: '100%', maxWidth: 480, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: 'rgba(255, 255, 255, 0.85)', boxShadow: Shadows.card },
  title: { color: Colors.light.text, fontSize: 22 },
  scroll: { flex: 1 },
  content: { alignItems: 'center' },
  freeLabel: { marginTop: 4, marginBottom: 12, color: Colors.light.textSecondary, fontSize: 13, textAlign: 'center' },
  iconButtonSpacer: { width: 44, height: 44 },
  introContent: { alignItems: 'center', paddingHorizontal: 20, gap: 18 },
  introHero: { alignItems: 'center', gap: 6, marginTop: 8 },
  introEmoji: { fontSize: 64 },
  introTitle: { color: Colors.light.text, fontSize: 30 },
  introSubtitle: { color: Colors.light.textSecondary, fontSize: 14, textAlign: 'center' },
  introCard: { width: '100%', maxWidth: 400, alignItems: 'center', gap: 6, padding: 22, borderRadius: 28, backgroundColor: Colors.light.surface, boxShadow: Shadows.raised },
  introCardLabel: { color: Colors.light.textSecondary, fontSize: 13 },
  introLevel: { color: Colors.light.text, fontSize: 40 },
  introCardSub: { color: Colors.light.textSecondary, fontSize: 13, marginBottom: 10 },
  introButtonWrap: { width: '100%', borderRadius: 18, boxShadow: Shadows.glow },
  introButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
  introButtonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  introSecondary: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  introSecondaryText: { color: Colors.light.primary, fontSize: 14, fontWeight: '600' },
  introFree: { width: '100%', maxWidth: 400, gap: 10 },
  introFreeTitle: { color: Colors.light.textSecondary, fontSize: 13, textAlign: 'center' },
  introChips: { flexDirection: 'row', gap: 8 },
  levelBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  levelArrow: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: 'rgba(255, 255, 255, 0.85)', borderWidth: 1, borderColor: Colors.light.border },
  levelCenter: { alignItems: 'center', gap: 1 },
  levelTitle: { color: Colors.light.text, fontSize: 18 },
  levelSub: { color: Colors.light.textSecondary, fontSize: 12 },
  packChip: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: 'rgba(255, 255, 255, 0.7)', borderWidth: 1, borderColor: Colors.light.border },
  packText: { color: Colors.light.textSecondary, fontSize: 13, fontWeight: '600' },
  stats: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 9, borderRadius: 18, backgroundColor: 'rgba(255, 255, 255, 0.85)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.95)' },
  statValue: { color: Colors.light.text, fontSize: 18, fontWeight: '600' },
  statLabel: { color: Colors.light.textSecondary, fontSize: 12 },
  topRow: { flexDirection: 'row', marginBottom: 16 },
  tableau: { flexDirection: 'row' },

  placeholder: { alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#CFCBBE', backgroundColor: 'rgba(255, 255, 255, 0.35)' },
  placeholderText: { color: '#9A9C92', fontSize: 11 },
  recycleText: { color: Colors.light.primary, fontSize: 11, fontWeight: '600' },

  cardWrap: { position: 'absolute', left: 0 },
  card: { flex: 1, alignItems: 'center', borderRadius: 12, borderWidth: 1, paddingTop: 6, paddingHorizontal: 3, boxShadow: '0 1px 2px rgba(30, 36, 32, 0.06), 0 4px 10px rgba(30, 36, 32, 0.08)' },
  wordCard: { backgroundColor: Colors.light.surface, borderColor: Colors.light.border },
  wordLabel: { color: Colors.light.text, fontWeight: '600', letterSpacing: -0.2 },
  categoryCard: { backgroundColor: GOLD_SOFT, borderColor: GOLD, borderWidth: 1.5 },
  categoryLabel: { color: GOLD_TEXT, fontSize: 11, fontWeight: '700', letterSpacing: -0.3 },
  categoryEmoji: { marginTop: 'auto' },
  categoryCount: { marginTop: 'auto', marginBottom: 6, color: GOLD_TEXT, fontSize: 10 },
  cardBack: { position: 'absolute', left: 0, alignItems: 'center', paddingTop: 4, borderRadius: 12, backgroundColor: Colors.light.primary, borderWidth: 1, borderColor: '#25583F', boxShadow: '0 2px 6px rgba(46, 107, 79, 0.22)' },
  cardBackMark: { fontSize: 14, opacity: 0.85 },

  draggingCard: { borderColor: Colors.light.primary, borderWidth: 2, boxShadow: '0 14px 28px rgba(30, 36, 32, 0.22)' },
  selected: { borderColor: Colors.light.primary, borderWidth: 2, boxShadow: '0 8px 18px rgba(46, 107, 79, 0.28)' },
  hint: { borderColor: Colors.light.warning, borderWidth: 2, borderStyle: 'solid', boxShadow: '0 0 0 3px rgba(229, 185, 103, 0.45)' },

  slotEmpty: { alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: GOLD, backgroundColor: 'rgba(255, 246, 223, 0.55)' },
  slotEmptyCrown: { fontSize: 18, opacity: 0.45 },
  slotOpen: { alignItems: 'center', paddingTop: 6, paddingHorizontal: 5, borderRadius: 12, borderWidth: 1.5, borderColor: GOLD, backgroundColor: GOLD_SOFT, boxShadow: Shadows.card },
  slotCount: { marginTop: 'auto', color: GOLD_TEXT, fontSize: 18, fontWeight: '700' },
  progressTrack: { width: '100%', height: 5, marginTop: 'auto', marginBottom: 8, borderRadius: 3, backgroundColor: 'rgba(229, 185, 103, 0.3)', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3, backgroundColor: GOLD },

  stock: { alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: Colors.light.primary, borderWidth: 1, borderColor: '#25583F', boxShadow: '0 4px 10px rgba(46, 107, 79, 0.25)' },
  stockBadge: { position: 'absolute', right: 5, bottom: 5, minWidth: 20, height: 20, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, borderRadius: 10, backgroundColor: 'rgba(255, 255, 255, 0.92)' },
  stockBadgeText: { color: Colors.light.primary, fontSize: 11, fontWeight: '700' },

  message: { minHeight: 38, marginTop: 14, paddingHorizontal: 24, color: Colors.light.textSecondary, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  messageActive: { color: Colors.light.text, fontWeight: '600' },
  toolbar: { flexDirection: 'row', gap: 12, marginTop: 4 },
  toolButton: { minWidth: 104, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 16, borderRadius: 22, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border, boxShadow: Shadows.card },
  toolLabel: { color: Colors.light.primary, fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.45 },

  rules: { gap: 4, marginTop: 20, padding: 16, borderRadius: 20, backgroundColor: 'rgba(255, 255, 255, 0.7)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.95)' },
  rulesTitle: { color: Colors.light.text, fontSize: 14, fontWeight: '600', marginBottom: 2 },
  rulesText: { color: Colors.light.textSecondary, fontSize: 12, lineHeight: 18 },

  winOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(22, 34, 28, 0.35)' },
  winCard: { width: '100%', maxWidth: 340, alignItems: 'center', gap: 8, padding: 24, borderRadius: 28, backgroundColor: Colors.light.surface, boxShadow: Shadows.raised },
  winEmoji: { fontSize: 52 },
  winTitle: { color: Colors.light.text, fontSize: 26 },
  winText: { color: Colors.light.textSecondary, fontSize: 15, marginBottom: 8 },
  winButtonWrap: { width: '100%', borderRadius: 18, boxShadow: Shadows.glow },
  winButton: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
  winButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  winSecondary: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  winSecondaryText: { color: Colors.light.primary, fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
});
