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
    createdBy: null, tags: [], pending: false, auto: false,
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
    createdAt: '2026-01-01T00:00:00Z', sample: false, ai: false, createdBy: null, tags: [], pending: false, auto: false,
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

/* ---------- 新功能 ---------- */

test('cross-month AA balance counts shared costs and settle-up transfers', async () => {
  const { aaBalance, balanceToSettle } = await import('../src/data/ledger.ts');
  const list = [
    entry({ amount: 100, by: 'a', split: true, date: '2026-11-05' }), // b 欠 a 50
    entry({ amount: 40, by: 'b', split: true, date: '2026-12-01' }), // a 欠 b 20 → 净 b 欠 a 30
    entry({ amount: 10, by: 'b', split: false, date: '2026-12-02' }), // 个人，不算
    entry({ amount: 60, by: 'a', split: true, ratio: 0.25, date: '2026-12-03' }), // b 承担 45 → 75
  ];
  assert.equal(aaBalance(list, settings), 75);
  assert.equal(aaBalance(list, settings, '2026-11-30'), 50);
  assert.deepEqual(balanceToSettle(75), { from: 'b', to: 'a', amount: 75 });
  const settled = [...list, entry({ type: 'settle', amount: 75, by: 'b', split: false, date: '2026-12-10' })];
  assert.equal(aaBalance(settled, settings), 0);
  assert.equal(balanceToSettle(0), null);
});

test('settle-up transfers are neither spending nor income', async () => {
  const { summarize } = await import('../src/data/ledger.ts');
  const s = summarize([entry({ amount: 20 }), entry({ type: 'settle', amount: 500, split: false })], settings);
  assert.equal(s.out, 20);
  assert.equal(s.in, 0);
});

test('recurring costs catch up month by month with stable ids', async () => {
  const { dueRecurring, nextRecurringDate, stableUuid } = await import('../src/data/ledger.ts');
  const rent = {
    id: 'rent', type: 'out' as const, amount: 1800, currency: 'CAD', category: '房租水电', note: '房租', by: 'a' as const,
    split: true, ratio: null, day: 1, startMonth: '2026-10', lastMonth: '2026-10', active: true, reminderId: null,
  };
  const due = dueRecurring([rent], '2026-12-23');
  assert.deepEqual(due.map((d) => d.date), ['2026-11-01', '2026-12-01']);
  assert.equal(due[0].id, stableUuid('rent:2026-11'));
  assert.match(due[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(due[0].id, due[1].id);
  // 这个月的日子还没到就不记
  assert.equal(dueRecurring([{ ...rent, day: 28, lastMonth: '2026-11' }], '2026-12-23').length, 0);
  assert.equal(dueRecurring([{ ...rent, active: false }], '2026-12-23').length, 0);
  assert.equal(nextRecurringDate({ ...rent, lastMonth: '2026-12' }), '2027-01-01');
});

test('search filters by words, people, tags, pending and amount', async () => {
  const { searchEntries, EMPTY_QUERY } = await import('../src/data/ledger.ts');
  const list = [
    entry({ id: '1', note: '火锅', category: '餐饮', by: 'a', createdBy: 'b', tags: ['生日'] }),
    entry({ id: '2', note: '超市', category: '买菜', amount: 86, by: 'b', pending: true }),
    entry({ id: '3', note: '打车', category: '交通', amount: 12, currency: 'USD', by: 'a' }),
  ];
  const ids = (q: Partial<typeof EMPTY_QUERY>) => searchEntries(list, { ...EMPTY_QUERY, ...q }, settings).map((e) => e.id);
  assert.deepEqual(ids({ text: '火锅' }), ['1']);
  assert.deepEqual(ids({ by: 'a' }), ['1', '3']);
  assert.deepEqual(ids({ createdBy: 'b' }), ['1']);
  assert.deepEqual(ids({ tag: '生日' }), ['1']);
  assert.deepEqual(ids({ pendingOnly: true }), ['2']);
  assert.deepEqual(ids({ min: 15 }), ['2', '3']); // 12 USD ≈ 17.4 CAD
  assert.deepEqual(ids({ categories: ['交通', '买菜'] }), ['2', '3']);
});

test('month comparison and category budgets', async () => {
  const { monthChange, biggestCategoryIncrease, categoryBudgetStatus, monthlyTotals } = await import('../src/data/ledger.ts');
  assert.equal(monthChange(120, 100), 0.2);
  assert.equal(monthChange(50, 0), null);
  assert.deepEqual(biggestCategoryIncrease([['餐饮', 300], ['交通', 50]], [['餐饮', 100], ['交通', 80]]), { name: '餐饮', delta: 200 });
  const status = categoryBudgetStatus([['餐饮', 540], ['交通', 20]], { 餐饮: 600, 交通: 100, 娱乐: 50 });
  assert.deepEqual(status.map((s) => [s.name, s.level]), [['餐饮', 'warn'], ['交通', 'ok'], ['娱乐', 'ok']]);
  const months = monthlyTotals([entry({ date: '2026-11-03', amount: 30 }), entry({ date: '2026-12-01', amount: 5, type: 'in' })], '2026-12', 3, settings);
  assert.deepEqual(months, [{ month: '2026-10', out: 0, in: 0 }, { month: '2026-11', out: 30, in: 0 }, { month: '2026-12', out: 0, in: 5 }]);
});

test('csv export escapes cells and blocks spreadsheet formulas', async () => {
  const { toCsv } = await import('../src/data/ledger.ts');
  const csv = toCsv([entry({ note: '=SUM(A1), "hi"', createdBy: 'a', tags: ['旅行'] })], settings, { a: '丁丁', b: '小林' });
  const [header, row] = csv.replace(/^\uFEFF/, '').split('\n');
  assert.ok(header.startsWith('日期,类型,金额'));
  assert.ok(row.includes(`"'=SUM(A1), ""hi"""`));
  assert.ok(row.includes('丁丁'));
});

test('settings keep recurring items, templates and category budgets clean', () => {
  const s = normalizeSettings({
    recurring: [{ id: 'r', type: 'out', amount: 15.99, currency: 'CAD', category: '娱乐', note: 'Netflix', by: 'b', split: true, day: 31, startMonth: '2026-12' }, { id: 'bad', amount: -1 }],
    templates: [{ id: 't', type: 'out', amount: 5.5, currency: 'CAD', category: '餐饮', note: '咖啡', split: false }],
    categoryBudgets: { 餐饮: 600, 坏的: -5 },
  } as never);
  assert.equal(s.recurring.length, 1);
  assert.equal(s.recurring[0].day, 1);
  assert.equal(s.templates[0].note, '咖啡');
  assert.deepEqual(s.categoryBudgets, { 餐饮: 600 });
});
