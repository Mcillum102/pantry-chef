// 记账账目 / 设置的 Supabase 读写。表结构见 supabase/migrations/20261201000000_ledger.sql
import type { RealtimeChannel } from '@supabase/supabase-js';

import {
  normalizeSettings,
  type LedgerEntry,
  type LedgerSettings,
  type MemberId,
} from '@/data/ledger';
import { uniqueChannelName } from '@/data/realtime-utils';
import { supabase } from '@/services/cloud-sync';

export class LedgerNotInstalledError extends Error {
  constructor() {
    super('ledger-not-installed');
  }
}

/** 记账增强的 migration（20261223000000_ledger_extras.sql）还没执行 */
export class LedgerExtrasNotInstalledError extends Error {
  constructor() {
    super('ledger-extras-not-installed');
  }
}

/** 新列在不在：第一次拉取时探测，之后读写都按它来；没执行 migration 时自动退回旧的列 */
let extrasReady = true;
export function ledgerExtrasReady() {
  return extrasReady;
}

function isMissingColumn(error: { code?: string; message?: string } | null) {
  return Boolean(error && (error.code === '42703' || error.code === 'PGRST204' || /column .* does not exist|could not find the .* column/i.test(error.message ?? '')));
}

function client() {
  if (!supabase) throw new Error('cloud-not-configured');
  return supabase;
}

/** 表还没建（migration 没执行）时 PostgREST 返回 PGRST205 / 42P01 */
function check(error: { code?: string; message?: string } | null) {
  if (!error) return;
  if (error.code === 'PGRST205' || error.code === '42P01' || /does not exist|schema cache/i.test(error.message ?? '')) {
    throw new LedgerNotInstalledError();
  }
  throw error;
}

type EntryRow = {
  id: string; type: 'out' | 'in' | 'settle'; amount: number | string; currency: string; category: string; note: string;
  entry_date: string; paid_by: MemberId; split: boolean; ratio: number | string | null;
  is_sample: boolean; is_ai: boolean; created_at: string;
  created_by?: MemberId | null; tags?: string[] | null; pending?: boolean; is_auto?: boolean;
};
type SettingsRow = {
  base_currency: string; rates: Record<string, number> | null; rates_at: string | null; rates_note: string | null;
  custom_categories: { out?: string[]; in?: string[] } | null; budget: number | string;
  recurring?: unknown; templates?: unknown; category_budgets?: unknown;
};

const ENTRY_COLUMNS_BASE = 'id,type,amount,currency,category,note,entry_date,paid_by,split,ratio,is_sample,is_ai,created_at';
const ENTRY_COLUMNS = `${ENTRY_COLUMNS_BASE},created_by,tags,pending,is_auto`;
const SETTINGS_COLUMNS_BASE = 'base_currency,rates,rates_at,rates_note,custom_categories,budget';
const SETTINGS_COLUMNS = `${SETTINGS_COLUMNS_BASE},recurring,templates,category_budgets`;

const toEntry = (row: EntryRow): LedgerEntry => ({
  id: row.id, type: row.type, amount: Number(row.amount), currency: row.currency, category: row.category,
  note: row.note, date: row.entry_date, by: row.paid_by, split: row.split,
  ratio: row.ratio === null ? null : Number(row.ratio), sample: row.is_sample, ai: row.is_ai, createdAt: row.created_at,
  createdBy: row.created_by === 'a' || row.created_by === 'b' ? row.created_by : null,
  tags: Array.isArray(row.tags) ? row.tags : [],
  pending: Boolean(row.pending),
  auto: Boolean(row.is_auto),
});

const toSettings = (row: SettingsRow | null): LedgerSettings => normalizeSettings(row ? {
  base: row.base_currency,
  rates: row.rates ?? {},
  ratesAt: row.rates_at,
  ratesNote: row.rates_note,
  customCategories: { out: row.custom_categories?.out ?? [], in: row.custom_categories?.in ?? [] },
  budget: Number(row.budget),
  recurring: row.recurring as LedgerSettings['recurring'],
  templates: row.templates as LedgerSettings['templates'],
  categoryBudgets: row.category_budgets as LedgerSettings['categoryBudgets'],
} : null);

export async function fetchLedger(householdId: string) {
  try {
    const data = await fetchWith(householdId, ENTRY_COLUMNS, SETTINGS_COLUMNS);
    extrasReady = true;
    return data;
  } catch (error) {
    if (!(error instanceof LedgerExtrasNotInstalledError)) throw error;
    extrasReady = false;
    return fetchWith(householdId, ENTRY_COLUMNS_BASE, SETTINGS_COLUMNS_BASE);
  }
}

async function fetchWith(householdId: string, entryColumns: string, settingsColumns: string) {
  const db = client();
  const entries: LedgerEntry[] = [];
  // PostgREST 一次最多 1000 行，分页拉全
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('ledger_entries').select(entryColumns)
      .eq('household_id', householdId).order('entry_date', { ascending: false }).order('created_at', { ascending: false })
      .range(from, from + 999);
    if (isMissingColumn(error)) throw new LedgerExtrasNotInstalledError();
    check(error);
    const rows = (data ?? []) as unknown as EntryRow[];
    entries.push(...rows.map(toEntry));
    if (rows.length < 1000) break;
  }
  const settingsResult = await db.from('ledger_settings').select(settingsColumns).eq('household_id', householdId).maybeSingle();
  if (isMissingColumn(settingsResult.error)) throw new LedgerExtrasNotInstalledError();
  check(settingsResult.error);
  return { entries, settings: toSettings(settingsResult.data as SettingsRow | null) };
}

const entryRow = (householdId: string, entry: LedgerEntry) => ({
  ...(extrasReady ? {
    created_by: entry.createdBy,
    tags: entry.tags,
    pending: entry.pending,
    is_auto: entry.auto,
  } : {}),
  id: entry.id,
  household_id: householdId,
  type: entry.type,
  amount: entry.amount,
  currency: entry.currency,
  category: entry.category,
  note: entry.note,
  entry_date: entry.date,
  paid_by: entry.by,
  split: entry.split,
  ratio: entry.ratio,
  is_sample: entry.sample,
  is_ai: entry.ai,
});

/** 用到新功能的账目：没执行 migration 时存不了 */
const needsExtras = (entry: LedgerEntry) => entry.type === 'settle' || entry.tags.length > 0 || entry.pending || entry.auto;

export async function saveEntryRows(householdId: string, entries: readonly LedgerEntry[], opts: { ignoreDuplicates?: boolean } = {}) {
  if (entries.length === 0) return;
  if (!extrasReady && entries.some(needsExtras)) throw new LedgerExtrasNotInstalledError();
  const { error } = await client().from('ledger_entries').upsert(
    entries.map((entry) => entryRow(householdId, entry)),
    opts.ignoreDuplicates ? { ignoreDuplicates: true } : undefined,
  );
  if (isMissingColumn(error)) {
    extrasReady = false;
    throw new LedgerExtrasNotInstalledError();
  }
  check(error);
}

export async function deleteEntryRows(ids: readonly string[]) {
  if (ids.length === 0) return;
  const { error } = await client().from('ledger_entries').delete().in('id', [...ids]);
  check(error);
}

export async function saveSettingsRow(householdId: string, settings: LedgerSettings) {
  const extras = settings.recurring.length > 0 || settings.templates.length > 0 || Object.keys(settings.categoryBudgets).length > 0;
  if (!extrasReady && extras) throw new LedgerExtrasNotInstalledError();
  const { error } = await client().from('ledger_settings').upsert({
    ...(extrasReady ? {
      recurring: settings.recurring,
      templates: settings.templates,
      category_budgets: settings.categoryBudgets,
    } : {}),
    household_id: householdId,
    base_currency: settings.base,
    rates: settings.rates,
    rates_at: settings.ratesAt,
    rates_note: settings.ratesNote,
    custom_categories: settings.customCategories,
    budget: settings.budget,
  });
  if (isMissingColumn(error)) {
    extrasReady = false;
    throw new LedgerExtrasNotInstalledError();
  }
  check(error);
}

/** 任何一张表有变化就回调（由调用方重新拉取，简单可靠）；连上 / 重连成功时也回调一次 */
export function subscribeLedger(householdId: string, onChange: () => void) {
  const db = supabase;
  if (!db) return () => undefined;
  const channel: RealtimeChannel = db.channel(uniqueChannelName(`ledger-${householdId}`));
  ['ledger_entries', 'ledger_settings'].forEach((table) => {
    channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `household_id=eq.${householdId}` }, onChange);
  });
  // 删除事件不能按 household_id 过滤，单独监听；回调只是重新拉取，多收到也无妨
  channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'ledger_entries' }, onChange);
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') onChange();
  });
  return () => {
    void db.removeChannel(channel);
  };
}
