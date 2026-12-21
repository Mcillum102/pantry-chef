import assert from 'node:assert/strict';
import test from 'node:test';

import {
  allocate,
  calcSplit,
  categoriesOf,
  cleanAiEntries,
  convert,
  evalExpr,
  formatMoney,
  groupByDay,
  inBase,
  isExpr,
  normalizeSettings,
  ratioLabel,
  shiftMonth,
  summarize,
  type LedgerEntry,
} from '../src/data/ledger.ts';

const settings = normalizeSettings(null);

function entry(partial: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: Math.random().toString(36).slice(2), type: 'out', amount: 10, currency: 'CAD', category: '餐饮', note: '',
    date: '2026-12-10', by: 'a', split: true, ratio: null, createdAt: '2026-12-10T10:00:00Z', sample: false, ai: false,
    ...partial,
  };
}

test('amount expressions are evaluated safely', () => {
  assert.equal(evalExpr('45.5+12*2-5'), 64.5);
  assert.equal(Math.round((evalExpr('(86.4+12)*1.05') ?? 0) * 100) / 100, 103.32);
  assert.equal(evalExpr('12×3÷4'), 9);
  assert.equal(evalExpr('１２'), null);
  assert.equal(evalExpr('2+'), null);
  assert.equal(evalExpr('1/0'), null);
  assert.equal(evalExpr('2**3'), null);
  assert.equal(evalExpr('alert(1)'), null);
  assert.equal(evalExpr('((((((((((1))))))))))'), null);
  assert.equal(evalExpr('1'.repeat(100)), null);
  assert.equal(isExpr('12.5'), false);
  assert.equal(isExpr('12+5'), true);
});

test('currency conversion goes through CAD and settings stay sane', () => {
  assert.equal(convert(10, 'CAD', 'CAD', settings.rates), 10);
  assert.ok(Math.abs(convert(10, 'USD', 'CAD', settings.rates) - 14.47) < 1e-9);
  assert.ok(Math.abs(convert(14.47, 'CAD', 'USD', settings.rates) - 10) < 1e-9);
  const odd = normalizeSettings({ base: 'XXX', rates: { USD: -3, EUR: 1.6, 'ab': 4 } });
  assert.equal(odd.base, 'CAD');
  assert.equal(odd.rates.USD, 1.447);
  assert.equal(odd.rates.EUR, 1.6);
  assert.equal(odd.rates.CAD, 1);
  assert.equal(formatMoney(1234.5, 'CAD'), '$1,234.50');
  assert.equal(formatMoney(-3, 'USD'), '−US$3.00');
  assert.equal(formatMoney(1200, 'JPY'), 'JP¥1,200');
});

test('custom categories are merged without duplicates', () => {
  const s = normalizeSettings({ customCategories: { out: ['猫粮', '餐饮', ' '], in: [] } });
  const list = categoriesOf('out', s);
  assert.ok(list.includes('猫粮'));
  assert.equal(list.filter((c) => c === '餐饮').length, 1);
});

test('summary converts currencies and settles unequal AA shares', () => {
  const rows = [
    entry({ amount: 100, by: 'a', split: true, ratio: 0.3 }), // a 付 100，a 承担 30
    entry({ amount: 50, by: 'b', split: true, ratio: null }), // b 付 50，平分
    entry({ amount: 40, by: 'a', split: false }), // 个人开销
  ];
  const sum = summarize(rows, settings);
  assert.equal(sum.out, 190);
  assert.equal(sum.shared, 150);
  // a 的负担 = 30 + 25 = 55，a 付了 100 → b 要转给 a 45
  assert.deepEqual(sum.settle && { from: sum.settle.from, to: sum.settle.to, amount: Math.round(sum.settle.amount * 100) / 100 }, { from: 'b', to: 'a', amount: 45 });
  assert.equal(Math.round(sum.owes.a + sum.owes.b), 150);
  const usd = summarize([entry({ amount: 10, currency: 'USD' })], settings);
  assert.ok(Math.abs(usd.out - 14.47) < 1e-9);
  assert.equal(inBase(entry({ amount: 350, currency: 'MXN' }), settings), 350 * 0.0725);
  assert.equal(summarize([], settings).settle, null);
  assert.equal(ratioLabel({ ratio: 0.3 }), 'AA 30/70');
  assert.equal(ratioLabel({ ratio: null }), 'AA');
});

test('allocate splits to the cent and always sums to the total', () => {
  assert.deepEqual(allocate(10, [1, 1, 1]), [3.34, 3.33, 3.33]);
  const shares = allocate(139.7, [42.33, 67.74, 29.63]);
  assert.equal(Math.round(shares.reduce((a, b) => a + b, 0) * 100) / 100, 139.7);
  assert.deepEqual(allocate(1200, [1, 1, 1], 0), [400, 400, 400]);
  assert.deepEqual(allocate(0, [1, 2]), [0, 0]);
});

test('split calculator: tax and tip, equal and by-item', () => {
  const equal = calcSplit({
    mode: 'equal', currency: 'CAD', subtotal: 120, tax: { value: 5, unit: 'percent' },
    tip: { value: 18, unit: 'percent', base: 'pre' }, people: 3,
  });
  assert.ok(equal);
  assert.equal(equal.total, 147.6);
  assert.deepEqual(equal.shares, [49.2, 49.2, 49.2]);

  const post = calcSplit({
    mode: 'equal', currency: 'CAD', subtotal: 100, tax: { value: 12, unit: 'percent' },
    tip: { value: 10, unit: 'percent', base: 'post' }, people: 2,
  });
  assert.equal(post?.total, 123.2);

  const items = calcSplit({
    mode: 'items', currency: 'CAD', subtotal: 0, tax: { value: 5, unit: 'percent' },
    tip: { value: 0, unit: 'amount', base: 'pre' }, people: 3,
    items: { amounts: [30, 50, 10], shared: 40 },
  });
  assert.ok(items);
  assert.equal(items.subtotal, 130);
  assert.equal(Math.round(items.shares.reduce((a, b) => a + b, 0) * 100) / 100, items.total);

  assert.equal(calcSplit({ mode: 'equal', currency: 'CAD', subtotal: 0, tax: { value: 0, unit: 'amount' }, tip: { value: 0, unit: 'amount', base: 'pre' }, people: 2 }), null);
});

test('entries group by day, newest first', () => {
  const groups = groupByDay([
    entry({ date: '2026-12-01', id: 'x' }),
    entry({ date: '2026-12-05', id: 'y', createdAt: '2026-12-05T08:00:00Z' }),
    entry({ date: '2026-12-05', id: 'z', createdAt: '2026-12-05T20:00:00Z' }),
  ]);
  assert.deepEqual(groups.map((g) => g.date), ['2026-12-05', '2026-12-01']);
  assert.equal(groups[0].entries[0].id, 'z');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});

test('AI entries are validated, clamped and never trusted', () => {
  const ctx = { today: '2026-12-20', me: 'b' as const, settings };
  const out = cleanAiEntries({
    entries: [
      { type: 'out', amount: 12.5, currency: 'usd', category: '餐饮', note: '咖啡', date: '2026-12-19', by: 'a', split: true },
      { type: 'out', amount: -5, currency: 'CAD', category: '餐饮' },
      { type: 'out', amount: 'abc' },
      { type: 'in', amount: 3000, currency: 'ZZZ', category: '工资', date: '2027-05-01', by: 'x' },
      { type: 'out', amount: 9, category: '猫粮', note: '<img src=x onerror=alert(1)>' },
      'junk',
      null,
    ],
  }, ctx);
  assert.equal(out.length, 3);
  assert.equal(out[0].currency, 'USD');
  assert.equal(out[1].currency, 'CAD');
  assert.equal(out[1].date, '2026-12-20');
  assert.equal(out[1].by, 'b');
  assert.equal(out[1].split, false);
  assert.equal(out[2].isNewCategory, true);
  assert.equal(cleanAiEntries('nope', ctx).length, 0);
  assert.equal(cleanAiEntries({ entries: 5 }, ctx).length, 0);
});

test('统计图数据：每天支出与分类占比', async () => {
  const { dailyTotals, categoryShares } = await import('../src/data/ledger.ts');
  const settings = { base: 'CAD', rates: { CAD: 1, USD: 1.5 } };
  const mk = (date: string, amount: number, currency = 'CAD', type: 'out' | 'in' = 'out') => ({
    id: date + amount, type, amount, currency, category: '餐饮', note: '', date, by: 'a' as const, split: false, ratio: null,
    createdAt: '2026-01-01T00:00:00Z', sample: false, ai: false,
  });
  const totals = dailyTotals([mk('2026-02-01', 10), mk('2026-02-01', 10, 'USD'), mk('2026-02-28', 5), mk('2026-02-14', 99, 'CAD', 'in'), mk('2026-03-01', 7)], '2026-02', settings);
  assert.equal(totals.length, 28);
  assert.equal(totals[0], 25);
  assert.equal(totals[27], 5);
  assert.equal(totals[13], 0);
  const shares = categoryShares([['a', 1], ['b', 1], ['c', 1], ['d', 1], ['e', 1], ['f', 1], ['g', 1], ['其他', 1]], 3);
  assert.equal(shares.length, 4);
  assert.equal(shares.reduce((s, i) => s + i.percent, 0), 100);
  assert.equal(shares[3].name, '其他');
  assert.equal(shares[3].value, 5);
  assert.deepEqual(categoryShares([]), []);
});
