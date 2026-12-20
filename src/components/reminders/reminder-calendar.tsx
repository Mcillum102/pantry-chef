import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { Colors, Shadows } from '@/constants/theme';
import {
  fromDateKey,
  isDone,
  isEvent,
  isTask,
  monthGrid,
  remindersOn,
  weekOf,
  WEEKDAY_LABELS,
  type Reminder,
  type ReminderCompletion,
} from '@/data/reminders';

export type DayState = { tasks: 'none' | 'pending' | 'done'; event: boolean };

/** 每天的小点状态（带缓存）：橙色有待办没做完，绿色待办全部完成，蓝色有日程 */
export function useDayState(reminders: readonly Reminder[], completions: readonly ReminderCompletion[]) {
  return useMemo(() => {
    const cache = new Map<string, DayState>();
    return (date: string): DayState => {
      const hit = cache.get(date);
      if (hit) return hit;
      const list = remindersOn(reminders, date);
      const tasks = list.filter(isTask);
      const state: DayState = {
        tasks: tasks.length === 0 ? 'none' : tasks.every((r) => isDone(completions, r.id, date)) ? 'done' : 'pending',
        event: list.some(isEvent),
      };
      cache.set(date, state);
      return state;
    };
  }, [completions, reminders]);
}

/** 日历里的一天：数字 + 下面的小点。large 用在全屏日历 */
export function CalendarDay({
  date,
  selected,
  today,
  outside,
  state,
  large = false,
  onPress,
}: {
  date: string;
  selected: boolean;
  today: boolean;
  outside: boolean;
  state: DayState;
  large?: boolean;
  onPress: () => void;
}) {
  const d = fromDateKey(date);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${d.getMonth() + 1}月${d.getDate()}日${state.event ? '，有日程' : ''}${state.tasks === 'pending' ? '，有待办' : state.tasks === 'done' ? '，待办已全部完成' : ''}`}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.cell, large && styles.cellLarge]}>
      <View style={[styles.day, large && styles.dayLarge, today && !selected && styles.dayToday, selected && styles.daySelected]}>
        <Text style={[styles.dayText, large && styles.dayTextLarge, outside && styles.dayOutside, selected && styles.dayTextSelected, today && !selected && styles.dayTextToday]}>{d.getDate()}</Text>
      </View>
      <View style={styles.dots}>
        {state.event ? <View style={[styles.dot, styles.dotEvent]} /> : null}
        {state.tasks !== 'none' || !state.event ? (
          <View style={[styles.dot, state.tasks === 'pending' && styles.dotPending, state.tasks === 'done' && styles.dotDone]} />
        ) : null}
      </View>
    </Pressable>
  );
}

export function WeekdayHeader() {
  return (
    <View style={styles.weekdays}>
      {WEEKDAY_LABELS.map((label) => <Text key={label} style={[styles.weekday, (label === '六' || label === '日') && styles.weekend]}>{label}</Text>)}
    </View>
  );
}

/**
 * 首页日历：默认一周；点右上角先展开成整月，再点一次（或点月份标题）打开全屏日历，可以跳到任意年月。
 */
export function ReminderCalendar({
  selected,
  today,
  reminders,
  completions,
  onSelect,
  onOpenFull,
}: {
  selected: string;
  today: string;
  reminders: readonly Reminder[];
  completions: readonly ReminderCompletion[];
  onSelect: (date: string) => void;
  /** 打开全屏日历，停在 year/monthIndex 这个月 */
  onOpenFull: (year: number, monthIndex: number) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const selectedDate = fromDateKey(selected);
  const [month, setMonth] = useState({ year: selectedDate.getFullYear(), index: selectedDate.getMonth() });
  const dayState = useDayState(reminders, completions);

  const days = expanded ? monthGrid(month.year, month.index) : weekOf(selected);
  const headerDate = expanded ? new Date(month.year, month.index, 1) : selectedDate;

  function shiftMonth(delta: number) {
    setMonth((current) => {
      const next = new Date(current.year, current.index + delta, 1);
      return { year: next.getFullYear(), index: next.getMonth() };
    });
  }

  return (
    <Animated.View layout={LinearTransition.duration(220)} style={styles.card}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="打开全屏日历"
          hitSlop={6}
          onPress={() => onOpenFull(headerDate.getFullYear(), headerDate.getMonth())}
          style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}>
          <Text style={styles.monthLabel}>{`${headerDate.getFullYear()}年${headerDate.getMonth() + 1}月`}</Text>
          <Ionicons name="chevron-down" size={16} color={Colors.light.textSecondary} />
        </Pressable>
        <View style={styles.headerActions}>
          {selected !== today ? (
            <Pressable accessibilityRole="button" accessibilityLabel="回到今天" onPress={() => {
              onSelect(today);
              const t = fromDateKey(today);
              setMonth({ year: t.getFullYear(), index: t.getMonth() });
            }} style={styles.todayButton}>
              <Text style={styles.todayButtonText}>今天</Text>
            </Pressable>
          ) : null}
          {expanded ? (
            <>
              <Pressable accessibilityRole="button" accessibilityLabel="上个月" hitSlop={6} onPress={() => shiftMonth(-1)} style={styles.navButton}>
                <Ionicons name="chevron-back" size={18} color={Colors.light.text} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="下个月" hitSlop={6} onPress={() => shiftMonth(1)} style={styles.navButton}>
                <Ionicons name="chevron-forward" size={18} color={Colors.light.text} />
              </Pressable>
            </>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? '全屏日历' : '展开月历'}
            hitSlop={6}
            onPress={() => {
              if (expanded) {
                onOpenFull(month.year, month.index);
                return;
              }
              setMonth({ year: selectedDate.getFullYear(), index: selectedDate.getMonth() });
              setExpanded(true);
            }}
            style={[styles.navButton, styles.navButtonPrimary]}>
            <Ionicons name={expanded ? 'expand' : 'calendar-outline'} size={18} color={Colors.light.primary} />
          </Pressable>
        </View>
      </View>

      <WeekdayHeader />

      <Animated.View key={expanded ? `m-${month.year}-${month.index}` : 'week'} entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)} style={styles.grid}>
        {days.map((date) => (
          <CalendarDay
            key={date}
            date={date}
            selected={date === selected}
            today={date === today}
            outside={expanded && fromDateKey(date).getMonth() !== month.index}
            state={dayState(date)}
            onPress={() => onSelect(date)}
          />
        ))}
      </Animated.View>

      {expanded ? (
        <Pressable accessibilityRole="button" accessibilityLabel="收起月历" onPress={() => setExpanded(false)} style={({ pressed }) => [styles.collapse, pressed && styles.pressed]}>
          <Ionicons name="chevron-up" size={18} color={Colors.light.textSecondary} />
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 14, borderRadius: 26, backgroundColor: 'rgba(255, 255, 255, 0.9)', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.95)', boxShadow: Shadows.card, overflow: 'hidden' },
  header: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  monthButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  monthLabel: { color: Colors.light.text, fontSize: 17, fontWeight: '600' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  navButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: Colors.light.backgroundElement },
  navButtonPrimary: { backgroundColor: Colors.light.primarySoft },
  todayButton: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 19, backgroundColor: Colors.light.primarySoft },
  todayButtonText: { color: Colors.light.primary, fontSize: 13, fontWeight: '600' },
  weekdays: { flexDirection: 'row' },
  weekday: { flex: 1, color: Colors.light.textSecondary, fontSize: 12, fontWeight: '500', textAlign: 'center' },
  weekend: { color: '#A38B6D' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 2 },
  cell: { width: `${100 / 7}%`, minHeight: 54, alignItems: 'center', justifyContent: 'center', gap: 4 },
  cellLarge: { minHeight: 62 },
  day: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  dayLarge: { width: 44, height: 44, borderRadius: 22 },
  dayToday: { backgroundColor: Colors.light.primarySoft },
  daySelected: { backgroundColor: Colors.light.primary, boxShadow: '0 6px 14px rgba(46, 107, 79, 0.28)' },
  dayText: { color: Colors.light.text, fontSize: 16, fontWeight: '500' },
  dayTextLarge: { fontSize: 17 },
  dayTextSelected: { color: '#FFFFFF', fontWeight: '700' },
  dayTextToday: { color: Colors.light.primary, fontWeight: '700' },
  dayOutside: { color: '#B8BCB4' },
  dots: { height: 6, flexDirection: 'row', gap: 3 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'transparent' },
  dotEvent: { backgroundColor: '#4C7FD1' },
  dotPending: { backgroundColor: '#E09A3A' },
  dotDone: { backgroundColor: '#5E9A6F' },
  collapse: { height: 28, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
});

export const calendarDotStyles = { dot: styles.dot, dotEvent: styles.dotEvent, dotPending: styles.dotPending, dotDone: styles.dotDone };
