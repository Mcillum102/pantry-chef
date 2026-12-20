import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CalendarDay, calendarDotStyles as dotStyles, useDayState, WeekdayHeader } from '@/components/reminders/reminder-calendar';
import { Colors, DisplayText, Shadows } from '@/constants/theme';
import { dayLabel, fromDateKey, fullDateLabel, monthGrid, type Reminder, type ReminderCompletion } from '@/data/reminders';

const MONTHS = Array.from({ length: 12 }, (_, i) => i);

/**
 * 全屏日历：大格子月历 + 跳到任意年份 / 月份，下面直接显示选中那天的安排。
 */
export function CalendarScreen({
  visible,
  initialYear,
  initialMonthIndex,
  selected,
  today,
  reminders,
  completions,
  onSelect,
  onClose,
  onAdd,
  renderAgenda,
}: {
  visible: boolean;
  initialYear: number;
  initialMonthIndex: number;
  selected: string;
  today: string;
  reminders: readonly Reminder[];
  completions: readonly ReminderCompletion[];
  onSelect: (date: string) => void;
  onClose: () => void;
  onAdd: (date: string) => void;
  /** 某天的日程和待办列表（和首页同一套行组件）；那天什么都没有时返回 null */
  renderAgenda: (date: string) => ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const [month, setMonth] = useState({ year: initialYear, index: initialMonthIndex });
  const [picking, setPicking] = useState(false);
  const [pickerYear, setPickerYear] = useState(initialYear);
  const dayState = useDayState(reminders, completions);
  const todayDate = fromDateKey(today);

  useEffect(() => {
    if (!visible) return;
    setMonth({ year: initialYear, index: initialMonthIndex });
    setPickerYear(initialYear);
    setPicking(false);
  }, [initialMonthIndex, initialYear, visible]);

  function shift(delta: number) {
    setMonth((current) => {
      const next = new Date(current.year, current.index + delta, 1);
      return { year: next.getFullYear(), index: next.getMonth() };
    });
  }

  function goToday() {
    setMonth({ year: todayDate.getFullYear(), index: todayDate.getMonth() });
    setPicking(false);
    onSelect(today);
  }

  const agenda = renderAgenda(selected);
  const relative = dayLabel(selected, today);
  const isRelative = ['今天', '明天', '后天', '昨天'].includes(relative);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={styles.page}>
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭日历" hitSlop={6} onPress={onClose} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
            <Ionicons name="close" size={22} color={Colors.light.text} />
          </Pressable>
          <Text style={styles.heading}>日历</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="回到今天" onPress={goToday} style={({ pressed }) => [styles.todayButton, pressed && styles.pressed]}>
            <Text style={styles.todayButtonText}>今天</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]} showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <View style={styles.monthRow}>
              <Pressable accessibilityRole="button" accessibilityLabel="上个月" hitSlop={6} onPress={() => shift(-1)} style={styles.navButton}>
                <Ionicons name="chevron-back" size={20} color={Colors.light.text} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={picking ? '收起年月选择' : '选择年份和月份'}
                onPress={() => {
                  setPickerYear(month.year);
                  setPicking((value) => !value);
                }}
                style={({ pressed }) => [styles.monthTitle, picking && styles.monthTitleOn, pressed && styles.pressed]}>
                <Text style={[styles.monthTitleText, DisplayText]}>{`${month.year}年${month.index + 1}月`}</Text>
                <Ionicons name={picking ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.light.primary} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="下个月" hitSlop={6} onPress={() => shift(1)} style={styles.navButton}>
                <Ionicons name="chevron-forward" size={20} color={Colors.light.text} />
              </Pressable>
            </View>

            {picking ? (
              <View style={styles.picker}>
                <View style={styles.yearRow}>
                  <Pressable accessibilityRole="button" accessibilityLabel="上一年" hitSlop={6} onPress={() => setPickerYear((y) => y - 1)} style={styles.navButton}>
                    <Ionicons name="chevron-back" size={18} color={Colors.light.text} />
                  </Pressable>
                  <Text style={styles.yearText}>{`${pickerYear}年`}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="下一年" hitSlop={6} onPress={() => setPickerYear((y) => y + 1)} style={styles.navButton}>
                    <Ionicons name="chevron-forward" size={18} color={Colors.light.text} />
                  </Pressable>
                </View>
                <View style={styles.monthGrid}>
                  {MONTHS.map((index) => {
                    const current = pickerYear === month.year && index === month.index;
                    const isThisMonth = pickerYear === todayDate.getFullYear() && index === todayDate.getMonth();
                    return (
                      <Pressable
                        key={index}
                        accessibilityRole="button"
                        accessibilityLabel={`${pickerYear}年${index + 1}月`}
                        accessibilityState={{ selected: current }}
                        onPress={() => {
                          setMonth({ year: pickerYear, index });
                          setPicking(false);
                        }}
                        style={({ pressed }) => [styles.monthCell, isThisMonth && styles.monthCellThis, current && styles.monthCellOn, pressed && styles.pressed]}>
                        <Text style={[styles.monthCellText, isThisMonth && styles.monthCellTextThis, current && styles.monthCellTextOn]}>{`${index + 1}月`}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : (
              <>
                <WeekdayHeader />
                <View style={styles.grid}>
                  {monthGrid(month.year, month.index).map((date) => (
                    <CalendarDay
                      key={date}
                      large
                      date={date}
                      selected={date === selected}
                      today={date === today}
                      outside={fromDateKey(date).getMonth() !== month.index}
                      state={dayState(date)}
                      onPress={() => {
                        onSelect(date);
                        const d = fromDateKey(date);
                        if (d.getMonth() !== month.index) setMonth({ year: d.getFullYear(), index: d.getMonth() });
                      }}
                    />
                  ))}
                </View>
                <View style={styles.legend}>
                  <Legend style={dotStyles.dotPending} label="有待办" />
                  <Legend style={dotStyles.dotDone} label="已完成" />
                  <Legend style={dotStyles.dotEvent} label="日程" />
                </View>
              </>
            )}
          </View>

          <View style={styles.agendaHeader}>
            <View style={styles.agendaTitleWrap}>
              <Text style={[styles.agendaTitle, DisplayText]}>{isRelative ? relative : fullDateLabel(selected)}</Text>
              {isRelative ? <Text style={styles.agendaSub}>{fullDateLabel(selected)}</Text> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="在这天添加" onPress={() => onAdd(selected)} style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}>
              <Ionicons name="add" size={18} color="#FFFFFF" />
              <Text style={styles.addButtonText}>添加</Text>
            </Pressable>
          </View>
          {agenda ?? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>这天还没有安排</Text>
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

function Legend({ style, label }: { style: object; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[dotStyles.dot, style]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.light.background },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.light.border },
  heading: { flex: 1, color: Colors.light.text, fontSize: 18, fontWeight: '600', textAlign: 'center' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: Colors.light.surface },
  todayButton: { minWidth: 44, height: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22, backgroundColor: Colors.light.primarySoft },
  todayButtonText: { color: Colors.light.primary, fontSize: 14, fontWeight: '600' },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: 16, paddingHorizontal: 14, paddingTop: 14 },
  card: { gap: 10, padding: 14, borderRadius: 26, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border, boxShadow: Shadows.card },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthTitle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 22 },
  monthTitleOn: { backgroundColor: Colors.light.primarySoft },
  monthTitleText: { color: Colors.light.text, fontSize: 22 },
  navButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: Colors.light.backgroundElement },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  legend: { flexDirection: 'row', justifyContent: 'center', gap: 16, paddingTop: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { color: Colors.light.textSecondary, fontSize: 12 },
  picker: { gap: 14, paddingVertical: 6 },
  yearRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  yearText: { minWidth: 90, color: Colors.light.text, fontSize: 20, fontWeight: '600', textAlign: 'center' },
  monthGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  monthCell: { width: '30%', minHeight: 52, marginHorizontal: '1.66%', alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: Colors.light.background },
  monthCellThis: { borderWidth: 1.5, borderColor: Colors.light.primary },
  monthCellOn: { backgroundColor: Colors.light.primary, borderColor: Colors.light.primary },
  monthCellText: { color: Colors.light.text, fontSize: 16, fontWeight: '500' },
  monthCellTextThis: { color: Colors.light.primary, fontWeight: '700' },
  monthCellTextOn: { color: '#FFFFFF', fontWeight: '700' },
  agendaHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 4 },
  agendaTitleWrap: { flex: 1 },
  agendaTitle: { color: Colors.light.text, fontSize: 22 },
  agendaSub: { color: Colors.light.textSecondary, fontSize: 13 },
  addButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, borderRadius: 20, backgroundColor: Colors.light.primary },
  addButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  empty: { alignItems: 'center', paddingVertical: 28, borderRadius: 22, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border },
  emptyText: { color: Colors.light.textSecondary, fontSize: 14 },
  pressed: { opacity: 0.75 },
});
