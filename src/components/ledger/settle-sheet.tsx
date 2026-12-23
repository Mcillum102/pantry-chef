import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Chip, Field, ledgerStyles, LedgerSheet, PrimaryButton } from '@/components/ledger/ledger-ui';
import { DatePicker } from '@/components/reminders/date-picker';
import { KITCHEN_MEMBERS } from '@/constants/members';
import { Colors } from '@/constants/theme';
import type { EntryInput } from '@/context/ledger-context';
import { decimalsOf, evalExpr, formatMoney, round, type LedgerEntry, type LedgerSettings, type MemberId } from '@/data/ledger';
import { addDays } from '@/data/reminders';

const nameOf = (id: MemberId) => KITCHEN_MEMBERS.find((m) => m.id === id)?.name ?? id;
const other = (id: MemberId): MemberId => (id === 'a' ? 'b' : 'a');

export type SettleDraft = { id?: string; from: MemberId; amountText: string; currency: string; date: string; note: string };

export function settleDraftFrom(entry: LedgerEntry): SettleDraft {
  return { id: entry.id, from: entry.by, amountText: String(entry.amount), currency: entry.currency, date: entry.date, note: entry.note };
}

/**
 * 记一笔 AA 结清：谁转给谁多少。转账不算支出也不算收入，只把两人之间的累计欠款抵掉。
 */
export function SettleSheet({
  visible, initial, settings, today, extrasReady, onClose, onSave, onDelete,
}: {
  visible: boolean;
  initial: SettleDraft;
  settings: LedgerSettings;
  today: string;
  extrasReady: boolean;
  onClose: () => void;
  onSave: (input: EntryInput) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [pickingDate, setPickingDate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setDraft(initial);
    setPickingDate(false);
    setBusy(false);
    setConfirmDelete(false);
    setError(null);
  }, [initial, visible]);

  const amount = useMemo(() => {
    const v = evalExpr(draft.amountText);
    return v !== null && v > 0 ? round(v, decimalsOf(draft.currency)) : null;
  }, [draft.amountText, draft.currency]);
  const update = (patch: Partial<SettleDraft>) => setDraft((current) => ({ ...current, ...patch }));
  const editing = Boolean(draft.id);

  async function save() {
    if (amount === null) return;
    setBusy(true);
    setError(null);
    try {
      await onSave({
        id: draft.id, type: 'settle', amount, currency: draft.currency, category: '结清',
        note: draft.note.trim().slice(0, 40) || `${nameOf(draft.from)}转给${nameOf(other(draft.from))}`,
        date: draft.date, by: draft.from, split: false, ratio: null,
      });
    } catch (e) {
      setError(e instanceof Error && e.message === 'ledger-extras-not-installed'
        ? '记结清需要先升级数据库（见记账页顶部提示）。'
        : '没保存成功，检查一下网络再试。');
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

  return (
    <LedgerSheet
      visible={visible}
      title={editing ? '编辑结清' : '记一笔结清'}
      onClose={onClose}
      right={editing && onDelete ? (
        <Pressable accessibilityRole="button" accessibilityLabel="删除" onPress={() => void remove()} style={[styles.deleteButton, confirmDelete && styles.deleteConfirm]}>
          <Ionicons name="trash-outline" size={18} color={confirmDelete ? '#FFFFFF' : Colors.light.danger} />
          {confirmDelete ? <Text style={styles.deleteConfirmText}>确认删除</Text> : null}
        </Pressable>
      ) : undefined}
      footer={<PrimaryButton label={amount !== null ? `${nameOf(draft.from)} → ${nameOf(other(draft.from))} ${formatMoney(amount, draft.currency)}` : '先输入金额'} onPress={() => void save()} disabled={amount === null} busy={busy} />}>
      <Card>
        <Field label="谁转给谁">
          <View style={styles.chips}>
            {KITCHEN_MEMBERS.map((m) => (
              <Chip key={m.id} label={`${m.emoji} ${m.name} 转给 ${nameOf(other(m.id))}`} on={draft.from === m.id} onPress={() => update({ from: m.id })} />
            ))}
          </View>
        </Field>
        <Field label="金额">
          <TextInput
            value={draft.amountText}
            onChangeText={(amountText) => update({ amountText })}
            placeholder="0.00"
            placeholderTextColor={Colors.light.textSecondary}
            inputMode="decimal"
            keyboardType="numbers-and-punctuation"
            accessibilityLabel="结清金额"
            style={[ledgerStyles.input, styles.big]}
          />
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
        <Field label="日期">
          <View style={styles.chips}>
            <Chip label="今天" on={draft.date === today} onPress={() => { update({ date: today }); setPickingDate(false); }} />
            <Chip label="昨天" on={draft.date === addDays(today, -1)} onPress={() => { update({ date: addDays(today, -1) }); setPickingDate(false); }} />
            <Chip label={draft.date === today || draft.date === addDays(today, -1) ? '选日期' : draft.date} on={pickingDate} onPress={() => setPickingDate((v) => !v)} />
          </View>
          {pickingDate ? <DatePicker value={draft.date} today={today} onChange={(date) => update({ date })} /> : null}
        </Field>
        <Field label="备注（可选）">
          <TextInput value={draft.note} onChangeText={(note) => update({ note })} maxLength={40} placeholder="比如 e-Transfer" placeholderTextColor={Colors.light.textSecondary} style={ledgerStyles.input} />
        </Field>
      </Card>
      <Text style={ledgerStyles.hint}>结清转账不算支出也不算收入，只用来抵掉两个人之间的 AA 欠款。</Text>
      {!extrasReady ? <Text style={ledgerStyles.error}>需要先升级数据库才能记结清（见记账页顶部提示）。</Text> : null}
      {error ? <Text style={ledgerStyles.error}>{error}</Text> : null}
    </LedgerSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  big: { minHeight: 60, fontSize: 26, fontWeight: '600' },
  deleteButton: { minWidth: 44, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12, borderRadius: 22, backgroundColor: Colors.light.dangerSoft },
  deleteConfirm: { backgroundColor: Colors.light.danger },
  deleteConfirmText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
});
