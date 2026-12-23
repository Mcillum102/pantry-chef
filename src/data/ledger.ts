// 记账的数据结构和计算（纯函数，不依赖 React / Supabase，方便测试）
// 金额一律用「原始币种」存；换算成结算币种只在显示和统计时做。
// 日期用本地日期字符串 YYYY-MM-DD。

export type MemberId = 'a' | 'b';
/** settle：AA 结清的转账（by 转给另一个人），不算支出也不算收入 */
export type LedgerType = 'out' | 'in' | 'settle';
/** 记一笔时能选的类型（结清只从 AA 卡片里记） */
export type EntryKind = 'out' | 'in';

export type LedgerEntry = {
  id: string;
  type: LedgerType;
  /** 原始币种下的金额，永远是正数 */
  amount: number;
  currency: string;
  category: string;
  note: string;
  date: string;
  /** 谁付的 / 谁收的 */
  by: MemberId;
  /** 是否按 AA 算进共同开销（只对支出有意义） */
  split: boolean;
  /** AA 时「成员 a」承担的比例，0–1；null 表示平分 */
  ratio: number | null;
  createdAt: string;
  /** 示例数据，可以一键清掉 */
  sample: boolean;
  /** 是 AI 识别出来的 */
  ai: boolean;
  /** 谁记的这笔；旧数据和自动记的是 null */
  createdBy: MemberId | null;
  /** 标签 / 专题，比如「旅行」「搬家」 */
  tags: string[];
  /** 待报销 / 待退款：钱还没回来 */
  pending: boolean;
  /** 固定开销自动记的 */
  auto: boolean;
};

/** 每月固定开销：到了那天自动记一笔 */
export type RecurringItem = {
  id: string;
  type: EntryKind;
  amount: number;
  currency: string;
  category: string;
  note: string;
  by: MemberId;
  split: boolean;
  ratio: number | null;
  /** 每月几号（1–28） */
  day: number;
  /** 从哪个月开始（YYYY-MM） */
  startMonth: string;
  /** 已经记到哪个月了（YYYY-MM）；null 表示还没记过 */
  lastMonth: string | null;
  active: boolean;
  /** 同步建的每月提醒的 id（在「提醒」里） */
  reminderId: string | null;
};

/** 常用模板：一键记一笔 */
export type LedgerTemplate = {
  id: string;
  type: EntryKind;
  amount: number;
  currency: string;
  category: string;
  note: string;
  split: boolean;
};

export type LedgerSettings = {
  /** 结算币种，默认加币 */
  base: string;
  /** 每 1 单位该币种折合多少加币（CAD 固定为 1） */
  rates: Record<string, number>;
  ratesAt: string | null;
  ratesNote: string | null;
  customCategories: { out: string[]; in: string[] };
  /** 每月预算，按结算币种计；0 表示没设 */
  budget: number;
  recurring: RecurringItem[];
  templates: LedgerTemplate[];
  /** 分类每月预算（结算币种） */
  categoryBudgets: Record<string, number>;
};

/* ---------- 币种和汇率 ---------- */

export const ANCHOR = 'CAD';
export const DEFAULT_BASE = 'CAD';

/** 默认汇率（每 1 单位折合多少加币，大致值）。可以在「汇率」里手动改，或让 AI 联网查。 */
export const DEFAULT_RATES: Record<string, number> = {
  CAD: 1, USD: 1.447, EUR: 1.55, GBP: 1.86, CNY: 0.215, HKD: 0.184, JPY: 0.0089,
  MXN: 0.0725, AUD: 0.93, KRW: 0.00108, TWD: 0.0432, THB: 0.042,
};

export const CURRENCY_NAMES: Record<string, string> = {
  CAD: '加币', USD: '美元', EUR: '欧元', GBP: '英镑', CNY: '人民币', HKD: '港币', JPY: '日元',
  MXN: '墨西哥比索', AUD: '澳元', KRW: '韩元', TWD: '新台币', THB: '泰铢',
};

export const CURRENCY_SYMBOLS: Record<string, string> = {
  CAD: '$', USD: 'US$', EUR: '€', GBP: '£', CNY: '¥', HKD: 'HK$', JPY: 'JP¥', MXN: 'MX$', AUD: 'A$',
  KRW: '₩', TWD: 'NT$', THB: '฿',
};

/** 没有小数的币种 */
const ZERO_DECIMALS = new Set(['JPY', 'KRW']);

export function decimalsOf(currency: string) {
  return ZERO_DECIMALS.has(currency) ? 0 : 2;
}

export function round(value: number, digits = 2) {
  const k = 10 ** digits;
  return Math.round((value + Number.EPSILON) * k) / k;
}

export function isCurrencyCode(code: string) {
  return /^[A-Z]{3}$/.test(code);
}

export const BLANK_SETTINGS: LedgerSettings = {
  base: DEFAULT_BASE,
  rates: { ...DEFAULT_RATES },
  ratesAt: null,
  ratesNote: null,
  customCategories: { out: [], in: [] },
  budget: 0,
  recurring: [],
  templates: [],
  categoryBudgets: {},
};

/** 合并默认汇率：保证 CAD = 1，并且常见币种都有值 */
export function normalizeSettings(raw: Partial<LedgerSettings> | null | undefined): LedgerSettings {
  const rates: Record<string, number> = { ...DEFAULT_RATES };
  for (const [code, value] of Object.entries(raw?.rates ?? {})) {
    if (isCurrencyCode(code) && Number.isFinite(value) && value > 0) rates[code] = value;
  }
  rates[ANCHOR] = 1;
  const base = raw?.base && isCurrencyCode(raw.base) && rates[raw.base] ? raw.base : DEFAULT_BASE;
  const clean = (list: unknown) => Array.isArray(list)
    ? [...new Set(list.map((v) => String(v).trim()).filter((v) => v && v.length <= 8))].slice(0, 30)
    : [];
  return {
    base,
    rates,
    ratesAt: raw?.ratesAt ?? null,
    ratesNote: raw?.ratesNote ?? null,
    customCategories: { out: clean(raw?.customCategories?.out), in: clean(raw?.customCategories?.in) },
    budget: Number.isFinite(raw?.budget) && (raw?.budget ?? 0) > 0 ? Number(raw?.budget) : 0,
    recurring: cleanRecurring(raw?.recurring),
    templates: cleanTemplates(raw?.templates),
    categoryBudgets: cleanCategoryBudgets(raw?.categoryBudgets),
  };
}

const isMember = (v: unknown): v is MemberId => v === 'a' || v === 'b';
const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const cleanText = (v: unknown, max: number) => String(v ?? '').replace(/[\r\n]/g, ' ').trim().slice(0, max);

function cleanRecurring(raw: unknown): RecurringItem[] {
  if (!Array.isArray(raw)) return [];
  const out: RecurringItem[] = [];
  for (const item of raw.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const amount = round(Number(r.amount), 2);
    const currency = String(r.currency ?? '');
    if (!(amount > 0) || !isCurrencyCode(currency) || typeof r.id !== 'string' || !isMonth(r.startMonth)) continue;
    const day = Math.round(Number(r.day));
    out.push({
      id: r.id,
      type: r.type === 'in' ? 'in' : 'out',
      amount,
      currency,
      category: cleanText(r.category, 8) || '其他',
      note: cleanText(r.note, 40),
      by: isMember(r.by) ? r.by : 'a',
      split: r.type !== 'in' && r.split !== false,
      ratio: typeof r.ratio === 'number' && r.ratio > 0 && r.ratio < 1 ? r.ratio : null,
      day: day >= 1 && day <= 28 ? day : 1,
      startMonth: r.startMonth,
      lastMonth: isMonth(r.lastMonth) ? r.lastMonth : null,
      active: r.active !== false,
      reminderId: typeof r.reminderId === 'string' ? r.reminderId : null,
    });
  }
  return out;
}

function cleanTemplates(raw: unknown): LedgerTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: LedgerTemplate[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    const amount = round(Number(t.amount), 2);
    const currency = String(t.currency ?? '');
    if (!(amount > 0) || !isCurrencyCode(currency) || typeof t.id !== 'string') continue;
    out.push({
      id: t.id,
      type: t.type === 'in' ? 'in' : 'out',
      amount,
      currency,
      category: cleanText(t.category, 8) || '其他',
      note: cleanText(t.note, 40),
      split: t.type !== 'in' && t.split === true,
    });
  }
  return out;
}

function cleanCategoryBudgets(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [name, value] of Object.entries(raw as Record<string, unknown>).slice(0, 40)) {
    const key = cleanText(name, 8);
    const n = round(Number(value), 2);
    if (key && n > 0 && n < 100_000_000) out[key] = n;
  }
  return out;
}

export function convert(amount: number, from: string, to: string, rates: Record<string, number>) {
  if (from === to) return amount;
  const a = rates[from];
  const b = rates[to];
  if (!(a > 0) || !(b > 0)) return amount;
  return (amount * a) / b;
}

export function hasRate(currency: string, rates: Record<string, number>) {
  return rates[currency] > 0;
}

/** 一条记录折合成结算币种 */
export function inBase(entry: Pick<LedgerEntry, 'amount' | 'currency'>, settings: Pick<LedgerSettings, 'base' | 'rates'>) {
  return convert(entry.amount, entry.currency, settings.base, settings.rates);
}

export function formatMoney(value: number, currency: string, opts: { sign?: boolean } = {}) {
  const digits = decimalsOf(currency);
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const abs = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const sign = value < 0 ? '−' : opts.sign && value > 0 ? '+' : '';
  return `${sign}${symbol}${abs}`;
}

/** 非结算币种的原始金额，例如「25.00 USD」 */
export function formatOriginal(amount: number, currency: string) {
  const digits = decimalsOf(currency);
  return `${amount.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${currency}`;
}

/* ---------- 分类 ---------- */

export const DEFAULT_CATEGORIES: Record<EntryKind, readonly string[]> = {
  out: ['餐饮', '买菜', '交通', '购物', '娱乐', '旅行', '房租水电', '礼物', '医疗', '其他'],
  in: ['工资', '红包', '退款', '其他'],
};

export function categoriesOf(type: EntryKind, settings: Pick<LedgerSettings, 'customCategories'>) {
  return [...new Set([...DEFAULT_CATEGORIES[type], ...settings.customCategories[type]])];
}

/* ---------- 金额算式：45.5+12*2-5、(86.4+12)*1.05 ---------- */

const MAX_EXPR = 80;

/**
 * 安全地算一个只含数字和 + − × ÷ ( ) 的算式。
 * 不用 eval：自己写的递归下降解析。失败返回 null。
 */
export function evalExpr(input: string): number | null {
  const s = input
    .replace(/[×xX＊*]/g, '*')
    .replace(/[÷／/]/g, '/')
    .replace(/[−–—－]/g, '-')
    .replace(/＋/g, '+')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[,，\s$¥€£]/g, '');
  if (!s || s.length > MAX_EXPR || !/^[0-9.+\-*/()]+$/.test(s)) return null;
  let i = 0;
  let depth = 0;

  function number(): number | null {
    const start = i;
    while (i < s.length && /[0-9.]/.test(s[i])) i += 1;
    const text = s.slice(start, i);
    if (!text || text.split('.').length > 2 || text === '.') return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }
  function factor(): number | null {
    if (s[i] === '-') { i += 1; const v = factor(); return v === null ? null : -v; }
    if (s[i] === '+') { i += 1; return factor(); }
    if (s[i] === '(') {
      depth += 1;
      if (depth > 8) return null;
      i += 1;
      const v = expr();
      if (v === null || s[i] !== ')') return null;
      i += 1;
      depth -= 1;
      return v;
    }
    return number();
  }
  function term(): number | null {
    let v = factor();
    while (v !== null && (s[i] === '*' || s[i] === '/')) {
      const op = s[i];
      i += 1;
      const r = factor();
      if (r === null) return null;
      if (op === '/' && r === 0) return null;
      v = op === '*' ? v * r : v / r;
    }
    return v;
  }
  function expr(): number | null {
    let v = term();
    while (v !== null && (s[i] === '+' || s[i] === '-')) {
      const op = s[i];
      i += 1;
      const r = term();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }

  const result = expr();
  if (result === null || i !== s.length || !Number.isFinite(result)) return null;
  return result;
}

/** 输入里有运算符（不只是一个数字） */
export function isExpr(input: string) {
  return /[+*/×÷xX＋＊（）()]/.test(input) || /.-/.test(input.replace(/\s/g, ''));
}

/* ---------- AA 结算 ---------- */

export function ratioOf(entry: Pick<LedgerEntry, 'ratio'>) {
  const r = entry.ratio;
  return typeof r === 'number' && r > 0 && r < 1 ? r : 0.5;
}

export function ratioLabel(entry: Pick<LedgerEntry, 'ratio'>) {
  const r = ratioOf(entry);
  if (Math.abs(r - 0.5) < 0.0005) return 'AA';
  const a = Math.round(r * 100);
  return `AA ${a}/${100 - a}`;
}

export type MonthSummary = {
  out: number;
  in: number;
  net: number;
  /** 本月 AA 的共同开销合计 */
  shared: number;
  paid: Record<MemberId, number>;
  /** 每人在共同开销里应承担多少 */
  owes: Record<MemberId, number>;
  /** 结算：谁转给谁多少；null 表示已经平了 */
  settle: { from: MemberId; to: MemberId; amount: number } | null;
  byCategory: [string, number][];
};

export function sumBase(entries: readonly LedgerEntry[], settings: Pick<LedgerSettings, 'base' | 'rates'>) {
  return entries.reduce((total, entry) => total + inBase(entry, settings), 0);
}

/** 一批记录的合计、各人付的、AA 部分、分类，选中统计和月度汇总共用 */
export function summarize(entries: readonly LedgerEntry[], settings: Pick<LedgerSettings, 'base' | 'rates'>): MonthSummary {
  const outs = entries.filter((e) => e.type === 'out');
  const ins = entries.filter((e) => e.type === 'in');
  const out = sumBase(outs, settings);
  const incoming = sumBase(ins, settings);
  const paid: Record<MemberId, number> = { a: 0, b: 0 };
  const owes: Record<MemberId, number> = { a: 0, b: 0 };
  let shared = 0;
  let sharedPaidA = 0;
  let burdenA = 0;
  const cats = new Map<string, number>();
  for (const e of outs) {
    const v = inBase(e, settings);
    paid[e.by] += v;
    cats.set(e.category || '其他', (cats.get(e.category || '其他') ?? 0) + v);
    if (e.split) {
      shared += v;
      if (e.by === 'a') sharedPaidA += v;
      burdenA += v * ratioOf(e);
    }
  }
  owes.a = burdenA;
  owes.b = shared - burdenA;
  const diff = round(sharedPaidA - burdenA); // >0：a 多付了，b 要转给 a
  const settle = Math.abs(diff) < 0.005
    ? null
    : diff > 0
      ? { from: 'b' as const, to: 'a' as const, amount: diff }
      : { from: 'a' as const, to: 'b' as const, amount: -diff };
  return {
    out, in: incoming, net: incoming - out, shared, paid, owes, settle,
    byCategory: [...cats.entries()].sort((x, y) => y[1] - x[1]),
  };
}

/* ---------- 分账计算器：税 / 小费 / 按人分 ---------- */

export type SplitMode = 'equal' | 'items';

export type SplitInput = {
  mode: SplitMode;
  currency: string;
  /** 平均分：账单小计；按各自点的：用 items 的合计 */
  subtotal: number;
  tax: { value: number; unit: 'percent' | 'amount' };
  tip: { value: number; unit: 'percent' | 'amount'; base: 'pre' | 'post' };
  /** 平均分时的人数 */
  people: number;
  /** 按各自点的：每人点了多少；shared 是大家一起吃的，平摊 */
  items?: { amounts: number[]; shared: number };
};

export type SplitResult = {
  subtotal: number;
  tax: number;
  tip: number;
  total: number;
  /** 每人应付，加起来正好等于 total（用最大余数法分到分） */
  shares: number[];
};

/** 把 total 按 weights 分成若干份，每份精确到币种的最小单位，加起来正好等于 total */
export function allocate(total: number, weights: readonly number[], digits = 2): number[] {
  const unit = 10 ** digits;
  const cents = Math.round(total * unit);
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  if (!(sum > 0)) {
    const each = Math.floor(cents / weights.length);
    const out = weights.map(() => each);
    let rest = cents - each * weights.length;
    for (let i = 0; rest > 0; i = (i + 1) % out.length, rest -= 1) out[i] += 1;
    return out.map((c) => c / unit);
  }
  const exact = weights.map((w) => (cents * w) / sum);
  const floors = exact.map(Math.floor);
  let rest = cents - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => [v - Math.floor(v), i] as const).sort((x, y) => y[0] - x[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest -= 1) floors[order[k][1]] += 1;
  return floors.map((c) => c / unit);
}

export function calcSplit(input: SplitInput): SplitResult | null {
  const digits = decimalsOf(input.currency);
  const people = Math.max(1, Math.floor(input.people));
  let subtotal = input.subtotal;
  let weights: number[];
  if (input.mode === 'items') {
    const items = input.items ?? { amounts: [], shared: 0 };
    if (!items.amounts.length) return null;
    const own = items.amounts.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
    const shared = Number.isFinite(items.shared) && items.shared > 0 ? items.shared : 0;
    subtotal = own.reduce((a, b) => a + b, 0) + shared;
    const ownTotal = own.reduce((a, b) => a + b, 0);
    // 共享的菜平摊；每个人的权重 = 自己点的 + 共享的平均份
    weights = own.map((v) => v + shared / own.length);
    if (!(ownTotal + shared > 0)) return null;
  } else {
    weights = Array.from({ length: people }, () => 1);
  }
  if (!(subtotal > 0) || !Number.isFinite(subtotal)) return null;
  const tax = input.tax.unit === 'percent' ? (subtotal * input.tax.value) / 100 : input.tax.value;
  const tipBase = input.tip.base === 'post' ? subtotal + tax : subtotal;
  const tip = input.tip.unit === 'percent' ? (tipBase * input.tip.value) / 100 : input.tip.value;
  if (!Number.isFinite(tax) || !Number.isFinite(tip) || tax < 0 || tip < 0) return null;
  const total = round(subtotal + tax + tip, digits);
  return {
    subtotal: round(subtotal, digits),
    tax: round(tax, digits),
    tip: round(tip, digits),
    total,
    shares: allocate(total, weights, digits),
  };
}

/* ---------- 月份 ---------- */

export function monthOf(date: string) {
  return date.slice(0, 7);
}

export function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthLabel(month: string) {
  const [y, m] = month.split('-').map(Number);
  return `${y}年${m}月`;
}

export function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** 按日期分组，日期新的在前；同一天里新建的在前 */
export function groupByDay(entries: readonly LedgerEntry[]) {
  const sorted = [...entries].sort((x, y) => (x.date === y.date ? y.createdAt.localeCompare(x.createdAt) : y.date.localeCompare(x.date)));
  const groups: { date: string; entries: LedgerEntry[] }[] = [];
  for (const entry of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.date === entry.date) last.entries.push(entry);
    else groups.push({ date: entry.date, entries: [entry] });
  }
  return groups;
}

/* ---------- 智能记账：校验 AI 返回的内容 ---------- */

export type AiLedgerEntry = {
  type: EntryKind;
  amount: number;
  currency: string;
  category: string;
  note: string;
  date: string;
  /** 谁付的：a / b */
  by: MemberId;
  split: boolean;
  isNewCategory: boolean;
};

/** AI 返回什么都不能直接信：逐条校验、夹紧，不合格的丢掉 */
export function cleanAiEntries(
  raw: unknown,
  ctx: { today: string; me: MemberId; settings: LedgerSettings },
): AiLedgerEntry[] {
  const list = Array.isArray((raw as { entries?: unknown })?.entries) ? (raw as { entries: unknown[] }).entries : [];
  const out: AiLedgerEntry[] = [];
  for (const item of list.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Record<string, unknown>;
    const type: EntryKind = e.type === 'in' ? 'in' : 'out';
    const amount = round(Number(e.amount), 2);
    if (!(amount > 0) || amount > 100_000_000) continue;
    const currencyRaw = String(e.currency ?? '').toUpperCase();
    const currency = isCurrencyCode(currencyRaw) && ctx.settings.rates[currencyRaw] ? currencyRaw : ctx.settings.base;
    const known = categoriesOf(type, ctx.settings);
    const categoryRaw = String(e.category ?? '').trim().slice(0, 8);
    const category = categoryRaw || '其他';
    const date = typeof e.date === 'string' && isValidDate(e.date) && e.date <= ctx.today ? e.date : ctx.today;
    out.push({
      type,
      amount,
      currency,
      category,
      note: String(e.note ?? '').trim().slice(0, 40),
      date,
      by: e.by === 'a' || e.by === 'b' ? e.by : ctx.me,
      split: type === 'out' && e.split !== false,
      isNewCategory: !known.includes(category),
    });
  }
  return out;
}

/* ---------- 统计图用的数据 ---------- */

/** 某个月每天的支出合计（折合结算币种）；下标 0 是 1 号 */
export function dailyTotals(
  entries: readonly LedgerEntry[],
  month: string,
  settings: Pick<LedgerSettings, 'base' | 'rates'>,
) {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const totals = Array.from({ length: days }, () => 0);
  for (const e of entries) {
    if (e.type !== 'out' || monthOf(e.date) !== month) continue;
    const day = Number(e.date.slice(8, 10));
    if (day >= 1 && day <= days) totals[day - 1] += inBase(e, settings);
  }
  return totals;
}

/** 分类占比：前 limit 个单独列出，其余合并成「其他」；占比取整后保证加起来是 100 */
export function categoryShares(byCategory: readonly [string, number][], limit = 6) {
  const total = byCategory.reduce((sum, [, v]) => sum + v, 0);
  if (!(total > 0)) return [];
  const head = byCategory.slice(0, limit);
  const rest = byCategory.slice(limit).reduce((sum, [, v]) => sum + v, 0);
  const merged: [string, number][] = head.map(([n, v]) => [n, v]);
  if (rest > 0) {
    const other = merged.find(([n]) => n === '其他');
    if (other) other[1] += rest;
    else merged.push(['其他', rest]);
  }
  const items = merged.map(([name, value]) => ({ name, value, fraction: value / total, percent: Math.floor((value / total) * 100) }));
  // 最大余数法补齐到 100
  let left = 100 - items.reduce((sum, i) => sum + i.percent, 0);
  const order = items.map((i, idx) => [i.fraction * 100 - i.percent, idx] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left -= 1) items[order[k][1]].percent += 1;
  return items;
}

/* ---------- AA：跨月累计和结清 ---------- */

/**
 * 截止到某天（含）的 AA 累计：正数表示 b 欠 a，负数表示 a 欠 b。
 * 共同开销里对方应承担的部分算对方欠付款人的；结清转账反过来抵掉。
 */
export function aaBalance(
  entries: readonly LedgerEntry[],
  settings: Pick<LedgerSettings, 'base' | 'rates'>,
  untilDate?: string,
) {
  let net = 0;
  for (const e of entries) {
    if (untilDate && e.date > untilDate) continue;
    const v = inBase(e, settings);
    if (e.type === 'out' && e.split) {
      const shareA = v * ratioOf(e);
      net += e.by === 'a' ? v - shareA : -shareA;
    } else if (e.type === 'settle') {
      // a 转给 b：a 少欠 / b 多欠 a
      net += e.by === 'a' ? v : -v;
    }
  }
  return round(net);
}

/** 累计结果换成「谁转给谁多少」；平了返回 null */
export function balanceToSettle(net: number): { from: MemberId; to: MemberId; amount: number } | null {
  if (Math.abs(net) < 0.005) return null;
  return net > 0 ? { from: 'b', to: 'a', amount: round(net) } : { from: 'a', to: 'b', amount: round(-net) };
}

/* ---------- 统计：环比、月度趋势、年度总结、分类预算 ---------- */

export function monthOut(entries: readonly LedgerEntry[], month: string, settings: Pick<LedgerSettings, 'base' | 'rates'>) {
  return sumBase(entries.filter((e) => e.type === 'out' && monthOf(e.date) === month), settings);
}

/** 和上个月比：变化比例（上月是 0 时返回 null） */
export function monthChange(current: number, previous: number) {
  if (!(previous > 0)) return null;
  return (current - previous) / previous;
}

/** 本月比上月涨得最多的分类 */
export function biggestCategoryIncrease(
  current: readonly [string, number][],
  previous: readonly [string, number][],
) {
  const prev = new Map(previous);
  let best: { name: string; delta: number } | null = null;
  for (const [name, value] of current) {
    const delta = value - (prev.get(name) ?? 0);
    if (delta > 0.005 && (!best || delta > best.delta)) best = { name, delta };
  }
  return best;
}

/** 截止到 endMonth 的最近 count 个月，每月支出和收入 */
export function monthlyTotals(
  entries: readonly LedgerEntry[],
  endMonth: string,
  count: number,
  settings: Pick<LedgerSettings, 'base' | 'rates'>,
) {
  const months = Array.from({ length: count }, (_, i) => shiftMonth(endMonth, i - count + 1));
  const index = new Map(months.map((m, i) => [m, i]));
  const out = months.map(() => 0);
  const income = months.map(() => 0);
  for (const e of entries) {
    const i = index.get(monthOf(e.date));
    if (i === undefined) continue;
    if (e.type === 'out') out[i] += inBase(e, settings);
    else if (e.type === 'in') income[i] += inBase(e, settings);
  }
  return months.map((month, i) => ({ month, out: out[i], in: income[i] }));
}

export function yearSummary(entries: readonly LedgerEntry[], year: number, settings: Pick<LedgerSettings, 'base' | 'rates'>) {
  const prefix = `${year}-`;
  const list = entries.filter((e) => e.date.startsWith(prefix));
  const summary = summarize(list, settings);
  const months = monthlyTotals(entries, `${year}-12`, 12, settings);
  const outs = list.filter((e) => e.type === 'out');
  const biggest = outs.reduce<LedgerEntry | null>((best, e) => (!best || inBase(e, settings) > inBase(best, settings) ? e : best), null);
  const topMonth = months.reduce<{ month: string; out: number } | null>((best, m) => (m.out > 0 && (!best || m.out > best.out) ? m : best), null);
  const activeMonths = months.filter((m) => m.out > 0).length;
  return {
    ...summary,
    count: list.length,
    months,
    biggest,
    topMonth,
    avgMonthly: activeMonths ? summary.out / activeMonths : 0,
  };
}

export type BudgetStatus = { name: string; budget: number; spent: number; ratio: number; level: 'ok' | 'warn' | 'over' };

export function categoryBudgetStatus(byCategory: readonly [string, number][], budgets: Record<string, number>): BudgetStatus[] {
  const spent = new Map(byCategory);
  return Object.entries(budgets)
    .map(([name, budget]) => {
      const value = spent.get(name) ?? 0;
      const ratio = budget > 0 ? value / budget : 0;
      return { name, budget, spent: value, ratio, level: ratio > 1 ? 'over' as const : ratio >= 0.8 ? 'warn' as const : 'ok' as const };
    })
    .sort((x, y) => y.ratio - x.ratio);
}

/* ---------- 固定开销 ---------- */

/** 由字符串算出固定的 UUID：两台手机同时补记同一个月，生成的 id 一样，数据库里不会重复 */
export function stableUuid(seed: string) {
  const hashes = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b].map((start, k) => {
    let h = start >>> 0;
    for (let i = 0; i < seed.length; i += 1) {
      h ^= seed.charCodeAt(i) + k * 31;
      h = Math.imul(h, 0x01000193) >>> 0;
      h ^= h >>> 13;
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  });
  const hex = hashes.join('');
  // 标成 v4 / RFC 4122 变体，Postgres 的 uuid 类型接受任何格式正确的值
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function recurringDate(month: string, day: number) {
  return `${month}-${String(Math.min(Math.max(1, day), 28)).padStart(2, '0')}`;
}

/** 到今天为止还没记的固定开销（每个月一笔，从 startMonth 或上次记到的下一个月开始；最多往回补 12 个月） */
export function dueRecurring(items: readonly RecurringItem[], today: string) {
  const due: { item: RecurringItem; month: string; date: string; id: string }[] = [];
  const thisMonth = monthOf(today);
  for (const item of items) {
    if (!item.active) continue;
    let month = item.lastMonth ? shiftMonth(item.lastMonth, 1) : item.startMonth;
    if (month < item.startMonth) month = item.startMonth;
    const earliest = shiftMonth(thisMonth, -11);
    if (month < earliest) month = earliest;
    for (; month <= thisMonth; month = shiftMonth(month, 1)) {
      const date = recurringDate(month, item.day);
      if (date > today) break;
      due.push({ item, month, date, id: stableUuid(`${item.id}:${month}`) });
    }
  }
  return due;
}

/** 下一次自动记账的日期（到期的会在打开 App 时补记，所以这里总是之后的那次） */
export function nextRecurringDate(item: Pick<RecurringItem, 'day' | 'startMonth' | 'lastMonth'>) {
  const month = item.lastMonth ? shiftMonth(item.lastMonth, 1) : item.startMonth;
  return recurringDate(month < item.startMonth ? item.startMonth : month, item.day);
}

/* ---------- 搜索、标签 ---------- */

export type LedgerQuery = {
  text: string;
  types: LedgerType[];
  categories: string[];
  by: MemberId | null;
  createdBy: MemberId | null;
  tag: string | null;
  pendingOnly: boolean;
  from: string | null;
  to: string | null;
  min: number | null;
  max: number | null;
};

export const EMPTY_QUERY: LedgerQuery = {
  text: '', types: [], categories: [], by: null, createdBy: null, tag: null, pendingOnly: false, from: null, to: null, min: null, max: null,
};

export function searchEntries(entries: readonly LedgerEntry[], q: LedgerQuery, settings: Pick<LedgerSettings, 'base' | 'rates'>) {
  const words = q.text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((e) => {
    if (q.types.length && !q.types.includes(e.type)) return false;
    if (q.categories.length && !q.categories.includes(e.category)) return false;
    if (q.by && e.by !== q.by) return false;
    if (q.createdBy && e.createdBy !== q.createdBy) return false;
    if (q.tag && !e.tags.includes(q.tag)) return false;
    if (q.pendingOnly && !e.pending) return false;
    if (q.from && e.date < q.from) return false;
    if (q.to && e.date > q.to) return false;
    const v = inBase(e, settings);
    if (q.min !== null && v < q.min - 0.005) return false;
    if (q.max !== null && v > q.max + 0.005) return false;
    if (words.length) {
      const hay = `${e.note} ${e.category} ${e.tags.join(' ')} ${e.amount} ${e.currency}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export function cleanTag(raw: string) {
  return raw.replace(/^#+/, '').replace(/[\s,，#]/g, '').slice(0, 10);
}

/** 所有用过的标签，最近用过的在前 */
export function allTags(entries: readonly LedgerEntry[]) {
  const last = new Map<string, string>();
  for (const e of entries) for (const t of e.tags) if (!last.has(t) || e.date > (last.get(t) ?? '')) last.set(t, e.date);
  return [...last.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([t]) => t);
}

/** 标签汇总：总支出、各自付了多少、时间范围 */
export function tagSummary(entries: readonly LedgerEntry[], tag: string, settings: Pick<LedgerSettings, 'base' | 'rates'>) {
  const list = entries.filter((e) => e.tags.includes(tag));
  const dates = list.map((e) => e.date).sort();
  return { tag, count: list.length, ...summarize(list, settings), from: dates[0] ?? null, to: dates[dates.length - 1] ?? null };
}

/* ---------- 导出 CSV ---------- */

const csvCell = (value: string | number) => {
  const text = String(value);
  // 防止 Excel 把 = + - @ 开头的内容当公式执行
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(entries: readonly LedgerEntry[], settings: Pick<LedgerSettings, 'base' | 'rates'>, names: Record<MemberId, string>) {
  const typeName = { out: '支出', in: '收入', settle: '结清转账' } as const;
  const header = ['日期', '类型', '金额', '币种', `折合${settings.base}`, '分类', '备注', '付款人', 'AA', '记账人', '标签', '待报销'];
  const rows = [...entries]
    .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)))
    .map((e) => [
      e.date, typeName[e.type], e.amount, e.currency, round(inBase(e, settings)), e.category, e.note, names[e.by],
      e.type === 'out' && e.split ? ratioLabel(e) : '', e.createdBy ? names[e.createdBy] : e.auto ? '自动' : '',
      e.tags.join(' '), e.pending ? '是' : '',
    ].map(csvCell).join(','));
  // 开头加 BOM，Excel 打开中文不乱码
  return `\uFEFF${[header.map(csvCell).join(','), ...rows].join('\n')}`;
}
