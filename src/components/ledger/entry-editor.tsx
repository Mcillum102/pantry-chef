import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Chip, Field, ledgerStyles, LedgerSheet, PrimaryButton, Segmented } from '@/components/ledger/ledger-ui';
import { DatePicker } from '@/components/reminders/date-picker';
import { Colors } from '@/constants/theme';
import { KITCHEN_MEMBERS } from '@/constants/members';
import type { EntryInput } from '@/context/ledger-context';
import {
  categoriesOf,
  convert,
  decimalsOf,
  evalExpr,
  formatMoney,
  isExpr,
  round,
  type LedgerEntry,
  type LedgerSettings,
  type LedgerType,
  type MemberId,
} from '@/data/ledger';
import { addDays, fromDateKey } from '@/data/reminders';

export type EntryDraft = {
  id?: string;
  type: LedgerType;
  amountText: string;
  currency: string;
  category: string;
  note: string;
  date: string;
  by: MemberId;
  split: boolean;
  /** 成员 a 承担的百分比，50 = 平分 */
  aPercent: number;
  ai?: boolean;
};

export function blankDraft(settings: LedgerSettings, today: string, me: MemberId): EntryDraft {
  return { type: 'out', amountText: '', currency: settings.base, category: '', note: '', date: today, by: me, split: true, aPercent: 50 };
}

export function draftFromEntry(entry: LedgerEntry): EntryDraft {
  return {
    id: entry.id,
    type: entry.type,
    amountText: String(entry.amount),
    currency: entry.currency,
    category: entry.category,
    note: entry.note,
    date: entry.date,
    by: entry.by,
    split: entry.split,
    aPercent: entry.ratio === null ? 50 : Math.round(entry.ratio * 100),
    ai: entry.ai,
  };
}

const RATIO_PRESETS = [50, 60, 70, 40, 30];
const dateLabel = (date: string) => {
  const d = fromDateKey(date);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
};

export function EntryEditor({
  visible, initial, settings, today, onClose, onSave, onDelete,
}: {
  visible: boolean;
  initial: EntryDraft;
  settings: LedgerSettings;
  today: string;
  onClose: () => void;
  onSave: (input: EntryInput, newCategory: boolean) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [pickingDate, setPickingDate] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [customRatio, setCustomRatio] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setDraft(initial);
    setPickingDate(false);
    setNewCategory('');
    setCustomRatio('');
    setConfirmDelete(false);
    setBusy(false);
    setError(null);
  }, [initial, visible]);

  const update = (patch: Partial<EntryDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const amount = useMemo(() => {
    const value = evalExpr(draft.amountText);
    return value !== null && value > 0 ? round(value, decimalsOf(draft.currency)) : null;
  }, [draft.amountText, draft.currency]);
  const categories = useMemo(() => {
    const list = categoriesOf(draft.type, settings);
    return draft.category && !list.includes(draft.category) ? [...list, draft.category] : list;
  }, [draft.category, draft.type, settings]);
  const editing = Boolean(draft.id);
  const names = { a: KITCHEN_MEMBERS[0].name, b: KITCHEN_MEMBERS[1].name };
  const canSave = amount !== null && !busy;

  function addCategory() {
    const name = newCategory.trim().slice(0, 8);
    if (!name) return;
    update({ category: name });
    setNewCategory('');
  }

  function setType(type: LedgerType) {
    // 换类型时，不属于新类型的分类清掉；收入没有 AA
    setDraft((current) => ({
      ...current,
      type,
      category: categoriesOf(type, settings).includes(current.category) ? current.category : '',
      split: type === 'out' ? current.split : false,
    }));
  }

  async function save() {
    if (amount === null) return;
    setBusy(true);
    setError(null);
    const category = (draft.category || '其他').trim().slice(0, 8);
    const isNew = !categoriesOf(draft.type, settings).includes(category);
    const ratio = draft.type === 'out' && draft.split && draft.aPercent !== 50 ? draft.aPercent / 100 : null;
    try {
      await onSave({
        id: draft.id,
        type: draft.type,
        amount,
        currency: draft.currency,
        category,
        note: draft.note.trim().slice(0, 40),
        date: draft.date,
        by: draft.by,
        split: draft.type === 'out' && draft.split,
        ratio,
        ai: draft.ai,
      }, isNew);
    } catch {
      setError('没保存成功，检查一下网络再试。');
      setBusy(false);
    }
  }

  async function remove() {
    if (!draft.id || !onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    try {
      await onDelete(draft.id);
    } catch {
      setError('删除失败，再试一次。');
      setBusy(false);
    }
  }

  const baseHint = amount !== null && draft.currency !== settings.base
    ? `≈ ${formatMoney(convert(amount, draft.currency, settings.base, settings.rates), settings.base)}`
    : null;
  const bPercent = 100 - draft.aPercent;

  return (
    <LedgerSheet
      visible={visible}
      title={editing ? '编辑账目' : '记一笔'}
      onClose={onClose}
      right={editing && onDelete ? (
        <Pressable accessibilityRole="button" accessibilityLabel="删除" onPress={remove} style={[styles.deleteButton, confirmDelete && styles.deleteConfirm]}>
          <Ionicons name="trash-outline" size={18} color={confirmDelete ? '#FFFFFF' : Colors.light.danger} />
          {confirmDelete ? <Text style={styles.deleteConfirmText}>确认删除</Text> : null}
        </Pressable>
      ) : undefined}
      footer={<PrimaryButton label={editing ? '保存' : '记下'} onPress={() => void save()} disabled={!canSave} busy={busy} />}>
      <Segmented value={draft.type} onChange={setType} options={[{ id: 'out', label: '支出' }, { id: 'in', label: '收入' }]} />

      <Card>
        <Field label="金额（可以直接写算式，比如 45.5+12*2）">
          <TextInput
            value={draft.amountText}
            onChangeText={(amountText) => update({ amountText })}
            placeholder="0.00"
            placeholderTextColor={Colors.light.textSecondary}
            keyboardType="numbers-and-punctuation"
            inputMode="decimal"
            accessibilityLabel="金额"
            style={[ledgerStyles.input, styles.amountInput]}
          />
          {amount !== null && (isExpr(draft.amountText) || baseHint) ? (
            <Text style={ledgerStyles.hint}>
              {isExpr(draft.amountText) ? `= ${amount}` : ''}{isExpr(draft.amountText) && baseHint ? '　' : ''}{baseHint ?? ''}
            </Text>
          ) : null}
          {draft.amountText && amount === null ? <Text style={ledgerStyles.error}>算不出来，检查一下算式。</Text> : null}
        </Field>
        <Field label="币种">
          <View style={styles.chips}>
            {Object.keys(settings.rates).map((code) => (
              <Chip key={code} label={code} on={draft.currency === code} onPress={() => update({ currency: code })} />
            ))}
          </View>
        </Field>
      </Card>

      <Card>
        <Field label="分类">
          <View style={styles.chips}>
            {categories.map((name) => (
              <Chip key={name} label={name} on={draft.category === name} onPress={() => update({ category: name })} />
            ))}
          </View>
          <View style={ledgerStyles.row}>
            <TextInput
              value={newCategory}
              onChangeText={setNewCategory}
              onSubmitEditing={addCategory}
              maxLength={8}
              placeholder="新分类（最多 8 个字）"
              placeholderTextColor={Colors.light.textSecondary}
              style={[ledgerStyles.input, ledgerStyles.flex]}
            />
            <Chip label="添加" onPress={addCategory} />
          </View>
        </Field>
        <Field label="备注">
          <TextInput
            value={draft.note}
            onChangeText={(note) => update({ note })}
            maxLength={40}
            placeholder="比如 晚饭、打车"
            placeholderTextColor={Colors.light.textSecondary}
            style={ledgerStyles.input}
          />
        </Field>
      </Card>

      <Card>
        <Field label="日期">
          <View style={styles.chips}>
            <Chip label="今天" on={draft.date === today} onPress={() => { update({ date: today }); setPickingDate(false); }} />
            <Chip label="昨天" on={draft.date === addDays(today, -1)} onPress={() => { update({ date: addDays(today, -1) }); setPickingDate(false); }} />
            <Chip label={draft.date === today || draft.date === addDays(today, -1) ? '选日期' : dateLabel(draft.date)} on={pickingDate} onPress={() => setPickingDate((v) => !v)} />
          </View>
          {pickingDate ? <DatePicker value={draft.date} today={today} onChange={(date) => update({ date })} /> : null}
        </Field>
        <Field label={draft.type === 'out' ? '谁付的' : '谁收的'}>
          <View style={styles.chips}>
            {KITCHEN_MEMBERS.map((m) => (
              <Chip key={m.id} label={`${m.emoji} ${m.name}`} on={draft.by === m.id} onPress={() => update({ by: m.id })} />
            ))}
          </View>
        </Field>
      </Card>

      {draft.type === 'out' ? (
        <Card>
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: draft.split }} onPress={() => update({ split: !draft.split })} style={styles.switchRow}>
            <View style={ledgerStyles.flex}>
              <Text style={styles.switchTitle}>AA 共同开销</Text>
              <Text style={ledgerStyles.hint}>算进两人的共同开销，月底自动算谁转给谁。</Text>
            </View>
            <View style={[styles.switch, draft.split && styles.switchOn]}>
              <View style={[styles.knob, draft.split && styles.knobOn]} />
            </View>
          </Pressable>
          {draft.split ? (
            <Field label={`分摊比例：${names.a} ${draft.aPercent}% / ${names.b} ${bPercent}%`}>
              <View style={styles.chips}>
                {RATIO_PRESETS.map((p) => (
                  <Chip key={p} label={p === 50 ? '平分' : `${names.a} ${p}%`} on={draft.aPercent === p} onPress={() => { update({ aPercent: p }); setCustomRatio(''); }} />
                ))}
              </View>
              <View style={ledgerStyles.row}>
                <TextInput
                  value={customRatio}
                  onChangeText={(text) => {
                    const clean = text.replace(/[^0-9]/g, '').slice(0, 2);
                    setCustomRatio(clean);
                    const n = Number(clean);
                    if (n >= 1 && n <= 99) update({ aPercent: n });
                  }}
                  keyboardType="number-pad"
                  placeholder={`自定义 ${names.a} 承担 1–99 %`}
                  placeholderTextColor={Colors.light.textSecondary}
                  style={[ledgerStyles.input, ledgerStyles.flex]}
                />
              </View>
            </Field>
          ) : null}
        </Card>
      ) : null}
      {error ? <Text style={ledgerStyles.error}>{error}</Text> : null}
    </LedgerSheet>
  );
}

const styles = StyleSheet.create({
  amountInput: { minHeight: 60, fontSize: 28, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchTitle: { color: Colors.light.text, fontSize: 16, fontWeight: '600' },
  switch: { width: 52, height: 32, padding: 3, borderRadius: 16, backgroundColor: Colors.light.backgroundElement, justifyContent: 'center' },
  switchOn: { backgroundColor: Colors.light.primary },
  knob: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF' },
  knobOn: { alignSelf: 'flex-end' },
  deleteButton: { minWidth: 44, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12, borderRadius: 22, backgroundColor: Colors.light.dangerSoft },
  deleteConfirm: { backgroundColor: Colors.light.danger },
  deleteConfirmText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
});
