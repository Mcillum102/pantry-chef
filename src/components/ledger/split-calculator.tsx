import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Chip, Field, ledgerStyles, LedgerSheet, PrimaryButton, Segmented } from '@/components/ledger/ledger-ui';
import { Colors } from '@/constants/theme';
import { calcSplit, evalExpr, formatMoney, type LedgerSettings, type SplitMode } from '@/data/ledger';

const TIP_PRESETS = [0, 10, 15, 18, 20];
const num = (text: string) => {
  const value = evalExpr(text);
  return value !== null && value >= 0 ? value : 0;
};

/** 分账计算器：税、小费、平均分或按各自点的菜分；算完可以直接记成一笔支出 */
export function SplitCalculator({
  visible, settings, onClose, onRecord,
}: {
  visible: boolean;
  settings: LedgerSettings;
  onClose: () => void;
  /** 把合计记成一笔支出 */
  onRecord: (total: number, currency: string) => void;
}) {
  const [mode, setMode] = useState<SplitMode>('equal');
  const [currency, setCurrency] = useState(settings.base);
  const [subtotal, setSubtotal] = useState('');
  const [taxText, setTaxText] = useState('');
  const [taxUnit, setTaxUnit] = useState<'percent' | 'amount'>('percent');
  const [tipText, setTipText] = useState('15');
  const [tipUnit, setTipUnit] = useState<'percent' | 'amount'>('percent');
  const [tipBase, setTipBase] = useState<'pre' | 'post'>('pre');
  const [people, setPeople] = useState(2);
  const [own, setOwn] = useState<string[]>(['', '']);
  const [shared, setShared] = useState('');

  useEffect(() => {
    if (visible) setCurrency(settings.base);
  }, [settings.base, visible]);

  const result = useMemo(() => calcSplit({
    mode,
    currency,
    subtotal: num(subtotal),
    tax: { value: num(taxText), unit: taxUnit },
    tip: { value: num(tipText), unit: tipUnit, base: tipBase },
    people,
    items: { amounts: own.map(num), shared: num(shared) },
  }), [currency, mode, own, people, shared, subtotal, taxText, taxUnit, tipBase, tipText, tipUnit]);

  function changePeople(next: number) {
    const count = Math.min(20, Math.max(1, next));
    setPeople(count);
    setOwn((current) => Array.from({ length: Math.max(2, count) }, (_, i) => current[i] ?? ''));
  }

  const count = mode === 'items' ? own.length : people;

  return (
    <LedgerSheet
      visible={visible}
      title="分账计算器"
      onClose={onClose}
      footer={<PrimaryButton label={result ? `合计 ${formatMoney(result.total, currency)} · 记成一笔` : '先输入金额'} disabled={!result} onPress={() => result && onRecord(result.total, currency)} />}>
      <Segmented value={mode} onChange={setMode} options={[{ id: 'equal', label: '平均分' }, { id: 'items', label: '各自点的' }]} />

      <Card>
        <Field label="币种">
          <View style={styles.chips}>
            {Object.keys(settings.rates).map((code) => (
              <Chip key={code} label={code} on={currency === code} onPress={() => setCurrency(code)} />
            ))}
          </View>
        </Field>
        {mode === 'equal' ? (
          <>
            <Field label="账单小计（税和小费之前，可以写算式）">
              <TextInput value={subtotal} onChangeText={setSubtotal} placeholder="0.00" placeholderTextColor={Colors.light.textSecondary} inputMode="decimal" keyboardType="numbers-and-punctuation" accessibilityLabel="账单小计" style={[ledgerStyles.input, styles.big]} />
            </Field>
            <Field label="人数">
              <View style={ledgerStyles.row}>
                <Chip label="−" onPress={() => changePeople(people - 1)} />
                <Text style={styles.people}>{people} 人</Text>
                <Chip label="+" onPress={() => changePeople(people + 1)} />
              </View>
            </Field>
          </>
        ) : (
          <>
            <Field label="每个人点的（税和小费按比例分）">
              {own.map((value, index) => (
                <View key={index} style={ledgerStyles.row}>
                  <Text style={styles.personLabel}>第 {index + 1} 人</Text>
                  <TextInput
                    value={value}
                    onChangeText={(text) => setOwn((current) => current.map((v, i) => (i === index ? text : v)))}
                    placeholder="0.00"
                    placeholderTextColor={Colors.light.textSecondary}
                    inputMode="decimal"
                    keyboardType="numbers-and-punctuation"
                    accessibilityLabel={`第 ${index + 1} 人点的金额`}
                    style={[ledgerStyles.input, ledgerStyles.flex]}
                  />
                </View>
              ))}
              <View style={ledgerStyles.row}>
                <Chip label="加一个人" onPress={() => setOwn((current) => (current.length < 20 ? [...current, ''] : current))} />
                {own.length > 2 ? <Chip label="少一个人" onPress={() => setOwn((current) => current.slice(0, -1))} /> : null}
              </View>
            </Field>
            <Field label="大家一起吃的（平摊）">
              <TextInput value={shared} onChangeText={setShared} placeholder="0.00" placeholderTextColor={Colors.light.textSecondary} inputMode="decimal" keyboardType="numbers-and-punctuation" accessibilityLabel="共享的菜" style={ledgerStyles.input} />
            </Field>
          </>
        )}
      </Card>

      <Card>
        <Field label="税">
          <View style={ledgerStyles.row}>
            <TextInput value={taxText} onChangeText={setTaxText} placeholder={taxUnit === 'percent' ? '比如 12' : '税额'} placeholderTextColor={Colors.light.textSecondary} inputMode="decimal" keyboardType="numbers-and-punctuation" accessibilityLabel="税" style={[ledgerStyles.input, ledgerStyles.flex]} />
            <Chip label="%" on={taxUnit === 'percent'} onPress={() => setTaxUnit('percent')} />
            <Chip label="金额" on={taxUnit === 'amount'} onPress={() => setTaxUnit('amount')} />
          </View>
        </Field>
        <Field label="小费">
          <View style={styles.chips}>
            {TIP_PRESETS.map((p) => (
              <Chip key={p} label={p === 0 ? '不给' : `${p}%`} on={tipUnit === 'percent' && Number(tipText) === p} onPress={() => { setTipUnit('percent'); setTipText(String(p)); }} />
            ))}
          </View>
          <View style={ledgerStyles.row}>
            <TextInput value={tipText} onChangeText={setTipText} placeholder="自定义" placeholderTextColor={Colors.light.textSecondary} inputMode="decimal" keyboardType="numbers-and-punctuation" accessibilityLabel="小费" style={[ledgerStyles.input, ledgerStyles.flex]} />
            <Chip label="%" on={tipUnit === 'percent'} onPress={() => setTipUnit('percent')} />
            <Chip label="金额" on={tipUnit === 'amount'} onPress={() => setTipUnit('amount')} />
          </View>
          {tipUnit === 'percent' ? (
            <View style={ledgerStyles.row}>
              <Chip label="按税前算" on={tipBase === 'pre'} onPress={() => setTipBase('pre')} />
              <Chip label="按税后算" on={tipBase === 'post'} onPress={() => setTipBase('post')} />
            </View>
          ) : null}
        </Field>
      </Card>

      {result ? (
        <Card>
          <View style={styles.line}><Text style={styles.lineLabel}>小计</Text><Text style={styles.lineValue}>{formatMoney(result.subtotal, currency)}</Text></View>
          <View style={styles.line}><Text style={styles.lineLabel}>税</Text><Text style={styles.lineValue}>{formatMoney(result.tax, currency)}</Text></View>
          <View style={styles.line}><Text style={styles.lineLabel}>小费</Text><Text style={styles.lineValue}>{formatMoney(result.tip, currency)}</Text></View>
          <View style={[styles.line, styles.totalLine]}><Text style={styles.totalLabel}>合计</Text><Text style={styles.totalValue}>{formatMoney(result.total, currency)}</Text></View>
          <Text style={ledgerStyles.hint}>{count} 个人各付：</Text>
          {result.shares.map((share, index) => (
            <View key={index} style={styles.line}>
              <Text style={styles.lineLabel}>第 {index + 1} 人</Text>
              <Text style={styles.lineValue}>{formatMoney(share, currency)}</Text>
            </View>
          ))}
          <Text style={ledgerStyles.hint}>每人的数加起来正好等于合计，零头已经分好。</Text>
        </Card>
      ) : (
        <Text style={ledgerStyles.hint}>输入账单金额后，这里会显示每个人该付多少。</Text>
      )}
    </LedgerSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  big: { minHeight: 60, fontSize: 26, fontWeight: '600' },
  people: { minWidth: 56, textAlign: 'center', color: Colors.light.text, fontSize: 18, fontWeight: '600' },
  personLabel: { width: 56, color: Colors.light.textSecondary, fontSize: 14 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  lineLabel: { color: Colors.light.textSecondary, fontSize: 15 },
  lineValue: { color: Colors.light.text, fontSize: 16, fontWeight: '500' },
  totalLine: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.light.border },
  totalLabel: { color: Colors.light.text, fontSize: 16, fontWeight: '600' },
  totalValue: { color: Colors.light.primary, fontSize: 20, fontWeight: '700' },
});
