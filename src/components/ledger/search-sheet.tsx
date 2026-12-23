import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Chip, Field, ledgerStyles, LedgerSheet } from '@/components/ledger/ledger-ui';
import { KITCHEN_MEMBERS } from '@/constants/members';
import { Colors } from '@/constants/theme';
import {
  allTags,
  categoriesOf,
  EMPTY_QUERY,
  evalExpr,
  formatMoney,
  inBase,
  searchEntries,
  summarize,
  type LedgerEntry,
  type LedgerQuery,
  type LedgerSettings,
  type LedgerType,
  type MemberId,
} from '@/data/ledger';
import { addDays, fromDateKey } from '@/data/reminders';

const nameOf = (id: MemberId) => KITCHEN_MEMBERS.find((m) => m.id === id)?.name ?? id;
type Range = 'all' | 'year' | '90' | '30';
const RANGES: { id: Range; label: string }[] = [
  { id: 'all', label: '全部' }, { id: 'year', label: '今年' }, { id: '90', label: '近 3 个月' }, { id: '30', label: '近 30 天' },
];

function rangeFrom(range: Range, today: string) {
  if (range === 'year') return `${today.slice(0, 4)}-01-01`;
  if (range === '90') return addDays(today, -89);
  if (range === '30') return addDays(today, -29);
  return null;
}

const shortDate = (date: string, today: string) => {
  const d = fromDateKey(date);
  return date.slice(0, 4) === today.slice(0, 4) ? `${d.getMonth() + 1}月${d.getDate()}日` : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
};

/**
 * 搜索账目：关键字 + 类型 / 分类 / 谁付的 / 谁记的 / 标签 / 待报销 / 金额 / 时间范围，可以跨月。
 * 选一个标签就是「专题账本」：这次旅行一共花了多少、各自付了多少。
 */
export function SearchSheet({
  visible, entries, settings, today, initialTag, onClose, onOpen,
}: {
  visible: boolean;
  entries: readonly LedgerEntry[];
  settings: LedgerSettings;
  today: string;
  /** 从「专题」点进来时预先选好的标签 */
  initialTag?: string | null;
  onClose: () => void;
  onOpen: (entry: LedgerEntry) => void;
}) {
  const [query, setQuery] = useState<LedgerQuery>(EMPTY_QUERY);
  const [range, setRange] = useState<Range>('all');
  const [minText, setMinText] = useState('');
  const [maxText, setMaxText] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setQuery({ ...EMPTY_QUERY, tag: initialTag ?? null });
    setRange('all');
    setMinText('');
    setMaxText('');
    setShowFilters(false);
  }, [initialTag, visible]);

  const tags = useMemo(() => allTags(entries), [entries]);
  const categories = useMemo(() => {
    const used = new Set(entries.map((e) => e.category));
    return [...new Set([...categoriesOf('out', settings), ...categoriesOf('in', settings)])].filter((c) => used.has(c));
  }, [entries, settings]);

  const effective = useMemo<LedgerQuery>(() => {
    const min = minText.trim() ? evalExpr(minText) : null;
    const max = maxText.trim() ? evalExpr(maxText) : null;
    return { ...query, from: rangeFrom(range, today), min, max };
  }, [maxText, minText, query, range, today]);

  const results = useMemo(() => {
    const list = searchEntries(entries, effective, settings);
    return [...list].sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)));
  }, [effective, entries, settings]);
  const summary = useMemo(() => summarize(results, settings), [results, settings]);
  const active = JSON.stringify({ ...effective, from: null }) !== JSON.stringify({ ...EMPTY_QUERY }) || range !== 'all';
  const set = (patch: Partial<LedgerQuery>) => setQuery((current) => ({ ...current, ...patch }));
  const toggleIn = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const base = settings.base;
  const dates = results.map((e) => e.date).sort();

  return (
    <LedgerSheet visible={visible} title={query.tag ? `#${query.tag}` : '搜索账目'} onClose={onClose}>
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={Colors.light.textSecondary} />
        <TextInput
          value={query.text}
          onChangeText={(text) => set({ text })}
          placeholder="搜备注、分类、标签、金额…"
          placeholderTextColor={Colors.light.textSecondary}
          accessibilityLabel="搜索关键字"
          autoFocus={!initialTag}
          returnKeyType="search"
          style={styles.searchInput}
        />
        {query.text ? (
          <Pressable accessibilityRole="button" accessibilityLabel="清除关键字" hitSlop={8} onPress={() => set({ text: '' })}>
            <Ionicons name="close-circle" size={18} color={Colors.light.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      <View style={ledgerStyles.row}>
        <Chip label={showFilters ? '收起筛选' : '筛选'} on={showFilters} onPress={() => setShowFilters((v) => !v)} />
        {active ? <Chip label="清空条件" onPress={() => { setQuery(EMPTY_QUERY); setRange('all'); setMinText(''); setMaxText(''); }} /> : null}
      </View>

      {showFilters ? (
        <Card>
          <Field label="时间">
            <View style={styles.chips}>{RANGES.map((r) => <Chip key={r.id} label={r.label} on={range === r.id} onPress={() => setRange(r.id)} />)}</View>
          </Field>
          <Field label="类型">
            <View style={styles.chips}>
              {([['out', '支出'], ['in', '收入'], ['settle', '结清']] as [LedgerType, string][]).map(([id, label]) => (
                <Chip key={id} label={label} on={query.types.includes(id)} onPress={() => set({ types: toggleIn(query.types, id) })} />
              ))}
              <Chip label="待报销" on={query.pendingOnly} onPress={() => set({ pendingOnly: !query.pendingOnly })} />
            </View>
          </Field>
          {categories.length > 0 ? (
            <Field label="分类">
              <View style={styles.chips}>{categories.map((c) => <Chip key={c} label={c} on={query.categories.includes(c)} onPress={() => set({ categories: toggleIn(query.categories, c) })} />)}</View>
            </Field>
          ) : null}
          <Field label="谁付的 / 谁记的">
            <View style={styles.chips}>
              {KITCHEN_MEMBERS.map((m) => <Chip key={`by-${m.id}`} label={`${m.name}付的`} on={query.by === m.id} onPress={() => set({ by: query.by === m.id ? null : m.id })} />)}
              {KITCHEN_MEMBERS.map((m) => <Chip key={`cb-${m.id}`} label={`${m.name}记的`} on={query.createdBy === m.id} onPress={() => set({ createdBy: query.createdBy === m.id ? null : m.id })} />)}
            </View>
          </Field>
          {tags.length > 0 ? (
            <Field label="标签">
              <View style={styles.chips}>{tags.map((t) => <Chip key={t} label={`#${t}`} on={query.tag === t} onPress={() => set({ tag: query.tag === t ? null : t })} />)}</View>
            </Field>
          ) : null}
          <Field label={`金额范围（折合 ${base}）`}>
            <View style={ledgerStyles.row}>
              <TextInput value={minText} onChangeText={setMinText} placeholder="最少" placeholderTextColor={Colors.light.textSecondary} inputMode="decimal" keyboardType="numbers-and-punctuation" accessibilityLabel="最少金额" style={[ledgerStyles.input, ledgerStyles.flex]} />
              <Text style={ledgerStyles.hint}>—</Text>
              <TextInput value={maxText} onChangeText={setMaxText} placeholder="最多" placeholderTextColor={Colors.light.textSecondary} inputMode="decimal" keyboardType="numbers-and-punctuation" accessibilityLabel="最多金额" style={[ledgerStyles.input, ledgerStyles.flex]} />
            </View>
          </Field>
        </Card>
      ) : null}

      <View style={styles.summary}>
        <Text style={styles.summaryTitle}>{`找到 ${results.length} 笔${dates.length ? ` · ${shortDate(dates[0], today)}–${shortDate(dates[dates.length - 1], today)}` : ''}`}</Text>
        {results.length > 0 ? (
          <Text style={styles.summaryLine}>
            {[summary.out > 0 ? `支出 ${formatMoney(summary.out, base)}` : '', summary.in > 0 ? `收入 ${formatMoney(summary.in, base)}` : ''].filter(Boolean).join(' · ') || '只有结清转账'}
          </Text>
        ) : null}
        {summary.out > 0 ? (
          <Text style={ledgerStyles.hint}>{`${nameOf('a')}付了 ${formatMoney(summary.paid.a, base)} · ${nameOf('b')}付了 ${formatMoney(summary.paid.b, base)}`}</Text>
        ) : null}
      </View>

      {results.length > 0 ? (
        <View style={styles.list}>
          {results.slice(0, 200).map((e, index) => (
            <Pressable key={e.id} accessibilityRole="button" onPress={() => onOpen(e)} style={({ pressed }) => [styles.row, index > 0 && styles.rowBorder, pressed && styles.pressed]}>
              <View style={ledgerStyles.flex}>
                <Text style={styles.rowTitle} numberOfLines={1}>{e.type === 'settle' ? `🤝 ${e.note}` : (e.note || e.category)}</Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {`${shortDate(e.date, today)} · ${e.category} · ${nameOf(e.by)}${e.tags.length ? ' · ' + e.tags.map((t) => '#' + t).join(' ') : ''}${e.pending ? ' · 待报销' : ''}`}
                </Text>
              </View>
              <Text style={[styles.rowValue, e.type === 'in' && styles.income, e.type === 'settle' && styles.settle]}>
                {e.type === 'in' ? '+' : e.type === 'out' ? '−' : ''}{formatMoney(inBase(e, settings), base)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={ledgerStyles.hint}>没有符合条件的账目。</Text>
      )}
      {results.length > 200 ? <Text style={ledgerStyles.hint}>只显示最近 200 笔，合计包含全部。</Text> : null}
    </LedgerSheet>
  );
}

const styles = StyleSheet.create({
  searchBox: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 16, backgroundColor: Colors.light.surface, borderWidth: 1, borderColor: Colors.light.border },
  searchInput: { flex: 1, minWidth: 0, minHeight: 48, outlineWidth: 0, color: Colors.light.text, fontSize: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  summary: { gap: 4, padding: 16, borderRadius: 20, backgroundColor: Colors.light.primarySoft },
  summaryTitle: { color: Colors.light.primary, fontSize: 13, fontWeight: '700' },
  summaryLine: { color: Colors.light.text, fontSize: 18, fontWeight: '600' },
  list: { borderRadius: 20, backgroundColor: Colors.light.surface, overflow: 'hidden', borderWidth: 1, borderColor: Colors.light.border },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.light.border },
  rowTitle: { color: Colors.light.text, fontSize: 15, fontWeight: '500' },
  rowMeta: { color: Colors.light.textSecondary, fontSize: 12 },
  rowValue: { color: Colors.light.text, fontSize: 15, fontWeight: '600' },
  income: { color: Colors.light.primary },
  settle: { color: Colors.light.textSecondary },
  pressed: { opacity: 0.75 },
});
