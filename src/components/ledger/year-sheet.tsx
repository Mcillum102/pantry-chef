import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CategoryDonut, ChartCard, MonthBars } from '@/components/ledger/charts';
import { Card, ledgerStyles, LedgerSheet } from '@/components/ledger/ledger-ui';
import { GradientSurface } from '@/components/gradient-surface';
import { KITCHEN_MEMBERS } from '@/constants/members';
import { Colors, DisplayText } from '@/constants/theme';
import { formatMoney, inBase, yearSummary, type LedgerEntry, type LedgerSettings, type MemberId } from '@/data/ledger';
import { fromDateKey } from '@/data/reminders';

const nameOf = (id: MemberId) => KITCHEN_MEMBERS.find((m) => m.id === id)?.name ?? id;

/** 年度总结：全年花了多少、每月柱状图、花在哪了、最贵的一笔、花得最多的月份、各自付了多少 */
export function YearSheet({
  visible, entries, settings, initialYear, onClose,
}: {
  visible: boolean;
  entries: readonly LedgerEntry[];
  settings: LedgerSettings;
  initialYear: number;
  onClose: () => void;
}) {
  const [year, setYear] = useState(initialYear);
  useEffect(() => {
    if (visible) setYear(initialYear);
  }, [initialYear, visible]);

  const years = useMemo(() => {
    const set = new Set(entries.map((e) => Number(e.date.slice(0, 4))));
    set.add(initialYear);
    return [...set].sort();
  }, [entries, initialYear]);
  const data = useMemo(() => yearSummary(entries, year, settings), [entries, settings, year]);
  const base = settings.base;
  const canPrev = years[0] < year;
  const canNext = years[years.length - 1] > year;

  return (
    <LedgerSheet visible={visible} title="年度总结" onClose={onClose}>
      <View style={styles.yearBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="上一年" disabled={!canPrev} onPress={() => setYear((y) => y - 1)} style={[styles.nav, !canPrev && styles.disabled]}>
          <Ionicons name="chevron-back" size={20} color={Colors.light.text} />
        </Pressable>
        <Text style={[styles.yearText, DisplayText]}>{`${year} 年`}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="下一年" disabled={!canNext} onPress={() => setYear((y) => y + 1)} style={[styles.nav, !canNext && styles.disabled]}>
          <Ionicons name="chevron-forward" size={20} color={Colors.light.text} />
        </Pressable>
      </View>

      {data.count === 0 ? (
        <Card><Text style={ledgerStyles.hint}>这一年还没有账。</Text></Card>
      ) : (
        <>
          <GradientSurface style={styles.hero}>
            <Text style={styles.heroLabel}>全年支出</Text>
            <Text style={[styles.heroNumber, DisplayText]} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(data.out, base)}</Text>
            <View style={styles.heroRow}>
              <Stat label="收入" value={formatMoney(data.in, base)} />
              <Stat label="月均支出" value={formatMoney(data.avgMonthly, base)} />
              <Stat label="记了" value={`${data.count} 笔`} />
            </View>
          </GradientSurface>

          <ChartCard title="每个月">
            <MonthBars months={data.months} selected={data.topMonth?.month} currency={base} />
          </ChartCard>

          {data.out > 0 ? (
            <ChartCard title="花在哪了">
              <CategoryDonut byCategory={data.byCategory} total={data.out} currency={base} label="全年支出" />
            </ChartCard>
          ) : null}

          <Card>
            <Highlight emoji="📅" title="花得最多的月份" value={data.topMonth ? `${Number(data.topMonth.month.slice(5))}月 · ${formatMoney(data.topMonth.out, base)}` : '—'} />
            {data.biggest ? (
              <Highlight
                emoji="💸"
                title="最贵的一笔"
                value={`${data.biggest.note || data.biggest.category} · ${formatMoney(inBase(data.biggest, settings), base)}`}
                detail={`${fromDateKey(data.biggest.date).getMonth() + 1}月${fromDateKey(data.biggest.date).getDate()}日 · ${nameOf(data.biggest.by)}付的`}
              />
            ) : null}
            {data.byCategory[0] ? <Highlight emoji="🏆" title="花得最多的分类" value={`${data.byCategory[0][0]} · ${formatMoney(data.byCategory[0][1], base)}`} /> : null}
            <Highlight emoji="👫" title="各自付了多少" value={`${nameOf('a')} ${formatMoney(data.paid.a, base)} · ${nameOf('b')} ${formatMoney(data.paid.b, base)}`} detail={data.shared > 0 ? `其中 AA 共同开销 ${formatMoney(data.shared, base)}` : undefined} />
          </Card>
        </>
      )}
    </LedgerSheet>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function Highlight({ emoji, title, value, detail }: { emoji: string; title: string; value: string; detail?: string }) {
  return (
    <View style={styles.highlight}>
      <Text style={styles.highlightEmoji}>{emoji}</Text>
      <View style={ledgerStyles.flex}>
        <Text style={styles.highlightTitle}>{title}</Text>
        <Text style={styles.highlightValue}>{value}</Text>
        {detail ? <Text style={ledgerStyles.hint}>{detail}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  yearBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18 },
  nav: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: Colors.light.surface },
  disabled: { opacity: 0.35 },
  yearText: { minWidth: 110, textAlign: 'center', color: Colors.light.text, fontSize: 24 },
  hero: { gap: 6, padding: 20, borderRadius: 28 },
  heroLabel: { color: '#CDE5D6', fontSize: 13, fontWeight: '600' },
  heroNumber: { color: '#FFFFFF', fontSize: 36 },
  heroRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  stat: { flex: 1, minWidth: 0, gap: 2 },
  statValue: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  statLabel: { color: '#D6E9DD', fontSize: 12 },
  highlight: { flexDirection: 'row', gap: 12, paddingVertical: 6 },
  highlightEmoji: { fontSize: 24 },
  highlightTitle: { color: Colors.light.textSecondary, fontSize: 13, fontWeight: '600' },
  highlightValue: { color: Colors.light.text, fontSize: 16, fontWeight: '600' },
});
