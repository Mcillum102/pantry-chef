import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Chip, Field, ledgerStyles, LedgerSheet, PrimaryButton, Segmented } from '@/components/ledger/ledger-ui';
import { KITCHEN_MEMBERS } from '@/constants/members';
import { Colors } from '@/constants/theme';
import {
  categoriesOf,
  convert,
  decimalsOf,
  evalExpr,
  formatMoney,
  monthOf,
  nextRecurringDate,
  round,
  shiftMonth,
  type EntryKind,
  type LedgerSettings,
  type MemberId,
  type RecurringItem,
} from '@/data/ledger';
import { fromDateKey } from '@/data/reminders';
import { newId } from '@/services/reminders-api';

const nameOf = (id: MemberId) => KITCHEN_MEMBERS.find((m) => m.id === id)?.name ?? id;
const DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
const shortDate = (date: string) => {
  const d = fromDateKey(date);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
};

type Form = {
  id?: string;
  type: EntryKind;
  amountText: string;
  currency: string;
  category: string;
  note: string;
  by: MemberId;
  split: boolean;
  day: number;
  startMonth: string;
  remind: boolean;
  lastMonth: string | null;
  reminderId: string | null;
  active: boolean;
  ratio: number | null;
};

function blankForm(settings: LedgerSettings, today: string, me: MemberId): Form {
  const day = Math.min(28, Number(today.slice(8, 10)));
  return {
    type: 'out', amountText: '', currency: settings.base, category: '房租水电', note: '', by: me, split: true,
    day: 1, startMonth: day > 1 ? shiftMonth(monthOf(today), 1) : monthOf(today), remind: true,
    lastMonth: null, reminderId: null, active: true, ratio: null,
  };
}

function formFrom(item: RecurringItem): Form {
  return {
    id: item.id, type: item.type, amountText: String(item.amount), currency: item.currency, category: item.category, note: item.note,
    by: item.by, split: item.split, day: item.day, startMonth: item.startMonth, remind: Boolean(item.reminderId),
    lastMonth: item.lastMonth, reminderId: item.reminderId, active: item.active, ratio: item.ratio,
  };
}

/**
 * 固定开销：房租、水电、手机费、订阅……设一次，每月那天打开 App 时自动记上。
 * 可以顺便在「提醒」里建一个每月的提醒。
 */
export function RecurringSheet({
  visible, settings, today, me, extrasReady, onClose, onSave, onUpsertReminder, onDeleteReminder,
}: {
  visible: boolean;
  settings: LedgerSettings;
  today: string;
  me: MemberId;
  extrasReady: boolean;
  onClose: () => void;
  onSave: (recurring: RecurringItem[]) => Promise<void>;
  /** 建 / 更新每月提醒，返回提醒的 id */
  onUpsertReminder: (item: RecurringItem) => Promise<string>;
  onDeleteReminder: (reminderId: string) => Promise<void>;
}) {
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // 没手动选过「从哪个月开始」时，跟着日期走：这个月那天还没到就从这个月开始
  const [startTouched, setStartTouched] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setForm(null);
    setBusy(false);
    setError(null);
  }, [visible]);

  const amount = useMemo(() => {
    if (!form) return null;
    const v = evalExpr(form.amountText);
    return v !== null && v > 0 ? round(v, decimalsOf(form.currency)) : null;
  }, [form]);

  const thisMonth = monthOf(today);
  const update = (patch: Partial<Form>) => setForm((current) => (current ? { ...current, ...patch } : current));

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error && e.message === 'ledger-extras-not-installed'
        ? '固定开销需要先升级数据库（见记账页顶部提示）。'
        : '没保存成功，检查一下网络再试。');
    } finally {
      setBusy(false);
    }
  }

  function save() {
    if (!form || amount === null) return;
    void run(async () => {
      let item: RecurringItem = {
        id: form.id ?? newId(),
        type: form.type,
        amount,
        currency: form.currency,
        category: (form.category || '其他').slice(0, 8),
        note: form.note.trim().slice(0, 40),
        by: form.by,
        split: form.type === 'out' && form.split,
        ratio: form.type === 'out' && form.split ? form.ratio : null,
        day: form.day,
        startMonth: form.startMonth,
        // 改了开始月份就从新的开始月份算
        lastMonth: form.lastMonth && form.lastMonth >= form.startMonth ? form.lastMonth : null,
        active: form.active,
        reminderId: form.reminderId,
      };
      if (form.remind && item.active) item = { ...item, reminderId: await onUpsertReminder(item) };
      else if (item.reminderId) {
        await onDeleteReminder(item.reminderId).catch(() => undefined);
        item = { ...item, reminderId: null };
      }
      const exists = settings.recurring.some((r) => r.id === item.id);
      await onSave(exists ? settings.recurring.map((r) => (r.id === item.id ? item : r)) : [...settings.recurring, item]);
      setForm(null);
    });
  }

  function remove() {
    if (!form?.id) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    const target = settings.recurring.find((r) => r.id === form.id);
    void run(async () => {
      if (target?.reminderId) await onDeleteReminder(target.reminderId).catch(() => undefined);
      await onSave(settings.recurring.filter((r) => r.id !== form.id));
      setForm(null);
      setConfirmDelete(false);
    });
  }

  if (form) {
    const categories = categoriesOf(form.type, settings);
    return (
      <LedgerSheet
        visible={visible}
        title={form.id ? '编辑固定开销' : '新的固定开销'}
        onClose={() => setForm(null)}
        footer={<PrimaryButton label="保存" onPress={save} disabled={amount === null} busy={busy} />}>
        <Segmented value={form.type} onChange={(type) => update({ type, split: type === 'out' && form.split, category: categoriesOf(type, settings).includes(form.category) ? form.category : '' })} options={[{ id: 'out', label: '每月支出' }, { id: 'in', label: '每月收入' }]} />
        <Card>
          <Field label="名字">
            <TextInput value={form.note} onChangeText={(note) => update({ note })} maxLength={40} placeholder="比如 房租、Netflix、手机费" placeholderTextColor={Colors.light.textSecondary} accessibilityLabel="固定开销名字" style={ledgerStyles.input} />
          </Field>
          <Field label="金额">
            <TextInput value={form.amountText} onChangeText={(amountText) => update({ amountText })} placeholder="0.00" placeholderTextColor={Colors.light.textSecondary} inputMode="decimal" keyboardType="numbers-and-punctuation" accessibilityLabel="每月金额" style={[ledgerStyles.input, styles.big]} />
          </Field>
          <Field label="币种">
            <View style={styles.chips}>
              {Object.keys(settings.rates).map((code) => <Chip key={code} label={code} on={form.currency === code} onPress={() => update({ currency: code })} />)}
            </View>
          </Field>
          <Field label="分类">
            <View style={styles.chips}>
              {categories.map((name) => <Chip key={name} label={name} on={form.category === name} onPress={() => update({ category: name })} />)}
            </View>
          </Field>
        </Card>
        <Card>
          <Field label="每月几号记">
            <View style={styles.days}>
              {DAYS.map((d) => (
                <Pressable key={d} accessibilityRole="button" accessibilityLabel={`每月 ${d} 号`} accessibilityState={{ selected: form.day === d }} onPress={() => update(startTouched || form.id ? { day: d } : { day: d, startMonth: d >= Number(today.slice(8, 10)) ? thisMonth : shiftMonth(thisMonth, 1) })} style={[styles.day, form.day === d && styles.dayOn]}>
                  <Text style={[styles.dayText, form.day === d && styles.dayTextOn]}>{d}</Text>
                </Pressable>
              ))}
            </View>
          </Field>
          <Field label="从哪个月开始">
            <View style={styles.chips}>
              {[0, 1, 2].map((offset) => {
                const month = shiftMonth(thisMonth, offset);
                return <Chip key={month} label={offset === 0 ? '这个月' : offset === 1 ? '下个月' : `${Number(month.slice(5))}月`} on={form.startMonth === month} onPress={() => { setStartTouched(true); update({ startMonth: month, lastMonth: null }); }} />;
              })}
            </View>
            {form.startMonth === thisMonth && form.day <= Number(today.slice(8, 10)) && !form.lastMonth ? (
              <Text style={ledgerStyles.hint}>{`这个月的 ${form.day} 号已经过了，保存后会马上补记这个月的。`}</Text>
            ) : null}
          </Field>
          <Field label={form.type === 'out' ? '谁付' : '谁收'}>
            <View style={styles.chips}>
              {KITCHEN_MEMBERS.map((m) => <Chip key={m.id} label={`${m.emoji} ${m.name}`} on={form.by === m.id} onPress={() => update({ by: m.id })} />)}
            </View>
          </Field>
          {form.type === 'out' ? (
            <View style={styles.chips}>
              <Chip label="AA 共同开销" on={form.split} onPress={() => update({ split: true })} />
              <Chip label="个人" on={!form.split} onPress={() => update({ split: false })} />
            </View>
          ) : null}
        </Card>
        <Card>
          <Pressable accessibilityRole="switch" accessibilityState={{ checked: form.remind }} onPress={() => update({ remind: !form.remind })} style={styles.switchRow}>
            <View style={ledgerStyles.flex}>
              <Text style={styles.switchTitle}>在「提醒」里建每月提醒</Text>
              <Text style={ledgerStyles.hint}>{`每月 ${form.day} 号提醒${nameOf(form.by)}，比如记得交房租。`}</Text>
            </View>
            <View style={[styles.switch, form.remind && styles.switchOn]}><View style={[styles.knob, form.remind && styles.knobOn]} /></View>
          </Pressable>
          {form.id ? (
            <Pressable accessibilityRole="switch" accessibilityState={{ checked: form.active }} onPress={() => update({ active: !form.active })} style={styles.switchRow}>
              <View style={ledgerStyles.flex}>
                <Text style={styles.switchTitle}>自动记账</Text>
                <Text style={ledgerStyles.hint}>关掉就暂停，之前记过的不受影响。</Text>
              </View>
              <View style={[styles.switch, form.active && styles.switchOn]}><View style={[styles.knob, form.active && styles.knobOn]} /></View>
            </Pressable>
          ) : null}
        </Card>
        {form.id ? <Chip label={confirmDelete ? '确认删除这项固定开销' : '删除这项固定开销'} danger onPress={remove} /> : null}
        {error ? <Text style={ledgerStyles.error}>{error}</Text> : null}
      </LedgerSheet>
    );
  }

  const monthlyOut = settings.recurring.filter((r) => r.active && r.type === 'out');
  return (
    <LedgerSheet
      visible={visible}
      title="固定开销"
      onClose={onClose}
      footer={<PrimaryButton label="添加固定开销" onPress={() => { setConfirmDelete(false); setStartTouched(false); setForm(blankForm(settings, today, me)); }} disabled={!extrasReady} />}>
      <Text style={ledgerStyles.hint}>每月固定的钱设一次就好，到了那天打开 App 会自动记上（记账人显示「自动」）。</Text>
      {!extrasReady ? <Text style={ledgerStyles.error}>需要先升级数据库才能用固定开销（见记账页顶部提示）。</Text> : null}
      {settings.recurring.length === 0 ? (
        <Card><Text style={ledgerStyles.hint}>还没有固定开销。比如房租、水电网、手机费、Netflix、健身房。</Text></Card>
      ) : (
        <Card>
          {settings.recurring.map((item, index) => (
            <Pressable key={item.id} accessibilityRole="button" onPress={() => { setConfirmDelete(false); setForm(formFrom(item)); }} style={({ pressed }) => [styles.row, index > 0 && styles.rowBorder, pressed && styles.pressed]}>
              <View style={ledgerStyles.flex}>
                <Text style={[styles.rowTitle, !item.active && styles.muted]} numberOfLines={1}>{item.note || item.category}</Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {`每月 ${item.day} 号 · ${nameOf(item.by)}${item.type === 'out' ? (item.split ? ' · AA' : ' · 个人') : ' · 收入'}${item.reminderId ? ' · 🔔' : ''}`}
                  {item.active ? ` · 下次 ${shortDate(nextRecurringDate(item))}` : ' · 已暂停'}
                </Text>
              </View>
              <Text style={[styles.rowValue, item.type === 'in' && styles.income]}>{formatMoney(item.amount, item.currency)}</Text>
            </Pressable>
          ))}
        </Card>
      )}
      {monthlyOut.length > 0 ? (
        <Text style={ledgerStyles.hint}>{`每月固定支出合计约 ${formatMoney(monthlyOut.reduce((sum, r) => sum + convert(r.amount, r.currency, settings.base, settings.rates), 0), settings.base)}`}</Text>
      ) : null}
    </LedgerSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  big: { minHeight: 56, fontSize: 24, fontWeight: '600' },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  day: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: Colors.light.background, borderWidth: 1, borderColor: Colors.light.border },
  dayOn: { backgroundColor: Colors.light.primary, borderColor: Colors.light.primary },
  dayText: { color: Colors.light.text, fontSize: 14, fontWeight: '500' },
  dayTextOn: { color: '#FFFFFF', fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchTitle: { color: Colors.light.text, fontSize: 16, fontWeight: '600' },
  switch: { width: 52, height: 32, padding: 3, borderRadius: 16, backgroundColor: Colors.light.backgroundElement, justifyContent: 'center' },
  switchOn: { backgroundColor: Colors.light.primary },
  knob: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF' },
  knobOn: { alignSelf: 'flex-end' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.light.border },
  rowTitle: { color: Colors.light.text, fontSize: 16, fontWeight: '500' },
  rowMeta: { color: Colors.light.textSecondary, fontSize: 12 },
  rowValue: { color: Colors.light.text, fontSize: 16, fontWeight: '600' },
  income: { color: Colors.light.primary },
  muted: { color: Colors.light.textSecondary },
  pressed: { opacity: 0.75 },
});
