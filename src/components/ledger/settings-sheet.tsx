import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Chip, Field, ledgerStyles, LedgerSheet, PrimaryButton } from '@/components/ledger/ledger-ui';
import { Colors } from '@/constants/theme';
import {
  ANCHOR,
  categoriesOf,
  CURRENCY_NAMES,
  DEFAULT_CATEGORIES,
  formatMoney,
  isCurrencyCode,
  type EntryKind,
  type LedgerSettings,
} from '@/data/ledger';
import { fetchCadRates, LedgerAiError } from '@/services/ledger-ai';

/** 结算币种、汇率、每月预算、分类预算、常用模板、自定义分类、示例数据 */
export function SettingsSheet({
  visible, settings, hasSamples, extrasReady, onClose, onSave, onLoadSamples, onClearSamples,
}: {
  visible: boolean;
  settings: LedgerSettings;
  hasSamples: boolean;
  extrasReady: boolean;
  onClose: () => void;
  onSave: (patch: Partial<LedgerSettings>) => Promise<void>;
  onLoadSamples: () => Promise<void>;
  onClearSamples: () => Promise<void>;
}) {
  const [base, setBase] = useState(settings.base);
  const [rates, setRates] = useState<Record<string, string>>({});
  const [budget, setBudget] = useState('');
  const [custom, setCustom] = useState(settings.customCategories);
  const [newCurrency, setNewCurrency] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [categoryType, setCategoryType] = useState<EntryKind>('out');
  const [catBudgets, setCatBudgets] = useState<Record<string, string>>({});
  const [templates, setTemplates] = useState(settings.templates);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [meta, setMeta] = useState({ at: settings.ratesAt, note: settings.ratesNote });

  useEffect(() => {
    if (!visible) return;
    setBase(settings.base);
    setRates(Object.fromEntries(Object.entries(settings.rates).map(([code, value]) => [code, String(value)])));
    setBudget(settings.budget ? String(settings.budget) : '');
    setCustom(settings.customCategories);
    setCatBudgets(Object.fromEntries(Object.entries(settings.categoryBudgets).map(([k, v]) => [k, String(v)])));
    setTemplates(settings.templates);
    setMeta({ at: settings.ratesAt, note: settings.ratesNote });
    setNote(null);
    setBusy(false);
  }, [settings, visible]);

  function addCurrency() {
    const code = newCurrency.trim().toUpperCase();
    if (!isCurrencyCode(code)) {
      setNote({ text: '币种代码是 3 个字母，比如 SGD。', error: true });
      return;
    }
    if (rates[code] === undefined) setRates((current) => ({ ...current, [code]: '' }));
    setNewCurrency('');
    setNote({ text: `${code} 已添加，填一下它折合多少加币。` });
  }

  function addCategory() {
    const name = newCategory.trim().slice(0, 8);
    if (!name) return;
    if (!DEFAULT_CATEGORIES[categoryType].includes(name) && !custom[categoryType].includes(name)) {
      setCustom((current) => ({ ...current, [categoryType]: [...current[categoryType], name] }));
    }
    setNewCategory('');
  }

  async function lookupRates() {
    setLookingUp(true);
    setNote(null);
    try {
      const result = await fetchCadRates(Object.keys(rates));
      const found = Object.keys(result.rates);
      if (found.length === 0) {
        setNote({ text: '没查到可信的汇率，保持原来的。', error: true });
        return;
      }
      setRates((current) => ({ ...current, ...Object.fromEntries(found.map((code) => [code, String(result.rates[code])])) }));
      setMeta({ at: result.date, note: result.sourceUrl ? `AI 联网查询，来源 ${result.sourceUrl}` : 'AI 联网查询' });
      setNote({ text: `已更新 ${found.length} 个币种的汇率，确认没问题后点「保存」。` });
    } catch (error) {
      const reason = error instanceof LedgerAiError ? error.reason : 'failed';
      setNote({
        text: reason === 'not-configured' ? '服务器还没配置 OPENAI_API_KEY，先手动填汇率。'
          : reason === 'rate-limited' ? '请求太频繁，等一会儿再试。' : '查询失败了，先手动填汇率。',
        error: true,
      });
    } finally {
      setLookingUp(false);
    }
  }

  async function save() {
    setBusy(true);
    setNote(null);
    const parsed: Record<string, number> = {};
    for (const [code, text] of Object.entries(rates)) {
      const value = Number(text);
      if (code === ANCHOR) continue;
      if (Number.isFinite(value) && value > 0) parsed[code] = value;
    }
    const budgetValue = Number(budget);
    const categoryBudgets: Record<string, number> = {};
    for (const [name, text] of Object.entries(catBudgets)) {
      const value = Number(text);
      if (Number.isFinite(value) && value > 0) categoryBudgets[name] = value;
    }
    try {
      await onSave({
        base: parsed[base] || base === ANCHOR ? base : settings.base,
        rates: parsed,
        ratesAt: meta.at ?? new Date().toISOString().slice(0, 10),
        ratesNote: meta.note ?? '手动填写',
        customCategories: custom,
        budget: Number.isFinite(budgetValue) && budgetValue > 0 ? budgetValue : 0,
        categoryBudgets,
        templates,
      });
      onClose();
    } catch (error) {
      setNote({
        text: error instanceof Error && error.message === 'ledger-extras-not-installed'
          ? '分类预算和常用模板需要先升级数据库（见记账页顶部提示）。'
          : '没保存成功，检查一下网络再试。',
        error: true,
      });
      setBusy(false);
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
      onClose();
    } catch {
      setNote({ text: '操作失败了，再试一次。', error: true });
      setBusy(false);
    }
  }

  const codes = Object.keys(rates).filter((code) => code !== ANCHOR);

  return (
    <LedgerSheet visible={visible} title="记账设置" onClose={onClose} footer={<PrimaryButton label="保存" onPress={() => void save()} busy={busy} />}>
      <Card>
        <Field label="结算币种（统计都折合成它，默认加币）">
          <View style={styles.chips}>
            {Object.keys(rates).map((code) => (
              <Chip key={code} label={`${code}${CURRENCY_NAMES[code] ? ' ' + CURRENCY_NAMES[code] : ''}`} on={base === code} onPress={() => setBase(code)} />
            ))}
          </View>
        </Field>
        <Field label="每月预算（结算币种，不设就留空）">
          <TextInput value={budget} onChangeText={setBudget} inputMode="decimal" keyboardType="decimal-pad" placeholder="0" placeholderTextColor={Colors.light.textSecondary} accessibilityLabel="每月预算" style={ledgerStyles.input} />
        </Field>
      </Card>

      <Card>
        <Field label={`分类每月预算（${base}，不设就留空；用到 80% 会变橙色）`}>
          {categoriesOf('out', { customCategories: custom }).map((name) => (
            <View key={name} style={ledgerStyles.row}>
              <Text style={styles.catName} numberOfLines={1}>{name}</Text>
              <TextInput
                value={catBudgets[name] ?? ''}
                onChangeText={(text) => setCatBudgets((current) => ({ ...current, [name]: text.replace(/[^0-9.]/g, '') }))}
                inputMode="decimal"
                keyboardType="decimal-pad"
                placeholder="不设"
                placeholderTextColor={Colors.light.textSecondary}
                accessibilityLabel={`${name}每月预算`}
                style={[ledgerStyles.input, ledgerStyles.flex]}
              />
            </View>
          ))}
          {!extrasReady ? <Text style={ledgerStyles.hint}>分类预算需要先升级数据库才能保存。</Text> : null}
        </Field>
      </Card>

      {templates.length > 0 ? (
        <Card>
          <Field label="常用模板（点 ✕ 删除；新模板在「记一笔」里存）">
            <View style={styles.chips}>
              {templates.map((t) => (
                <Chip key={t.id} label={`${t.note || t.category} ${formatMoney(t.amount, t.currency)} ✕`} danger onPress={() => setTemplates((current) => current.filter((x) => x.id !== t.id))} />
              ))}
            </View>
          </Field>
        </Card>
      ) : null}

      <Card>
        <Field label="汇率：1 单位折合多少加币">
          {codes.map((code) => (
            <View key={code} style={ledgerStyles.row}>
              <Text style={styles.code}>{code}</Text>
              <TextInput
                value={rates[code]}
                onChangeText={(text) => setRates((current) => ({ ...current, [code]: text.replace(/[^0-9.]/g, '') }))}
                inputMode="decimal"
                keyboardType="decimal-pad"
                accessibilityLabel={`${code} 汇率`}
                style={[ledgerStyles.input, ledgerStyles.flex]}
              />
              <Text style={styles.unit}>CAD</Text>
            </View>
          ))}
          <View style={ledgerStyles.row}>
            <TextInput value={newCurrency} onChangeText={(t) => setNewCurrency(t.toUpperCase().slice(0, 3))} autoCapitalize="characters" placeholder="新币种，比如 SGD" placeholderTextColor={Colors.light.textSecondary} style={[ledgerStyles.input, ledgerStyles.flex]} />
            <Chip label="添加" onPress={addCurrency} />
          </View>
          <Chip label={lookingUp ? '查询中…' : '让 AI 联网查最新汇率'} onPress={() => { if (!lookingUp) void lookupRates(); }} />
          {meta.at ? <Text style={ledgerStyles.hint}>汇率日期 {meta.at}{meta.note ? ` · ${meta.note}` : ''}</Text> : <Text style={ledgerStyles.hint}>现在用的是内置的参考汇率，建议查一下或手动改。</Text>}
        </Field>
      </Card>

      <Card>
        <Field label="自定义分类">
          <View style={ledgerStyles.row}>
            <Chip label="支出" on={categoryType === 'out'} onPress={() => setCategoryType('out')} />
            <Chip label="收入" on={categoryType === 'in'} onPress={() => setCategoryType('in')} />
          </View>
          <View style={styles.chips}>
            {DEFAULT_CATEGORIES[categoryType].map((name) => <Chip key={name} label={name} on={false} onPress={() => undefined} />)}
            {custom[categoryType].map((name) => (
              <Chip key={name} label={`${name} ✕`} danger onPress={() => setCustom((current) => ({ ...current, [categoryType]: current[categoryType].filter((v) => v !== name) }))} />
            ))}
          </View>
          <View style={ledgerStyles.row}>
            <TextInput value={newCategory} onChangeText={setNewCategory} onSubmitEditing={addCategory} maxLength={8} placeholder="新分类（最多 8 个字）" placeholderTextColor={Colors.light.textSecondary} style={[ledgerStyles.input, ledgerStyles.flex]} />
            <Chip label="添加" onPress={addCategory} />
          </View>
          <Text style={ledgerStyles.hint}>删掉自定义分类不会影响已经记过的账。</Text>
        </Field>
      </Card>

      <Card>
        <Field label="示例数据">
          <View style={ledgerStyles.row}>
            <Chip label="载入示例" onPress={() => void run(onLoadSamples)} />
            {hasSamples ? <Chip label="清除示例" danger onPress={() => void run(onClearSamples)} /> : null}
          </View>
          <Text style={ledgerStyles.hint}>示例账目有标记，清除时不会动你自己记的。</Text>
        </Field>
      </Card>
      {note ? <Text style={note.error ? ledgerStyles.error : ledgerStyles.hint}>{note.text}</Text> : null}
    </LedgerSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  code: { width: 48, color: Colors.light.text, fontSize: 15, fontWeight: '600' },
  unit: { width: 36, color: Colors.light.textSecondary, fontSize: 13 },
  catName: { width: 72, color: Colors.light.text, fontSize: 15 },
});
