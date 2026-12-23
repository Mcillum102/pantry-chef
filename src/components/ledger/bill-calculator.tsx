import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Chip, Field, ledgerStyles, LedgerSheet, PrimaryButton } from '@/components/ledger/ledger-ui';
import { Colors } from '@/constants/theme';
import { calcSplit, convert, evalExpr, formatMoney, isExpr, type LedgerSettings } from '@/data/ledger';

const TIP_PRESETS = [0, 10, 15, 18, 20];
const num = (text: string) => {
  const value = evalExpr(text);
  return value !== null && value >= 0 ? value : 0;
};

/** 计算器：账单金额（可以写算式）+ 税 + 小费 → 合计；算完可以直接记成一笔支出 */
export function BillCalculator({
  visible, settings, onClose, onRecord,
}: {
  visible: boolean;
  settings: LedgerSettings;
  onClose: () => void;
  /** 把合计记成一笔支出 */
  onRecord: (total: number, currency: string) => void;
}) {
  const [currency, setCurrency] = useState(settings.base);
  const [subtotal, setSubtotal] = useState('');
  const [taxText, setTaxText] = useState('');
  const [taxUnit, setTaxUnit] = useState<'percent' | 'amount'>('percent');
  const [tipText, setTipText] = useState('0');
  const [tipUnit, setTipUnit] = useState<'percent' | 'amount'>('percent');
  const [tipBase, setTipBase] = useState<'pre' | 'post'>('pre');

  useEffect(() => {
    if (visible) setCurrency(settings.base);
  }, [settings.base, visible]);

  const parsedSubtotal = evalExpr(subtotal);
  const result = useMemo(() => calcSplit({
    mode: 'equal',
    currency,
    subtotal: num(subtotal),
    tax: { value: num(taxText), unit: taxUnit },
    tip: { value: num(tipText), unit: tipUnit, base: tipBase },
    people: 1,
  }), [currency, subtotal, taxText, taxUnit, tipBase, tipText, tipUnit]);

  return (
    <LedgerSheet
      visible={visible}
      title="计算器"
      onClose={onClose}
      footer={<PrimaryButton label={result ? `合计 ${formatMoney(result.total, currency)} · 记成一笔` : '先输入金额'} disabled={!result} onPress={() => result && onRecord(result.total, currency)} />}>
      <Card>
        <Field label="金额（可以直接写算式，比如 12.5+8*2）">
          <TextInput value={subtotal} onChangeText={setSubtotal} placeholder="0.00" placeholderTextColor={Colors.light.textSecondary} inputMode="decimal" keyboardType="numbers-and-punctuation" accessibilityLabel="账单金额" style={[ledgerStyles.input, styles.big]} />
          {subtotal && parsedSubtotal === null ? <Text style={ledgerStyles.error}>算不出来，检查一下算式。</Text> : null}
          {subtotal && parsedSubtotal !== null && isExpr(subtotal) ? <Text style={ledgerStyles.hint}>{`= ${formatMoney(parsedSubtotal, currency)}`}</Text> : null}
        </Field>
        <Field label="币种">
          <View style={styles.chips}>
            {Object.keys(settings.rates).map((code) => (
              <Chip key={code} label={code} on={currency === code} onPress={() => setCurrency(code)} />
            ))}
          </View>
        </Field>
      </Card>

      <Card>
        <Field label="税">
          <View style={styles.chips}>
            {[5, 7, 12].map((p) => (
              <Chip key={p} label={`${p}%`} on={taxUnit === 'percent' && Number(taxText) === p} onPress={() => { setTaxUnit('percent'); setTaxText(String(p)); }} />
            ))}
          </View>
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
          {tipUnit === 'percent' && num(tipText) > 0 ? (
            <View style={ledgerStyles.row}>
              <Chip label="按税前算" on={tipBase === 'pre'} onPress={() => setTipBase('pre')} />
              <Chip label="按税后算" on={tipBase === 'post'} onPress={() => setTipBase('post')} />
            </View>
          ) : null}
        </Field>
      </Card>

      {result ? (
        <Card>
          <View style={styles.line}><Text style={styles.lineLabel}>金额</Text><Text style={styles.lineValue}>{formatMoney(result.subtotal, currency)}</Text></View>
          <View style={styles.line}><Text style={styles.lineLabel}>税</Text><Text style={styles.lineValue}>{formatMoney(result.tax, currency)}</Text></View>
          <View style={styles.line}><Text style={styles.lineLabel}>小费</Text><Text style={styles.lineValue}>{formatMoney(result.tip, currency)}</Text></View>
          <View style={[styles.line, styles.totalLine]}><Text style={styles.totalLabel}>合计</Text><Text style={styles.totalValue}>{formatMoney(result.total, currency)}</Text></View>
          {currency !== settings.base ? (
            <Text style={ledgerStyles.hint}>{`≈ ${formatMoney(convert(result.total, currency, settings.base, settings.rates), settings.base)}`}</Text>
          ) : null}
        </Card>
      ) : (
        <Text style={ledgerStyles.hint}>输入金额后，这里会显示加上税和小费的合计。</Text>
      )}
    </LedgerSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  big: { minHeight: 60, fontSize: 26, fontWeight: '600' },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  lineLabel: { color: Colors.light.textSecondary, fontSize: 15 },
  lineValue: { color: Colors.light.text, fontSize: 16, fontWeight: '500' },
  totalLine: { paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.light.border },
  totalLabel: { color: Colors.light.text, fontSize: 16, fontWeight: '600' },
  totalValue: { color: Colors.light.primary, fontSize: 20, fontWeight: '700' },
});
