import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { Colors, DisplayText } from '@/constants/theme';
import { categoryShares, formatMoney } from '@/data/ledger';

/** 分类颜色：按占比从大到小依次取，和 App 的绿色主色调协调 */
export const CATEGORY_COLORS = ['#3A8562', '#E8B04A', '#5E9FD8', '#E07A63', '#9A86C9', '#8E978C', '#C8C3B3'] as const;

const SIZE = 168;
const STROKE = 22;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** 「花在哪了」：环形图 + 图例（分类、金额、占比） */
export function CategoryDonut({ byCategory, total, currency, label = '本月支出' }: { byCategory: readonly [string, number][]; total: number; currency: string; label?: string }) {
  const shares = categoryShares(byCategory);
  if (shares.length === 0) return null;
  // 每段之间留一点缝；只有一段时不留
  const gap = shares.length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <View style={styles.donutRow}>
      <View style={styles.donutBox}>
        <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} accessibilityLabel={`${label}分类占比`}>
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} stroke={Colors.light.backgroundElement} strokeWidth={STROKE} fill="none" />
          {shares.map((item, index) => {
            const length = Math.max(0, item.fraction * CIRCUMFERENCE - gap);
            const start = offset;
            offset += item.fraction * CIRCUMFERENCE;
            return (
              <Circle
                key={item.name}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={RADIUS}
                fill="none"
                stroke={CATEGORY_COLORS[index % CATEGORY_COLORS.length]}
                strokeWidth={STROKE}
                strokeDasharray={`${length} ${CIRCUMFERENCE - length}`}
                strokeDashoffset={-start}
                rotation={-90}
                origin={`${SIZE / 2}, ${SIZE / 2}`}
              />
            );
          })}
        </Svg>
        <View pointerEvents="none" style={styles.donutCenter}>
          <Text style={[styles.donutTotal, DisplayText]} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(total, currency)}</Text>
          <Text style={styles.donutLabel}>{label}</Text>
        </View>
      </View>
      <View style={styles.legend}>
        {shares.map((item, index) => (
          <View key={item.name} style={styles.legendRow}>
            <View style={[styles.dot, { backgroundColor: CATEGORY_COLORS[index % CATEGORY_COLORS.length] }]} />
            <Text style={styles.legendName} numberOfLines={1}>{item.name}</Text>
            <Text style={styles.legendValue} numberOfLines={1}>{formatMoney(item.value, currency)}</Text>
            <Text style={styles.legendPercent}>{item.percent}%</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const CHART_HEIGHT = 120;

/** 「每天花多少」：当月每天一根柱子，点一根看那天的支出，今天有描边 */
export function DailyBars({ totals, month, todayDay, currency }: { totals: readonly number[]; month: string; todayDay: number | null; currency: string }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const days = totals.length;
  const max = Math.max(...totals, 0);
  const slot = width > 0 ? width / days : 0;
  const barWidth = Math.max(3, Math.min(14, slot * 0.62));
  const monthNumber = Number(month.slice(5, 7));
  const shownDay = picked ?? (todayDay && todayDay <= days ? todayDay : null);

  return (
    <View style={styles.barsWrap}>
      <Text style={styles.barCaption}>
        {shownDay ? `${monthNumber}月${shownDay}日　${totals[shownDay - 1] > 0 ? '支出 ' + formatMoney(totals[shownDay - 1], currency) : '没有支出'}` : '点一根柱子看那天花了多少'}
      </Text>
      <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT} accessibilityLabel="本月每天支出">
            <Defs>
              <LinearGradient id="ledger-bar" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#E07A63" />
                <Stop offset="1" stopColor="#F0C469" />
              </LinearGradient>
            </Defs>
            {totals.map((value, index) => {
              const h = value > 0 && max > 0 ? Math.max(6, (value / max) * (CHART_HEIGHT - 8)) : 3;
              const x = index * slot + (slot - barWidth) / 2;
              const day = index + 1;
              const isToday = todayDay === day;
              const isPicked = picked === day;
              return (
                <Rect
                  key={day}
                  x={x}
                  y={CHART_HEIGHT - h}
                  width={barWidth}
                  height={h}
                  rx={Math.min(barWidth / 2, 5)}
                  fill={value > 0 ? 'url(#ledger-bar)' : Colors.light.backgroundElement}
                  stroke={isPicked || isToday ? Colors.light.text : undefined}
                  strokeWidth={isPicked || isToday ? 1.5 : 0}
                  onPress={() => setPicked((current) => (current === day ? null : day))}
                />
              );
            })}
          </Svg>
        ) : <View style={{ height: CHART_HEIGHT }} />}
      </View>
      <View style={styles.axis}>
        <Text style={styles.axisText}>1 日</Text>
        {days >= 16 ? <Text style={styles.axisText}>16 日</Text> : null}
        <Text style={styles.axisText}>{days} 日</Text>
      </View>
    </View>
  );
}

const MONTH_CHART_HEIGHT = 130;

/** 按月的支出柱状图（近 6 个月 / 全年 12 个月）：点一根看那个月；selected 那个月高亮 */
export function MonthBars({
  months, selected, currency, onSelect,
}: {
  months: readonly { month: string; out: number }[];
  selected?: string;
  currency: string;
  onSelect?: (month: string) => void;
}) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const max = Math.max(...months.map((m) => m.out), 0);
  const slot = width > 0 ? width / months.length : 0;
  const barWidth = Math.max(8, Math.min(34, slot * 0.56));
  const shown = months.find((m) => m.month === (picked ?? selected)) ?? months[months.length - 1];
  const label = (month: string) => `${Number(month.slice(5, 7))}月`;
  const nonZero = months.filter((m) => m.out > 0);
  const avg = nonZero.length ? nonZero.reduce((sum, m) => sum + m.out, 0) / nonZero.length : 0;

  return (
    <View style={styles.barsWrap}>
      <Text style={styles.barCaption}>
        {shown ? `${shown.month.slice(0, 4)}年${label(shown.month)}　${shown.out > 0 ? '支出 ' + formatMoney(shown.out, currency) : '没有支出'}` : ''}
        {avg > 0 ? `　·　月均 ${formatMoney(avg, currency)}` : ''}
      </Text>
      <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={MONTH_CHART_HEIGHT} accessibilityLabel="每月支出">
            <Defs>
              <LinearGradient id="ledger-month-bar" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#3A8562" />
                <Stop offset="1" stopColor="#8CC2A2" />
              </LinearGradient>
            </Defs>
            {avg > 0 && max > 0 ? (
              <Rect x={0} y={MONTH_CHART_HEIGHT - (avg / max) * (MONTH_CHART_HEIGHT - 8)} width={width} height={1} fill="#C9CEC7" />
            ) : null}
            {months.map((m, index) => {
              const h = m.out > 0 && max > 0 ? Math.max(6, (m.out / max) * (MONTH_CHART_HEIGHT - 8)) : 3;
              const x = index * slot + (slot - barWidth) / 2;
              const on = m.month === shown?.month;
              return (
                <Rect
                  key={m.month}
                  x={x}
                  y={MONTH_CHART_HEIGHT - h}
                  width={barWidth}
                  height={h}
                  rx={Math.min(barWidth / 2, 7)}
                  fill={m.out > 0 ? 'url(#ledger-month-bar)' : Colors.light.backgroundElement}
                  opacity={on || !shown ? 1 : 0.55}
                  onPress={() => {
                    setPicked(m.month);
                    onSelect?.(m.month);
                  }}
                />
              );
            })}
          </Svg>
        ) : <View style={{ height: MONTH_CHART_HEIGHT }} />}
      </View>
      <View style={styles.monthAxis}>
        {months.map((m) => <Text key={m.month} style={[styles.axisText, styles.monthAxisText]}>{label(m.month)}</Text>)}
      </View>
    </View>
  );
}

export function ChartCard({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={[styles.cardTitle, DisplayText]}>{title}</Text>
      {children}
      {footer}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14, padding: 18, borderRadius: 24, backgroundColor: Colors.light.surface, boxShadow: '0 1px 2px rgba(30, 36, 32, 0.04), 0 8px 24px rgba(30, 36, 32, 0.06)' },
  cardTitle: { color: Colors.light.text, fontSize: 19 },
  donutRow: { alignItems: 'center', gap: 16 },
  donutBox: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  donutCenter: { position: 'absolute', width: SIZE - STROKE * 2 - 12, alignItems: 'center', gap: 2 },
  donutTotal: { color: Colors.light.text, fontSize: 20 },
  donutLabel: { color: Colors.light.textSecondary, fontSize: 12 },
  legend: { width: '100%', gap: 10 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 12, height: 12, borderRadius: 4 },
  legendName: { flex: 1, minWidth: 0, color: Colors.light.text, fontSize: 15 },
  legendValue: { color: Colors.light.text, fontSize: 15, fontWeight: '600' },
  legendPercent: { width: 40, textAlign: 'right', color: Colors.light.textSecondary, fontSize: 13 },
  barsWrap: { gap: 10 },
  barCaption: { color: Colors.light.textSecondary, fontSize: 13 },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  axisText: { color: Colors.light.textSecondary, fontSize: 12 },
  monthAxis: { flexDirection: 'row' },
  monthAxisText: { flex: 1, textAlign: 'center' },
});
