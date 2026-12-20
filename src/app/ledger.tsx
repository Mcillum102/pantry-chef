import { Ionicons } from '@expo/vector-icons';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppScreen, SectionHeader } from '@/components/app-screen';
import { AiSheet } from '@/components/ledger/ai-sheet';
import { blankDraft, draftFromEntry, EntryEditor, type EntryDraft } from '@/components/ledger/entry-editor';
import { SettingsSheet } from '@/components/ledger/settings-sheet';
import { SplitCalculator } from '@/components/ledger/split-calculator';
import { Colors, DisplayText, HeaderButton, Shadows } from '@/constants/theme';
import { KITCHEN_MEMBERS } from '@/constants/members';
import { useLedger, type EntryInput } from '@/context/ledger-context';
import {
  formatMoney,
  formatOriginal,
  groupByDay,
  inBase,
  monthLabel,
  monthOf,
  ratioLabel,
  shiftMonth,
  summarize,
  type LedgerEntry,
  type MemberId,
} from '@/data/ledger';
import { sampleEntries } from '@/data/ledger-sample';
import { fromDateKey, toDateKey } from '@/data/reminders';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const nameOf = (id: MemberId) => KITCHEN_MEMBERS.find((m) => m.id === id)?.name ?? id;

function dayTitle(date: string, today: string) {
  const d = fromDateKey(date);
  const relative = date === today ? '今天' : '';
  return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAYS[d.getDay()]}${relative ? ' · ' + relative : ''}`;
}

export default function LedgerScreen() {
  const insets = useSafeAreaInsets();
  const ledger = useLedger();
  const { entries, settings, status, me } = ledger;
  const today = toDateKey(new Date());
  const [month, setMonth] = useState(monthOf(today));
  const [editor, setEditor] = useState<EntryDraft | null>(null);
  const [showCalc, setShowCalc] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAi, setShowAi] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const monthEntries = useMemo(() => entries.filter((e) => monthOf(e.date) === month), [entries, month]);
  const groups = useMemo(() => groupByDay(monthEntries), [monthEntries]);
  const summary = useMemo(() => summarize(monthEntries, settings), [monthEntries, settings]);
  const picked = useMemo(() => monthEntries.filter((e) => selected.has(e.id)), [monthEntries, selected]);
  const pickedSummary = useMemo(() => summarize(picked, settings), [picked, settings]);
  const hasSamples = entries.some((e) => e.sample);
  const base = settings.base;

  const exitSelect = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
    setConfirmBulkDelete(false);
  }, []);

  function toggle(id: string) {
    setConfirmBulkDelete(false);
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onRowPress(entry: LedgerEntry) {
    if (selecting) toggle(entry.id);
    else setEditor(draftFromEntry(entry));
  }

  function onRowLongPress(entry: LedgerEntry) {
    if (selecting) return;
    setSelecting(true);
    setSelected(new Set([entry.id]));
  }

  function changeMonth(delta: number) {
    setMonth((current) => shiftMonth(current, delta));
    exitSelect();
  }

  async function saveFromEditor(input: EntryInput, newCategory: boolean) {
    await ledger.saveEntry(input);
    if (newCategory) {
      const list = settings.customCategories[input.type];
      if (!list.includes(input.category)) {
        await ledger.saveSettings({ customCategories: { ...settings.customCategories, [input.type]: [...list, input.category] } });
      }
    }
    setEditor(null);
    setMonth(monthOf(input.date));
  }

  async function deleteSelected() {
    if (!confirmBulkDelete) {
      setConfirmBulkDelete(true);
      return;
    }
    try {
      await ledger.deleteEntries([...selected]);
      exitSelect();
    } catch {
      setNotice('删除失败，检查网络后再试。');
    }
  }

  const budgetPercent = settings.budget > 0 ? summary.out / settings.budget : 0;
  const setupText = status === 'needs-setup'
    ? '云端数据库还没有记账的表。在 Supabase 的 SQL Editor 里执行 supabase/migrations/20261201000000_ledger.sql 就好。'
    : status === 'error' ? '读取云端账本失败，显示的是上次的缓存。' : null;

  return (
    <View style={styles.root}>
      <AppScreen
        eyebrow="收支"
        title="记账"
        subtitle="两个人的账放在一起：多币种、AA 结算、一句话就能记。"
        bottomSpace={selecting ? 150 : 0}
        action={(
          <View style={styles.headerActions}>
            <Pressable accessibilityRole="button" accessibilityLabel="智能记账" onPress={() => setShowAi(true)} style={({ pressed }) => [styles.headerSecondary, pressed && styles.pressed]}>
              <Ionicons name="sparkles-outline" size={20} color={Colors.light.primary} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="记一笔" onPress={() => setEditor(blankDraft(settings, today, me))} style={({ pressed }) => [styles.headerPrimary, pressed && styles.pressed]}>
              <Ionicons name="add" size={24} color="#FFFFFF" />
            </Pressable>
          </View>
        )}>
        {setupText ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{setupText}</Text>
            {status === 'error' ? (
              <Pressable accessibilityRole="button" onPress={ledger.refresh}><Text style={styles.bannerAction}>重试</Text></Pressable>
            ) : null}
          </View>
        ) : null}
        {status === 'local' ? <Text style={styles.localNote}>还没连接云端，账目只存在这台设备上。</Text> : null}
        {notice ? <Text style={styles.errorNote}>{notice}</Text> : null}

        <View style={styles.monthBar}>
          <Pressable accessibilityRole="button" accessibilityLabel="上个月" hitSlop={8} onPress={() => changeMonth(-1)} style={styles.monthButton}>
            <Ionicons name="chevron-back" size={20} color={Colors.light.text} />
          </Pressable>
          <Text style={[styles.monthText, DisplayText]}>{monthLabel(month)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="下个月" hitSlop={8} onPress={() => changeMonth(1)} style={styles.monthButton}>
            <Ionicons name="chevron-forward" size={20} color={Colors.light.text} />
          </Pressable>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>支出</Text>
              <Text style={[styles.summaryValue, DisplayText]}>{formatMoney(summary.out, base)}</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>收入</Text>
              <Text style={[styles.summaryValue, DisplayText, styles.incomeText]}>{formatMoney(summary.in, base)}</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>结余</Text>
              <Text style={[styles.summaryValue, DisplayText, summary.net < 0 && styles.negativeText]}>{formatMoney(summary.net, base, { sign: true })}</Text>
            </View>
          </View>
          {settings.budget > 0 ? (
            <View style={styles.budget}>
              <View style={styles.budgetTrack}>
                <View style={[styles.budgetFill, budgetPercent > 1 && styles.budgetOver, { width: `${Math.min(100, Math.round(budgetPercent * 100))}%` }]} />
              </View>
              <Text style={styles.hint}>
                预算 {formatMoney(settings.budget, base)}，{budgetPercent > 1 ? `超了 ${formatMoney(summary.out - settings.budget, base)}` : `还剩 ${formatMoney(settings.budget - summary.out, base)}`}
              </Text>
            </View>
          ) : null}
          {summary.byCategory.length > 0 ? (
            <View style={styles.categories}>
              {summary.byCategory.slice(0, 5).map(([name, value]) => (
                <View key={name} style={styles.categoryRow}>
                  <Text style={styles.categoryName}>{name}</Text>
                  <View style={styles.categoryTrack}><View style={[styles.categoryFill, { width: `${Math.max(4, Math.round((value / (summary.byCategory[0][1] || 1)) * 100))}%` }]} /></View>
                  <Text style={styles.categoryValue}>{formatMoney(value, base)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {summary.shared > 0 ? (
          <View style={styles.settleCard}>
            <Text style={styles.settleTitle}>AA 结算</Text>
            <Text style={styles.hint}>
              本月共同开销 {formatMoney(summary.shared, base)}；{nameOf('a')}付了 {formatMoney(summary.paid.a, base)}，{nameOf('b')}付了 {formatMoney(summary.paid.b, base)}（含个人支出）
            </Text>
            <Text style={styles.settleResult}>
              {summary.settle
                ? `${nameOf(summary.settle.from)} 转给 ${nameOf(summary.settle.to)} ${formatMoney(summary.settle.amount, base)}`
                : '已经平了，不用转账'}
            </Text>
          </View>
        ) : null}

        <View style={styles.toolRow}>
          <Pressable accessibilityRole="button" onPress={() => setShowCalc(true)} style={({ pressed }) => [styles.tool, pressed && styles.pressed]}>
            <Ionicons name="calculator-outline" size={18} color={Colors.light.primary} />
            <Text style={styles.toolText}>分账计算器</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setShowSettings(true)} style={({ pressed }) => [styles.tool, pressed && styles.pressed]}>
            <Ionicons name="settings-outline" size={18} color={Colors.light.primary} />
            <Text style={styles.toolText}>币种 · 分类 · 预算</Text>
          </Pressable>
        </View>

        <View style={styles.section}>
          <SectionHeader title="账目" detail={selecting ? '点选要统计的几笔' : monthEntries.length ? `${monthEntries.length} 笔 · 长按可多选统计` : undefined} />
          {groups.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyEmoji}>🧾</Text>
              <Text style={[styles.emptyTitle, DisplayText]}>这个月还没有账</Text>
              <Text style={styles.hint}>点右上角的 + 记一笔，或者用 ✨ 一句话记账。</Text>
            </View>
          ) : groups.map((group) => {
            const dayOut = group.entries.filter((e) => e.type === 'out').reduce((total, e) => total + inBase(e, settings), 0);
            return (
              <View key={group.date} style={styles.dayGroup}>
                <View style={styles.dayHeader}>
                  <Text style={styles.dayTitle}>{dayTitle(group.date, today)}</Text>
                  {dayOut > 0 ? <Text style={styles.dayTotal}>支出 {formatMoney(dayOut, base)}</Text> : null}
                </View>
                <View style={styles.dayCard}>
                  {group.entries.map((entry, index) => {
                    const on = selected.has(entry.id);
                    const foreign = entry.currency !== base;
                    return (
                      <Pressable
                        key={entry.id}
                        accessibilityRole="button"
                        accessibilityLabel={`${entry.category} ${entry.note} ${formatOriginal(entry.amount, entry.currency)}`}
                        accessibilityState={{ selected: on }}
                        delayLongPress={380}
                        onPress={() => onRowPress(entry)}
                        onLongPress={() => onRowLongPress(entry)}
                        style={({ pressed }) => [styles.row, index > 0 && styles.rowBorder, on && styles.rowOn, pressed && styles.pressed]}>
                        {selecting ? (
                          <View style={[styles.check, on && styles.checkOn]}>{on ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}</View>
                        ) : (
                          <View style={[styles.badge, entry.type === 'in' && styles.badgeIn]}><Text style={styles.badgeText}>{entry.category.slice(0, 1)}</Text></View>
                        )}
                        <View style={styles.rowBody}>
                          <Text style={styles.rowTitle} numberOfLines={1}>{entry.note || entry.category}</Text>
                          <Text style={styles.rowMeta} numberOfLines={1}>
                            {entry.category} · {nameOf(entry.by)}{entry.type === 'out' && entry.split ? ` · ${ratioLabel(entry)}` : ''}{entry.ai ? ' · AI' : ''}{entry.sample ? ' · 示例' : ''}
                          </Text>
                        </View>
                        <View style={styles.rowAmount}>
                          <Text style={[styles.rowValue, entry.type === 'in' && styles.incomeText]}>
                            {entry.type === 'in' ? '+' : '−'}{formatMoney(inBase(entry, settings), base)}
                          </Text>
                          {foreign ? <Text style={styles.rowMeta}>{formatOriginal(entry.amount, entry.currency)}</Text> : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </View>
      </AppScreen>

      {selecting ? (
        <View style={[styles.selectBar, { bottom: Math.max(insets.bottom, 8) + 76 }]}>
          <View style={styles.selectTop}>
            <Text style={styles.selectTitle}>已选 {picked.length} 笔</Text>
            <View style={styles.selectActions}>
              <Pressable accessibilityRole="button" onPress={() => setSelected(new Set(monthEntries.map((e) => e.id)))}><Text style={styles.selectLink}>全选本月</Text></Pressable>
              <Pressable accessibilityRole="button" onPress={() => setSelected(new Set())}><Text style={styles.selectLink}>清空</Text></Pressable>
              <Pressable accessibilityRole="button" onPress={exitSelect}><Text style={[styles.selectLink, styles.selectDone]}>完成</Text></Pressable>
            </View>
          </View>
          {picked.length === 0 ? (
            <Text style={styles.selectHint}>点上面的账目来选，合计会显示在这里。</Text>
          ) : (
            <>
              <View style={styles.selectNumbers}>
                {pickedSummary.out > 0 ? <Text style={styles.selectValue}>支出 {formatMoney(pickedSummary.out, base)}</Text> : null}
                {pickedSummary.in > 0 ? <Text style={[styles.selectValue, styles.incomeText]}>收入 {formatMoney(pickedSummary.in, base)}</Text> : null}
                {pickedSummary.out > 0 && pickedSummary.in > 0 ? <Text style={styles.selectValue}>净 {formatMoney(pickedSummary.net, base, { sign: true })}</Text> : null}
              </View>
              {pickedSummary.out > 0 ? (
                <Text style={styles.selectHint}>
                  {nameOf('a')}付 {formatMoney(pickedSummary.paid.a, base)} · {nameOf('b')}付 {formatMoney(pickedSummary.paid.b, base)}
                  {pickedSummary.shared > 0 ? ` · 其中 AA ${formatMoney(pickedSummary.shared, base)}${pickedSummary.settle ? `，${nameOf(pickedSummary.settle.from)} 转 ${nameOf(pickedSummary.settle.to)} ${formatMoney(pickedSummary.settle.amount, base)}` : '，已平'}` : ''}
                </Text>
              ) : null}
              {pickedSummary.byCategory.length > 1 ? (
                <Text style={styles.selectHint}>{pickedSummary.byCategory.slice(0, 4).map(([name, value]) => `${name} ${formatMoney(value, base)}`).join(' · ')}</Text>
              ) : null}
              <Pressable accessibilityRole="button" onPress={() => void deleteSelected()} style={[styles.bulkDelete, confirmBulkDelete && styles.bulkDeleteOn]}>
                <Ionicons name="trash-outline" size={16} color={confirmBulkDelete ? '#FFFFFF' : Colors.light.danger} />
                <Text style={[styles.bulkDeleteText, confirmBulkDelete && styles.bulkDeleteTextOn]}>{confirmBulkDelete ? `确认删除这 ${picked.length} 笔` : '删除所选'}</Text>
              </Pressable>
            </>
          )}
        </View>
      ) : null}

      {editor ? (
        <EntryEditor
          visible
          initial={editor}
          settings={settings}
          today={today}
          onClose={() => setEditor(null)}
          onSave={saveFromEditor}
          onDelete={async (id) => {
            await ledger.deleteEntries([id]);
            setEditor(null);
          }}
        />
      ) : null}
      <SplitCalculator
        visible={showCalc}
        settings={settings}
        onClose={() => setShowCalc(false)}
        onRecord={(total, currency) => {
          setShowCalc(false);
          setEditor({ ...blankDraft(settings, today, me), amountText: String(total), currency, note: '聚餐' });
        }}
      />
      <SettingsSheet
        visible={showSettings}
        settings={settings}
        hasSamples={hasSamples}
        onClose={() => setShowSettings(false)}
        onSave={ledger.saveSettings}
        onLoadSamples={() => ledger.addEntries(sampleEntries(today), { sample: true })}
        onClearSamples={ledger.clearSamples}
      />
      <AiSheet
        visible={showAi}
        settings={settings}
        today={today}
        me={me}
        onClose={() => setShowAi(false)}
        onAdd={async (list, newCategories) => {
          await ledger.addEntries(list, { newCategories });
          setShowAi(false);
          if (list[0]) setMonth(monthOf(list[0].date));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerSecondary: { ...HeaderButton.base, ...HeaderButton.secondary },
  headerPrimary: { ...HeaderButton.base, ...HeaderButton.primary },
  pressed: { opacity: 0.75 },
  banner: { gap: 8, padding: 14, borderRadius: 16, backgroundColor: Colors.light.warningSoft },
  bannerText: { color: Colors.light.warning, fontSize: 14, lineHeight: 20 },
  bannerAction: { color: Colors.light.warning, fontSize: 14, fontWeight: '700' },
  localNote: { color: Colors.light.textSecondary, fontSize: 13 },
  errorNote: { color: Colors.light.danger, fontSize: 13 },
  monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 },
  monthButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: Colors.light.surface },
  monthText: { minWidth: 120, textAlign: 'center', color: Colors.light.text, fontSize: 20 },
  summaryCard: { gap: 14, padding: 16, borderRadius: 24, backgroundColor: Colors.light.surface, boxShadow: Shadows.card },
  summaryRow: { flexDirection: 'row', gap: 8 },
  summaryCell: { flex: 1, minWidth: 0, gap: 4 },
  summaryLabel: { color: Colors.light.textSecondary, fontSize: 13 },
  summaryValue: { color: Colors.light.text, fontSize: 18 },
  incomeText: { color: Colors.light.primary },
  negativeText: { color: Colors.light.danger },
  hint: { color: Colors.light.textSecondary, fontSize: 13, lineHeight: 18 },
  budget: { gap: 6 },
  budgetTrack: { height: 8, borderRadius: 4, backgroundColor: Colors.light.backgroundElement, overflow: 'hidden' },
  budgetFill: { height: 8, borderRadius: 4, backgroundColor: Colors.light.primary },
  budgetOver: { backgroundColor: Colors.light.danger },
  categories: { gap: 8 },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  categoryName: { width: 64, color: Colors.light.text, fontSize: 14 },
  categoryTrack: { flex: 1, height: 6, borderRadius: 3, backgroundColor: Colors.light.backgroundElement, overflow: 'hidden' },
  categoryFill: { height: 6, borderRadius: 3, backgroundColor: '#7FB89A' },
  categoryValue: { minWidth: 84, textAlign: 'right', color: Colors.light.textSecondary, fontSize: 13 },
  settleCard: { gap: 6, padding: 16, borderRadius: 20, backgroundColor: Colors.light.primarySoft },
  settleTitle: { color: Colors.light.primary, fontSize: 13, fontWeight: '700' },
  settleResult: { color: Colors.light.text, fontSize: 17, fontWeight: '600' },
  toolRow: { flexDirection: 'row', gap: 10 },
  tool: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 10, borderRadius: 16, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border },
  toolText: { color: Colors.light.text, fontSize: 14, fontWeight: '500' },
  section: { gap: 12 },
  empty: { alignItems: 'center', gap: 8, padding: 28, borderRadius: 24, backgroundColor: Colors.light.surface },
  emptyEmoji: { fontSize: 36 },
  emptyTitle: { color: Colors.light.text, fontSize: 18 },
  dayGroup: { gap: 8 },
  dayHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  dayTitle: { color: Colors.light.textSecondary, fontSize: 13, fontWeight: '600' },
  dayTotal: { color: Colors.light.textSecondary, fontSize: 12 },
  dayCard: { borderRadius: 20, backgroundColor: Colors.light.surface, overflow: 'hidden', boxShadow: Shadows.card },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.light.border },
  rowOn: { backgroundColor: Colors.light.backgroundSelected },
  badge: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: Colors.light.warningSoft },
  badgeIn: { backgroundColor: Colors.light.primarySoft },
  badgeText: { color: Colors.light.text, fontSize: 16, fontWeight: '600' },
  check: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: Colors.light.border, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.light.surface },
  checkOn: { backgroundColor: Colors.light.primary, borderColor: Colors.light.primary },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: Colors.light.text, fontSize: 16, fontWeight: '500' },
  rowMeta: { color: Colors.light.textSecondary, fontSize: 12 },
  rowAmount: { alignItems: 'flex-end', gap: 2 },
  rowValue: { color: Colors.light.text, fontSize: 16, fontWeight: '600' },
  selectBar: { position: 'absolute', left: 12, right: 12, maxWidth: 600, gap: 8, padding: 14, borderRadius: 22, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border, boxShadow: Shadows.raised },
  selectTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  selectTitle: { color: Colors.light.text, fontSize: 15, fontWeight: '700' },
  selectActions: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  selectLink: { color: Colors.light.textSecondary, fontSize: 14, fontWeight: '500' },
  selectDone: { color: Colors.light.primary, fontWeight: '700' },
  selectNumbers: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  selectValue: { color: Colors.light.text, fontSize: 18, fontWeight: '700' },
  selectHint: { color: Colors.light.textSecondary, fontSize: 13, lineHeight: 18 },
  bulkDelete: { alignSelf: 'flex-start', minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 18, backgroundColor: Colors.light.dangerSoft },
  bulkDeleteOn: { backgroundColor: Colors.light.danger },
  bulkDeleteText: { color: Colors.light.danger, fontSize: 13, fontWeight: '600' },
  bulkDeleteTextOn: { color: '#FFFFFF' },
});
