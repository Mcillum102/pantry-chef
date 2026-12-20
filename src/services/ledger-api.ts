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
  id: string; type: 'out' | 'in'; amount: number | string; currency: string; category: string; note: string;
  entry_date: string; paid_by: MemberId; split: boolean; ratio: number | string | null;
  is_sample: boolean; is_ai: boolean; created_at: string;
};
type SettingsRow = {
  base_currency: string; rates: Record<string, number> | null; rates_at: string | null; rates_note: string | null;
  custom_categories: { out?: string[]; in?: string[] } | null; budget: number | string;
};

const ENTRY_COLUMNS = 'id,type,amount,currency,category,note,entry_date,paid_by,split,ratio,is_sample,is_ai,created_at';
const SETTINGS_COLUMNS = 'base_currency,rates,rates_at,rates_note,custom_categories,budget';

const toEntry = (row: EntryRow): LedgerEntry => ({
  id: row.id, type: row.type, amount: Number(row.amount), currency: row.currency, category: row.category,
  note: row.note, date: row.entry_date, by: row.paid_by, split: row.split,
  ratio: row.ratio === null ? null : Number(row.ratio), sample: row.is_sample, ai: row.is_ai, createdAt: row.created_at,
});

const toSettings = (row: SettingsRow | null): LedgerSettings => normalizeSettings(row ? {
  base: row.base_currency,
  rates: row.rates ?? {},
  ratesAt: row.rates_at,
  ratesNote: row.rates_note,
  customCategories: { out: row.custom_categories?.out ?? [], in: row.custom_categories?.in ?? [] },
  budget: Number(row.budget),
} : null);

export async function fetchLedger(householdId: string) {
  const db = client();
  const entries: LedgerEntry[] = [];
  // PostgREST 一次最多 1000 行，分页拉全
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('ledger_entries').select(ENTRY_COLUMNS)
      .eq('household_id', householdId).order('entry_date', { ascending: false }).order('created_at', { ascending: false })
      .range(from, from + 999);
    check(error);
    const rows = (data ?? []) as unknown as EntryRow[];
    entries.push(...rows.map(toEntry));
    if (rows.length < 1000) break;
  }
  const settingsResult = await db.from('ledger_settings').select(SETTINGS_COLUMNS).eq('household_id', householdId).maybeSingle();
  check(settingsResult.error);
  return { entries, settings: toSettings(settingsResult.data as SettingsRow | null) };
}

const entryRow = (householdId: string, entry: LedgerEntry) => ({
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

export async function saveEntryRows(householdId: string, entries: readonly LedgerEntry[]) {
  if (entries.length === 0) return;
  const { error } = await client().from('ledger_entries').upsert(entries.map((entry) => entryRow(householdId, entry)));
  check(error);
}

export async function deleteEntryRows(ids: readonly string[]) {
  if (ids.length === 0) return;
  const { error } = await client().from('ledger_entries').delete().in('id', [...ids]);
  check(error);
}

export async function saveSettingsRow(householdId: string, settings: LedgerSettings) {
  const { error } = await client().from('ledger_settings').upsert({
    household_id: householdId,
    base_currency: settings.base,
    rates: settings.rates,
    rates_at: settings.ratesAt,
    rates_note: settings.ratesNote,
    custom_categories: settings.customCategories,
    budget: settings.budget,
  });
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
