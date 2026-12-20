import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { useCloudSync } from '@/context/cloud-sync-context';
import { useMember } from '@/context/member-context';
import {
  BLANK_SETTINGS,
  normalizeSettings,
  type LedgerEntry,
  type LedgerSettings,
  type MemberId,
} from '@/data/ledger';
import { useAppResume, useForegroundInterval } from '@/hooks/use-app-resume';
import { usePersistentState } from '@/hooks/use-persistent-state';
import {
  deleteEntryRows,
  fetchLedger,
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

export type EntryInput = Omit<LedgerEntry, 'id' | 'createdAt' | 'sample' | 'ai'> & { id?: string; ai?: boolean };

type LedgerContextValue = Snapshot & {
  status: LedgerStatus;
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
    };
    await mutate(
      (current) => ({
        ...current,
        entries: existing ? current.entries.map((e) => (e.id === entry.id ? entry : e)) : [entry, ...current.entries],
      }),
      householdId ? () => saveEntryRows(householdId, [entry]) : undefined
    );
  }, [householdId, mutate]);

  const addEntries = useCallback<LedgerContextValue['addEntries']>(async (inputs, opts) => {
    if (inputs.length === 0 && !opts?.newCategories) return;
    const t = Date.now();
    const entries: LedgerEntry[] = inputs.map((input, i) => ({
      ...input,
      id: newId(),
      ai: input.ai ?? false,
      sample: Boolean(opts?.sample),
      createdAt: new Date(t + i).toISOString(),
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
  }, [householdId, mutate]);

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

  const value = useMemo<LedgerContextValue>(() => ({
    ...cache,
    status,
    me,
    saveEntry,
    addEntries,
    deleteEntries,
    saveSettings,
    clearSamples,
    refresh: () => setNonce((n) => n + 1),
  }), [addEntries, cache, clearSamples, deleteEntries, me, saveEntry, saveSettings, status]);

  return <LedgerContext.Provider value={value}>{children}</LedgerContext.Provider>;
}

export function useLedger() {
  const context = useContext(LedgerContext);
  if (!context) throw new Error('useLedger must be used inside LedgerProvider');
  return context;
}
