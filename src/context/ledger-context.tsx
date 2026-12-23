import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { useCloudSync } from '@/context/cloud-sync-context';
import { useMember } from '@/context/member-context';
import {
  BLANK_SETTINGS,
  dueRecurring,
  normalizeSettings,
  type LedgerEntry,
  type LedgerSettings,
  type MemberId,
} from '@/data/ledger';
import { toDateKey } from '@/data/reminders';
import { useAppResume, useForegroundInterval } from '@/hooks/use-app-resume';
import { usePersistentState } from '@/hooks/use-persistent-state';
import {
  deleteEntryRows,
  fetchLedger,
  ledgerExtrasReady,
  LedgerExtrasNotInstalledError,
  LedgerNotInstalledError,
  saveEntryRows,
  saveSettingsRow,
  subscribeLedger,
} from '@/services/ledger-api';
import { newId } from '@/services/reminders-api';

/**
 * local：没有配置云端（开发调试），数据只存在本机
 * needs-setup：数据库还没执行记账的 migration
 */
export type LedgerStatus = 'local' | 'loading' | 'ready' | 'needs-setup' | 'error';

type Snapshot = { entries: LedgerEntry[]; settings: LedgerSettings };

/** 新记一笔时要填的；记账人自动是当前这台手机的人 */
export type EntryInput = Omit<LedgerEntry, 'id' | 'createdAt' | 'sample' | 'ai' | 'createdBy' | 'tags' | 'pending' | 'auto'>
  & { id?: string; ai?: boolean; tags?: string[]; pending?: boolean };

type LedgerContextValue = Snapshot & {
  status: LedgerStatus;
  /** 记账增强的 migration 已执行（标签、待报销、结清、固定开销、模板、分类预算能存到云端） */
  extrasReady: boolean;
  me: MemberId;
  saveEntry: (input: EntryInput) => Promise<void>;
  /** 一次记多笔（智能记账、示例数据）；可以顺便新增分类 */
  addEntries: (inputs: EntryInput[], opts?: { sample?: boolean; newCategories?: { out: string[]; in: string[] } }) => Promise<void>;
  deleteEntries: (ids: string[]) => Promise<void>;
  saveSettings: (patch: Partial<LedgerSettings>) => Promise<void>;
  clearSamples: () => Promise<void>;
  refresh: () => void;
};

const LedgerContext = createContext<LedgerContextValue | null>(null);

const EMPTY: Snapshot = { entries: [], settings: BLANK_SETTINGS };

function normalizeSnapshot(snapshot: Partial<Snapshot> | null | undefined): Snapshot {
  return {
    entries: Array.isArray(snapshot?.entries) ? snapshot.entries : [],
    settings: normalizeSettings(snapshot?.settings),
  };
}

export function LedgerProvider({ children }: PropsWithChildren) {
  const { configured, household } = useCloudSync();
  const { member } = useMember();
  const me: MemberId = member?.id ?? 'a';
  const householdId = household?.id ?? null;

  // 云端数据的本机缓存：离线时也能先看到上次的内容；未配置云端时它就是唯一的数据源
  const [storedCache, setCache] = usePersistentState<Snapshot>('ledger-cache-v1', EMPTY);
  const cache = useMemo(() => normalizeSnapshot(storedCache), [storedCache]);
  const [status, setStatus] = useState<LedgerStatus>(configured ? 'loading' : 'local');
  const [extrasReady, setExtrasReady] = useState(true);
  const [nonce, setNonce] = useState(0);
  const cloud = configured && Boolean(householdId);
  const cacheRef = useRef(cache);
  cacheRef.current = cache;
  // 没变就不更新：实时通知、回到前台、每分钟兜底都会重新拉，数据没变时不要整页重绘
  const lastFetchedRef = useRef('');

  const load = useCallback(async () => {
    if (!cloud || !householdId) return;
    try {
      const data = await fetchLedger(householdId);
      setExtrasReady(ledgerExtrasReady());
      const signature = JSON.stringify(data);
      if (signature !== lastFetchedRef.current) {
        lastFetchedRef.current = signature;
        setCache(data);
      }
      setStatus('ready');
    } catch (error) {
      setStatus(error instanceof LedgerNotInstalledError ? 'needs-setup' : 'error');
    }
  }, [cloud, householdId, setCache]);

  useEffect(() => {
    if (!configured) {
      setStatus('local');
      return;
    }
    void load();
  }, [configured, load, nonce]);

  const needsSetup = status === 'needs-setup';
  useEffect(() => {
    if (!cloud || !householdId || needsSetup) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeLedger(householdId, () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void load(), 600);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [cloud, householdId, load, needsSetup]);

  useAppResume(() => void load(), cloud);
  useForegroundInterval(() => void load(), 60_000, cloud && !needsSetup);

  /** 先改本机（界面立刻响应），再写云端；云端失败就恢复原样并抛出错误 */
  const mutate = useCallback(async (apply: (current: Snapshot) => Snapshot, remote?: () => Promise<void>) => {
    const before = cacheRef.current;
    setCache((current) => apply(normalizeSnapshot(current)));
    if (!cloud || !remote) return;
    try {
      await remote();
    } catch (error) {
      setCache(before);
      if (error instanceof LedgerNotInstalledError) setStatus('needs-setup');
      if (error instanceof LedgerExtrasNotInstalledError) setExtrasReady(false);
      throw error;
    }
  }, [cloud, setCache]);

  const saveEntry = useCallback<LedgerContextValue['saveEntry']>(async (input) => {
    const existing = input.id ? cacheRef.current.entries.find((e) => e.id === input.id) : undefined;
    const entry: LedgerEntry = {
      ...input,
      id: input.id ?? newId(),
      ai: input.ai ?? existing?.ai ?? false,
      sample: existing?.sample ?? false,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      // 记账人：新记的就是当前这个人；编辑别人记的不改
      createdBy: existing ? existing.createdBy : me,
      tags: input.tags ?? existing?.tags ?? [],
      pending: input.pending ?? existing?.pending ?? false,
      auto: existing?.auto ?? false,
    };
    await mutate(
      (current) => ({
        ...current,
        entries: existing ? current.entries.map((e) => (e.id === entry.id ? entry : e)) : [entry, ...current.entries],
      }),
      householdId ? () => saveEntryRows(householdId, [entry]) : undefined
    );
  }, [householdId, me, mutate]);

  const addEntries = useCallback<LedgerContextValue['addEntries']>(async (inputs, opts) => {
    if (inputs.length === 0 && !opts?.newCategories) return;
    const t = Date.now();
    const entries: LedgerEntry[] = inputs.map((input, i) => ({
      ...input,
      id: newId(),
      ai: input.ai ?? false,
      sample: Boolean(opts?.sample),
      createdAt: new Date(t + i).toISOString(),
      createdBy: opts?.sample ? null : me,
      tags: input.tags ?? [],
      pending: input.pending ?? false,
      auto: false,
    }));
    const extra = opts?.newCategories;
    const merged = extra
      ? normalizeSettings({
        ...cacheRef.current.settings,
        customCategories: {
          out: [...cacheRef.current.settings.customCategories.out, ...extra.out],
          in: [...cacheRef.current.settings.customCategories.in, ...extra.in],
        },
      })
      : null;
    await mutate(
      (current) => ({ entries: [...entries, ...current.entries], settings: merged ?? current.settings }),
      householdId
        ? async () => {
          await saveEntryRows(householdId, entries);
          if (merged) await saveSettingsRow(householdId, merged);
        }
        : undefined
    );
  }, [householdId, me, mutate]);

  const deleteEntries = useCallback(async (ids: string[]) => {
    await mutate(
      (current) => ({ ...current, entries: current.entries.filter((e) => !ids.includes(e.id)) }),
      () => deleteEntryRows(ids)
    );
  }, [mutate]);

  const saveSettings = useCallback<LedgerContextValue['saveSettings']>(async (patch) => {
    const next = normalizeSettings({ ...cacheRef.current.settings, ...patch });
    await mutate(
      (current) => ({ ...current, settings: next }),
      householdId ? () => saveSettingsRow(householdId, next) : undefined
    );
  }, [householdId, mutate]);

  const clearSamples = useCallback(async () => {
    const ids = cacheRef.current.entries.filter((e) => e.sample).map((e) => e.id);
    if (ids.length === 0) return;
    await deleteEntries(ids);
  }, [deleteEntries]);

  // 固定开销：打开 App / 拉到最新数据后，把到期还没记的补上。
  // 两台手机可能同时补记：每笔的 id 由「固定开销 id + 月份」算出来，数据库里重复的会被忽略。
  const generatingRef = useRef(false);
  const failedRef = useRef('');
  const canGenerate = (status === 'ready' && extrasReady) || status === 'local';
  useEffect(() => {
    if (!canGenerate || generatingRef.current) return;
    const today = toDateKey(new Date());
    const due = dueRecurring(cache.settings.recurring, today);
    if (due.length === 0) return;
    const key = due.map((d) => d.id).join(',');
    if (failedRef.current === key) return; // 上次没成功（比如离线），等下次拉取后再试
    generatingRef.current = true;
    const existingIds = new Set(cache.entries.map((e) => e.id));
    const fresh: LedgerEntry[] = due.filter((d) => !existingIds.has(d.id)).map((d, i) => ({
      id: d.id, type: d.item.type, amount: d.item.amount, currency: d.item.currency, category: d.item.category,
      note: d.item.note, date: d.date, by: d.item.by, split: d.item.type === 'out' && d.item.split, ratio: d.item.ratio,
      createdAt: new Date(Date.now() + i).toISOString(), sample: false, ai: false,
      createdBy: null, tags: [], pending: false, auto: true,
    }));
    const lastByItem = new Map<string, string>();
    for (const d of due) lastByItem.set(d.item.id, d.month);
    const settings = normalizeSettings({
      ...cache.settings,
      recurring: cache.settings.recurring.map((r) => (lastByItem.has(r.id) ? { ...r, lastMonth: lastByItem.get(r.id) ?? r.lastMonth } : r)),
    });
    void mutate(
      (current) => ({ entries: [...fresh, ...current.entries], settings }),
      householdId
        ? async () => {
          await saveEntryRows(householdId, fresh, { ignoreDuplicates: true });
          await saveSettingsRow(householdId, settings);
        }
        : undefined
    ).catch(() => {
      failedRef.current = key;
    }).finally(() => {
      generatingRef.current = false;
    });
  }, [cache, canGenerate, householdId, mutate]);

  // 重新拉取时允许再试一次补记
  useEffect(() => {
    failedRef.current = '';
  }, [nonce, status]);

  const value = useMemo<LedgerContextValue>(() => ({
    ...cache,
    status,
    extrasReady: extrasReady || status === 'local',
    me,
    saveEntry,
    addEntries,
    deleteEntries,
    saveSettings,
    clearSamples,
    refresh: () => setNonce((n) => n + 1),
  }), [addEntries, cache, clearSamples, deleteEntries, extrasReady, me, saveEntry, saveSettings, status]);

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
}

export function useLedger() {
  const context = useContext(LedgerContext);
  if (!context) throw new Error('useLedger must be used inside LedgerProvider');
  return context;
}
