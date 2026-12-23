import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppScreen, SectionHeader } from '@/components/app-screen';
import { GradientSurface } from '@/components/gradient-surface';
import { AiSheet } from '@/components/ledger/ai-sheet';
import { BillCalculator } from '@/components/ledger/bill-calculator';
import { CategoryDonut, ChartCard, DailyBars, MonthBars } from '@/components/ledger/charts';
import { blankDraft, draftFromEntry, EntryEditor, type EntryDraft } from '@/components/ledger/entry-editor';
import { categoryEmoji, LedgerCelebration, type LedgerCelebrationData } from '@/components/ledger/ledger-celebration';
import { RecurringSheet } from '@/components/ledger/recurring-sheet';
import { SearchSheet } from '@/components/ledger/search-sheet';
import { SettingsSheet } from '@/components/ledger/settings-sheet';
import { settleDraftFrom, SettleSheet, type SettleDraft } from '@/components/ledger/settle-sheet';
import { YearSheet } from '@/components/ledger/year-sheet';
import { Colors, DisplayText, HeaderButton, Shadows } from '@/constants/theme';
import { KITCHEN_MEMBERS } from '@/constants/members';
import { useKitchen } from '@/context/kitchen-context';
import { useLedger, type EntryInput } from '@/context/ledger-context';
import { useTasks } from '@/context/tasks-context';
import {
  aaBalance,
  allTags,
  balanceToSettle,
  biggestCategoryIncrease,
  categoryBudgetStatus,
  dailyTotals,
  formatMoney,
  formatOriginal,
  groupByDay,
  inBase,
  monthChange,
  monthLabel,
  monthlyTotals,
  monthOf,
  nextRecurringDate,
  ratioLabel,
  shiftMonth,
  summarize,
  tagSummary,
  toCsv,
  type LedgerEntry,
  type LedgerTemplate,
  type MemberId,
  type RecurringItem,
} from '@/data/ledger';
import { sampleEntries } from '@/data/ledger-sample';
import { addDays, fromDateKey, toDateKey } from '@/data/reminders';
import { newId } from '@/services/reminders-api';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const nameOf = (id: MemberId) => KITCHEN_MEMBERS.find((m) => m.id === id)?.name ?? id;
/** 网页上 adjustsFontSizeToFit 不生效：数字长了就自己缩小字号，避免显示成「$2,52…」 */
const heroSize = (text: string) => (text.length >= 10 ? 14 : text.length >= 8 ? 16 : 20);
const NAMES: Record<MemberId, string> = { a: nameOf('a'), b: nameOf('b') };

function dayTitle(date: string, today: string) {
  const d = fromDateKey(date);
  const relative = date === today ? '今天' : '';
  return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAYS[d.getDay()]}${relative ? ' · ' + relative : ''}`;
}

/** 下载 / 分享 CSV：iPhone 上弹出系统分享（可以存到「文件」），电脑上直接下载 */
async function shareCsv(csv: string, filename: string) {
  if (Platform.OS !== 'web') {
    await Share.share({ title: filename, message: csv });
    return;
  }
  const file = typeof File !== 'undefined' ? new File([csv], filename, { type: 'text/csv' }) : null;
  const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
  if (file && nav.canShare?.({ files: [file] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
    await nav.share({ files: [file], title: filename });
    return;
  }
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

type Toast = { text: string; undo?: () => Promise<void> };

export default function LedgerScreen() {
  const insets = useSafeAreaInsets();
  const ledger = useLedger();
  const tasks = useTasks();
  const { addInventoryItem } = useKitchen();
  const { entries, settings, status, me, extrasReady } = ledger;
  const today = toDateKey(new Date());
  const [month, setMonth] = useState(monthOf(today));
  const [editor, setEditor] = useState<EntryDraft | null>(null);
  const [settle, setSettle] = useState<SettleDraft | null>(null);
  const [showCalc, setShowCalc] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [ai, setAi] = useState<null | 'text' | 'receipt'>(null);
  const [search, setSearch] = useState<{ tag: string | null } | null>(null);
  const [showYear, setShowYear] = useState(false);
  const [showRecurring, setShowRecurring] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [celebration, setCelebration] = useState<LedgerCelebrationData | null>(null);
  const closeCelebration = useCallback(() => setCelebration(null), []);
  /** 记完新账：等弹窗收起再放小动画 */
  const celebrate = useCallback((data: LedgerCelebrationData) => {
    setTimeout(() => setCelebration(data), 260);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.undo ? 5000 : 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const monthEntries = useMemo(() => entries.filter((e) => monthOf(e.date) === month), [entries, month]);
  const groups = useMemo(() => groupByDay(monthEntries), [monthEntries]);
  const summary = useMemo(() => summarize(monthEntries, settings), [monthEntries, settings]);
  const prevSummary = useMemo(() => summarize(entries.filter((e) => monthOf(e.date) === shiftMonth(month, -1)), settings), [entries, month, settings]);
  const daily = useMemo(() => dailyTotals(entries, month, settings), [entries, month, settings]);
  const trend = useMemo(() => monthlyTotals(entries, month, 6, settings), [entries, month, settings]);
  const balance = useMemo(() => aaBalance(entries, settings, `${month}-31`), [entries, month, settings]);
  const owed = balanceToSettle(balance);
  const budgets = useMemo(() => categoryBudgetStatus(summary.byCategory, settings.categoryBudgets), [settings.categoryBudgets, summary.byCategory]);
  const pending = useMemo(() => entries.filter((e) => e.pending).sort((a, b) => a.date.localeCompare(b.date)), [entries]);
  const tags = useMemo(() => allTags(entries), [entries]);
  const topics = useMemo(() => tags.slice(0, 4).map((t) => tagSummary(entries, t, settings)), [entries, settings, tags]);
  const picked = useMemo(() => monthEntries.filter((e) => selected.has(e.id)), [monthEntries, selected]);
  const pickedSummary = useMemo(() => summarize(picked, settings), [picked, settings]);
  const hasSamples = entries.some((e) => e.sample);
  const base = settings.base;
  const change = monthChange(summary.out, prevSummary.out);
  const rising = biggestCategoryIncrease(summary.byCategory, prevSummary.byCategory);
  const hasTrend = trend.some((m) => m.out > 0);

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

  function openEntry(entry: LedgerEntry) {
    if (entry.type === 'settle') setSettle(settleDraftFrom(entry));
    else setEditor(draftFromEntry(entry));
  }

  function onRowPress(entry: LedgerEntry) {
    if (selecting) toggle(entry.id);
    else openEntry(entry);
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

  function failMessage(error: unknown) {
    return error instanceof Error && error.message === 'ledger-extras-not-installed'
      ? '这个功能需要先升级数据库（见顶部提示）。'
      : '没同步成功，检查网络后再试。';
  }

  async function saveFromEditor(input: EntryInput, newCategory: boolean) {
    await ledger.saveEntry(input);
    if (!input.id) {
      celebrate({ type: input.type, amount: formatMoney(input.amount, input.currency), title: input.note || input.category, emoji: categoryEmoji(input.category) });
    }
    if (newCategory) {
      const list = settings.customCategories[input.type === 'in' ? 'in' : 'out'];
      if (!list.includes(input.category)) {
        await ledger.saveSettings({ customCategories: { ...settings.customCategories, [input.type === 'in' ? 'in' : 'out']: [...list, input.category] } });
      }
    }
    setEditor(null);
    setMonth(monthOf(input.date));
  }

  async function saveTemplate(input: EntryInput) {
    const template: LedgerTemplate = {
      id: newId(), type: input.type === 'in' ? 'in' : 'out', amount: input.amount, currency: input.currency,
      category: input.category, note: input.note, split: input.split,
    };
    await ledger.saveSettings({ templates: [...settings.templates, template].slice(-20) });
  }

  async function recordTemplate(t: LedgerTemplate) {
    const id = newId();
    try {
      await ledger.saveEntry({ id, type: t.type, amount: t.amount, currency: t.currency, category: t.category, note: t.note, date: today, by: me, split: t.type === 'out' && t.split, ratio: null });
      setMonth(monthOf(today));
      setToast({ text: `已记 ${t.note || t.category} ${formatMoney(t.amount, t.currency)}`, undo: () => ledger.deleteEntries([id]) });
    } catch (error) {
      setToast({ text: failMessage(error) });
    }
  }

  async function markReceived(entry: LedgerEntry) {
    try {
      await ledger.saveEntry({ ...entry, pending: false });
      setToast({ text: `「${entry.note || entry.category}」已收回`, undo: () => ledger.saveEntry({ ...entry, pending: true }) });
    } catch (error) {
      setToast({ text: failMessage(error) });
    }
  }

  async function exportCsv() {
    if (entries.length === 0) {
      setToast({ text: '还没有账可以导出' });
      return;
    }
    try {
      await shareCsv(toCsv(entries, settings, NAMES), `LifeOS-记账-${today}.csv`);
    } catch {
      // 用户取消分享时也会走到这里，不用提示
    }
  }

  /** 固定开销 → 「提醒」里的每月提醒（每月那天 9:00，提前一天提醒） */
  async function upsertReminder(item: RecurringItem) {
    const id = item.reminderId ?? newId();
    const title = `${item.type === 'in' ? '收' : '交'}${item.note || item.category} ${formatMoney(item.amount, item.currency)}`.slice(0, 80);
    await tasks.saveReminder({
      id, kind: 'task', title, emoji: item.type === 'in' ? '💰' : '💸', notes: '固定开销（记账里设置的，账会自动记）', subtasks: [],
      dueDate: nextRecurringDate(item), dueTime: '09:00', repeat: 'monthly', assignee: item.by,
      remindBefore: tasks.schedulesReady ? 1440 : 0,
    });
    return id;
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
    : status === 'error' ? '读取云端账本失败，显示的是上次的缓存。'
      : !extrasReady ? '记账有新功能（标签、待报销、AA 结清、固定开销、常用模板、分类预算）需要升级数据库：在 Supabase 的 SQL Editor 里执行 supabase/migrations/20261223000000_ledger_extras.sql。其他功能照常可用。' : null;

  return (
    <View style={styles.root}>
      <AppScreen
        eyebrow="收支"
        title="记账"
        subtitle="两个人的账放一起，AA 自动结算。"
        bottomSpace={selecting ? 150 : 0}
        action={(
          <View style={styles.headerActions}>
            <Pressable accessibilityRole="button" accessibilityLabel="搜索账目" onPress={() => setSearch({ tag: null })} style={({ pressed }) => [styles.headerSecondary, pressed && styles.pressed]}>
              <Ionicons name="search" size={20} color={Colors.light.primary} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="智能记账" onPress={() => setAi('text')} style={({ pressed }) => [styles.headerSecondary, pressed && styles.pressed]}>
              <Ionicons name="sparkles" size={20} color={Colors.light.primary} />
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
        <GradientSurface style={styles.heroCard}>
          <View style={styles.heroCopy}>
            <Text style={styles.heroEyebrow}>{monthLabel(month)}概览</Text>
            <Text style={[styles.heroTitle, DisplayText]}>
              {settings.budget > 0
                ? (budgetPercent > 1 ? `超出预算 ${formatMoney(summary.out - settings.budget, base)}` : `预算还剩 ${formatMoney(settings.budget - summary.out, base)}`)
                : monthEntries.length > 0 ? `这个月记了 ${monthEntries.length} 笔` : '这个月还没有账'}
            </Text>
            {settings.budget > 0 ? (
              <View style={styles.heroTrack}>
                <View style={[styles.heroFill, { width: `${Math.min(100, Math.round(budgetPercent * 100))}%` }]} />
              </View>
            ) : null}
          </View>
          <View style={styles.heroStats}>
            <View style={styles.heroStat}>
              <Text style={[styles.heroNumber, { fontSize: heroSize(formatMoney(summary.out, base)) }]} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(summary.out, base)}</Text>
              <Text style={styles.heroLabel}>支出</Text>
            </View>
            <View style={styles.heroDivider} />
            <View style={styles.heroStat}>
              <Text style={[styles.heroNumber, { fontSize: heroSize(formatMoney(summary.in, base)) }]} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(summary.in, base)}</Text>
              <Text style={styles.heroLabel}>收入</Text>
            </View>
            <View style={styles.heroDivider} />
            <View style={styles.heroStat}>
              <Text style={[styles.heroNumber, { fontSize: heroSize(formatMoney(summary.net, base, { sign: true })) }]} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(summary.net, base, { sign: true })}</Text>
              <Text style={styles.heroLabel}>结余</Text>
            </View>
          </View>
          {change !== null ? (
            <View style={styles.heroCompare}>
              <Ionicons name={change > 0 ? 'trending-up' : 'trending-down'} size={16} color="#FFFFFF" />
              <Text style={styles.heroCompareText}>
                {Math.abs(change) < 0.005 ? '支出和上个月差不多' : `支出比上个月${change > 0 ? '多' : '少'} ${Math.round(Math.abs(change) * 100)}%（上月 ${formatMoney(prevSummary.out, base)}）`}
              </Text>
            </View>
          ) : null}
        </GradientSurface>

        {settings.templates.length > 0 ? (
          <View style={styles.templates}>
            <Text style={styles.templatesLabel}>一键记</Text>
            <View style={styles.templateChips}>
              {settings.templates.map((t) => (
                <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={`一键记 ${t.note || t.category} ${formatMoney(t.amount, t.currency)}`} onPress={() => void recordTemplate(t)} style={({ pressed }) => [styles.templateChip, pressed && styles.pressed]}>
                  <Text style={styles.templateName} numberOfLines={1}>{t.note || t.category}</Text>
                  <Text style={styles.templateAmount}>{formatMoney(t.amount, t.currency)}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {summary.shared > 0 || owed || entries.some((e) => e.type === 'settle') ? (
          <View style={styles.settleCard}>
            <Text style={styles.settleTitle}>AA 结算</Text>
            <Text style={styles.settleResult}>
              {owed ? `${nameOf(owed.from)} 还要转给 ${nameOf(owed.to)} ${formatMoney(owed.amount, base)}` : '已经平了，不用转账 🎉'}
            </Text>
            <Text style={styles.hint}>
              {`累计到${monthLabel(month)}（包括之前没结的）。`}
              {summary.shared > 0 ? `本月共同开销 ${formatMoney(summary.shared, base)}：${nameOf('a')}付了 ${formatMoney(summary.paid.a, base)}，${nameOf('b')}付了 ${formatMoney(summary.paid.b, base)}。` : ''}
            </Text>
            {owed ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setSettle({ from: owed.from, amountText: String(owed.amount), currency: base, date: monthOf(today) === month ? today : `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate()).padStart(2, '0')}`, note: '' })}
                style={({ pressed }) => [styles.settleButton, pressed && styles.pressed]}>
                <Ionicons name="swap-horizontal" size={18} color="#FFFFFF" />
                <Text style={styles.settleButtonText}>记一笔结清</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {pending.length > 0 ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={[styles.cardTitle, DisplayText]}>等钱回来</Text>
              <Text style={styles.hint}>{`${pending.length} 笔 · ${formatMoney(pending.reduce((sum, e) => sum + inBase(e, settings), 0), base)}`}</Text>
            </View>
            {pending.map((e) => (
              <View key={e.id} style={styles.pendingRow}>
                <Pressable accessibilityRole="button" onPress={() => openEntry(e)} style={styles.pendingBody}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{e.note || e.category}</Text>
                  <Text style={styles.rowMeta}>{`${dayTitle(e.date, today)} · ${nameOf(e.by)}付的`}</Text>
                </Pressable>
                <Text style={styles.rowValue}>{formatMoney(inBase(e, settings), base)}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`${e.note || e.category} 已收回`} onPress={() => void markReceived(e)} style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}>
                  <Text style={styles.smallButtonText}>收到了</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}

        {budgets.length > 0 ? (
          <View style={styles.card}>
            <Text style={[styles.cardTitle, DisplayText]}>分类预算</Text>
            {budgets.map((b) => (
              <View key={b.name} style={styles.budgetRow}>
                <View style={styles.budgetTop}>
                  <Text style={styles.budgetName}>{b.name}</Text>
                  <Text style={[styles.budgetValue, b.level === 'warn' && styles.warnText, b.level === 'over' && styles.overText]}>
                    {`${formatMoney(b.spent, base)} / ${formatMoney(b.budget, base)}${b.level === 'over' ? ' · 超了' : ''}`}
                  </Text>
                </View>
                <View style={styles.budgetTrack}>
                  <View style={[styles.budgetFill, b.level === 'warn' && styles.budgetWarn, b.level === 'over' && styles.budgetOver, { width: `${Math.min(100, Math.round(b.ratio * 100))}%` }]} />
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {summary.out > 0 ? (
          <ChartCard
            title="花在哪了"
            footer={rising && change !== null ? <Text style={styles.hint}>{`📈 ${rising.name}比上个月多花了 ${formatMoney(rising.delta, base)}`}</Text> : null}>
            <CategoryDonut byCategory={summary.byCategory} total={summary.out} currency={base} />
          </ChartCard>
        ) : null}
        {summary.out > 0 ? (
          <ChartCard title="每天花多少">
            <DailyBars totals={daily} month={month} todayDay={monthOf(today) === month ? Number(today.slice(8, 10)) : null} currency={base} />
          </ChartCard>
        ) : null}
        {hasTrend ? (
          <ChartCard title="近 6 个月">
            <MonthBars months={trend} selected={month} currency={base} onSelect={(m) => { setMonth(m); exitSelect(); }} />
          </ChartCard>
        ) : null}

        <View style={styles.toolGrid}>
          {([
            ['camera-outline', '拍小票', () => setAi('receipt')],
            ['calculator-outline', '计算器', () => setShowCalc(true)],
            ['repeat', '固定开销', () => setShowRecurring(true)],
            ['stats-chart-outline', '年度总结', () => setShowYear(true)],
            ['download-outline', '导出 CSV', () => void exportCsv()],
            ['settings-outline', '币种 · 预算', () => setShowSettings(true)],
          ] as const).map(([icon, label, onPress]) => (
            <Pressable key={label} accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.tool, pressed && styles.pressed]}>
              <Ionicons name={icon} size={20} color={Colors.light.primary} />
              <Text style={styles.toolText} numberOfLines={1}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {topics.length > 0 ? (
          <View style={styles.section}>
            <SectionHeader title="专题" detail="按标签汇总，跨月也算在一起" />
            <View style={styles.topicGrid}>
              {topics.map((t) => (
                <Pressable key={t.tag} accessibilityRole="button" onPress={() => setSearch({ tag: t.tag })} style={({ pressed }) => [styles.topic, pressed && styles.pressed]}>
                  <Text style={styles.topicTag} numberOfLines={1}>{`#${t.tag}`}</Text>
                  <Text style={styles.topicValue} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(t.out, base)}</Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>{`${t.count} 笔 · ${nameOf('a')} ${formatMoney(t.paid.a, base)} / ${nameOf('b')} ${formatMoney(t.paid.b, base)}`}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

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
                    const isSettle = entry.type === 'settle';
                    const recorder = entry.auto ? '自动记' : entry.createdBy ? `${nameOf(entry.createdBy)}记` : '';
                    const meta = isSettle
                      ? [`${nameOf(entry.by)} → ${nameOf(entry.by === 'a' ? 'b' : 'a')}`, recorder]
                      : [
                        entry.category,
                        `${nameOf(entry.by)}${entry.type === 'in' ? '收' : '付'}`,
                        entry.type === 'out' && entry.split ? ratioLabel(entry) : '',
                        recorder + (entry.ai ? '（AI）' : ''),
                        ...entry.tags.map((t) => `#${t}`),
                      ];
                    return (
                      <Pressable
                        key={entry.id}
                        accessibilityRole="button"
                        accessibilityLabel={`${entry.category} ${entry.note} ${formatOriginal(entry.amount, entry.currency)}${recorder ? '，' + recorder : ''}`}
                        accessibilityState={{ selected: on }}
                        delayLongPress={380}
                        onPress={() => onRowPress(entry)}
                        onLongPress={() => onRowLongPress(entry)}
                        style={({ pressed }) => [styles.row, index > 0 && styles.rowBorder, on && styles.rowOn, pressed && styles.pressed]}>
                        {selecting ? (
                          <View style={[styles.check, on && styles.checkOn]}>{on ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}</View>
                        ) : (
                          <View style={[styles.badge, entry.type === 'in' && styles.badgeIn, isSettle && styles.badgeSettle]}>
                            <Text style={styles.badgeText}>{isSettle ? '🤝' : entry.auto ? '🔁' : entry.category.slice(0, 1)}</Text>
                          </View>
                        )}
                        <View style={styles.rowBody}>
                          <View style={styles.rowTitleLine}>
                            <Text style={[styles.rowTitle, styles.rowTitleText]} numberOfLines={1}>{isSettle ? (entry.note || 'AA 结清') : (entry.note || entry.category)}</Text>
                            {entry.pending ? <Text style={styles.pendingBadge}>待报销</Text> : null}
                          </View>
                          <Text style={styles.rowMeta} numberOfLines={1}>{meta.filter(Boolean).join(' · ')}</Text>
                        </View>
                        <View style={styles.rowAmount}>
                          <Text style={[styles.rowValue, entry.type === 'in' && styles.incomeText, isSettle && styles.settleText]}>
                            {entry.type === 'in' ? '+' : entry.type === 'out' ? '−' : ''}{formatMoney(inBase(entry, settings), base)}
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
          knownTags={tags}
          extrasReady={extrasReady}
          onClose={() => setEditor(null)}
          onSave={saveFromEditor}
          onSaveTemplate={saveTemplate}
          onDelete={async (id) => {
            await ledger.deleteEntries([id]);
            setEditor(null);
          }}
        />
      ) : null}
      {settle ? (
        <SettleSheet
          visible
          initial={settle}
          settings={settings}
          today={today}
          extrasReady={extrasReady}
          onClose={() => setSettle(null)}
          onSave={async (input) => {
            await ledger.saveEntry(input);
            setSettle(null);
            if (!input.id) celebrate({ type: 'settle', amount: formatMoney(input.amount, input.currency), title: '结清', emoji: '🤝' });
            else setToast({ text: '已保存' });
          }}
          onDelete={async (id) => {
            await ledger.deleteEntries([id]);
            setSettle(null);
          }}
        />
      ) : null}
      <BillCalculator
        visible={showCalc}
        settings={settings}
        onClose={() => setShowCalc(false)}
        onRecord={(total, currency) => {
          setShowCalc(false);
          setEditor({ ...blankDraft(settings, today, me), amountText: String(total), currency, category: '餐饮' });
        }}
      />
      <SettingsSheet
        visible={showSettings}
        settings={settings}
        hasSamples={hasSamples}
        extrasReady={extrasReady}
        onClose={() => setShowSettings(false)}
        onSave={ledger.saveSettings}
        onLoadSamples={() => ledger.addEntries(sampleEntries(today), { sample: true })}
        onClearSamples={ledger.clearSamples}
      />
      <RecurringSheet
        visible={showRecurring}
        settings={settings}
        today={today}
        me={me}
        extrasReady={extrasReady}
        onClose={() => setShowRecurring(false)}
        onSave={(recurring) => ledger.saveSettings({ recurring })}
        onUpsertReminder={upsertReminder}
        onDeleteReminder={(id) => tasks.deleteReminder(id)}
      />
      <SearchSheet
        visible={search !== null}
        entries={entries}
        settings={settings}
        today={today}
        initialTag={search?.tag ?? null}
        onClose={() => setSearch(null)}
        onOpen={openEntry}
      />
      <YearSheet visible={showYear} entries={entries} settings={settings} initialYear={Number(month.slice(0, 4))} onClose={() => setShowYear(false)} />
      <AiSheet
        visible={ai !== null}
        receiptMode={ai === 'receipt'}
        settings={settings}
        today={today}
        me={me}
        onClose={() => setAi(null)}
        onAdd={async (list, newCategories) => {
          await ledger.addEntries(list, { newCategories });
          if (list[0]) setMonth(monthOf(list[0].date));
          if (list.length > 0) {
            const first = list[0];
            const allIncome = list.every((e) => e.type === 'in');
            const total = list.reduce((sum, e) => sum + inBase(e, settings), 0);
            celebrate(list.length === 1
              ? { type: first.type, amount: formatMoney(first.amount, first.currency), title: first.note || first.category, emoji: categoryEmoji(first.category) }
              : { type: allIncome ? 'in' : 'out', amount: formatMoney(total, base), title: `${list.length} 笔`, emoji: '🧾' });
          }
        }}
        onAddInventory={(items) => {
          items.forEach((item) => addInventoryItem({
            name: item.name,
            emoji: item.emoji,
            quantity: item.quantity,
            unit: item.unit,
            storage: item.storage,
            library: item.library,
            purchaseDate: today,
            expiryDate: addDays(today, Math.max(1, Math.round(item.shelfDays))),
            volumeMlPerUnit: item.library === '饮料' && item.unit === '瓶' ? 500 : undefined,
          }));
          setToast({ text: `已把 ${items.length} 样加进库存` });
        }}
      />
      {celebration ? <LedgerCelebration data={celebration} onComplete={closeCelebration} /> : null}
      {toast ? (
        <View style={[styles.toast, { bottom: Math.max(insets.bottom, 8) + 84 }]}>
          <Text style={styles.toastText} numberOfLines={2}>{toast.text}</Text>
          {toast.undo ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const undo = toast.undo;
                setToast(null);
                void undo?.().catch(() => setToast({ text: '撤销失败，再试一次' }));
              }}>
              <Text style={styles.toastAction}>撤销</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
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
  heroCard: { gap: 20, padding: 20, borderRadius: 30, boxShadow: Shadows.glow },
  heroCopy: { gap: 6 },
  heroEyebrow: { color: '#CDE5D6', fontSize: 12, fontWeight: '600', letterSpacing: 0.6 },
  heroTitle: { color: '#FFFFFF', fontSize: 26, lineHeight: 34 },
  heroTrack: { height: 8, marginTop: 6, borderRadius: 4, backgroundColor: '#FFFFFF33', overflow: 'hidden' },
  heroFill: { height: 8, borderRadius: 4, backgroundColor: '#FFFFFF' },
  heroStats: { flexDirection: 'row', alignItems: 'center' },
  heroStat: { flex: 1, minWidth: 0, gap: 2 },
  heroDivider: { width: 1, height: 34, marginHorizontal: 12, backgroundColor: '#FFFFFF33' },
  heroNumber: { color: '#FFFFFF', fontSize: 20, fontWeight: '600' },
  heroLabel: { color: '#D6E9DD', fontSize: 12, fontWeight: '500' },
  incomeText: { color: Colors.light.primary },
  negativeText: { color: Colors.light.danger },
  hint: { color: Colors.light.textSecondary, fontSize: 13, lineHeight: 18 },
  settleCard: { gap: 6, padding: 16, borderRadius: 20, backgroundColor: Colors.light.primarySoft },
  settleTitle: { color: Colors.light.primary, fontSize: 13, fontWeight: '700' },
  settleResult: { color: Colors.light.text, fontSize: 17, fontWeight: '600' },
  heroCompare: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#FFFFFF22' },
  heroCompareText: { flex: 1, color: '#E4F1E8', fontSize: 13 },
  templates: { gap: 8 },
  templatesLabel: { paddingHorizontal: 4, color: Colors.light.textSecondary, fontSize: 13, fontWeight: '600' },
  templateChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  templateChip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 22, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border, boxShadow: Shadows.card },
  templateName: { maxWidth: 120, color: Colors.light.text, fontSize: 14, fontWeight: '500' },
  templateAmount: { color: Colors.light.primary, fontSize: 14, fontWeight: '700' },
  settleButton: { alignSelf: 'flex-start', minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, paddingHorizontal: 14, borderRadius: 20, backgroundColor: Colors.light.primary },
  settleButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  card: { gap: 12, padding: 18, borderRadius: 24, backgroundColor: Colors.light.surface, boxShadow: Shadows.card },
  cardHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  cardTitle: { color: Colors.light.text, fontSize: 19 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pendingBody: { flex: 1, minWidth: 0, gap: 2 },
  smallButton: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 17, backgroundColor: Colors.light.primarySoft },
  smallButtonText: { color: Colors.light.primary, fontSize: 13, fontWeight: '600' },
  budgetRow: { gap: 6 },
  budgetTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  budgetName: { color: Colors.light.text, fontSize: 15, fontWeight: '500' },
  budgetValue: { color: Colors.light.textSecondary, fontSize: 13 },
  warnText: { color: '#C27A1A' },
  overText: { color: Colors.light.danger, fontWeight: '600' },
  budgetTrack: { height: 8, borderRadius: 4, backgroundColor: Colors.light.backgroundElement, overflow: 'hidden' },
  budgetFill: { height: 8, borderRadius: 4, backgroundColor: Colors.light.primary },
  budgetWarn: { backgroundColor: '#E8B04A' },
  budgetOver: { backgroundColor: Colors.light.danger },
  toolGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  topicGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  topic: { flexBasis: '47%', flexGrow: 1, gap: 4, padding: 14, borderRadius: 20, backgroundColor: Colors.light.surface, boxShadow: Shadows.card },
  topicTag: { color: Colors.light.primary, fontSize: 14, fontWeight: '700' },
  topicValue: { color: Colors.light.text, fontSize: 20, fontWeight: '700' },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowTitleText: { flexShrink: 1 },
  pendingBadge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, overflow: 'hidden', backgroundColor: Colors.light.warningSoft, color: Colors.light.warning, fontSize: 11, fontWeight: '600' },
  badgeSettle: { backgroundColor: Colors.light.backgroundElement },
  settleText: { color: Colors.light.textSecondary },
  toast: { position: 'absolute', left: 16, right: 16, maxWidth: 520, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 14, borderRadius: 18, backgroundColor: '#1E2420', boxShadow: '0 10px 30px rgba(0, 0, 0, 0.22)' },
  toastText: { flex: 1, color: '#FFFFFF', fontSize: 14, fontWeight: '500' },
  toastAction: { color: '#9FD9B6', fontSize: 14, fontWeight: '700' },
  tool: { flexBasis: '30%', flexGrow: 1, minHeight: 68, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8, borderRadius: 18, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border },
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
