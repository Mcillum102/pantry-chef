import { ANCHOR, type LedgerSettings, type MemberId } from '@/data/ledger';
import { aiRequestHeaders } from '@/services/ai-auth-client';

/** AI 没配置、没登录、太频繁……界面上给出不同的提示 */
export class LedgerAiError extends Error {
  constructor(public reason: 'not-configured' | 'rate-limited' | 'failed') {
    super(reason);
  }
}

async function post<T>(body: unknown, timeoutMs = 45_000): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch('/ai/ledger-parse', {
      method: 'POST',
      headers: await aiRequestHeaders(),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (response.status === 503) throw new LedgerAiError('not-configured');
    if (response.status === 429) throw new LedgerAiError('rate-limited');
    if (!response.ok) throw new LedgerAiError('failed');
    return await response.json() as T;
  } catch (error) {
    if (error instanceof LedgerAiError) throw error;
    throw new LedgerAiError('failed');
  } finally {
    clearTimeout(timeout);
  }
}

export function parseLedgerText(args: {
  text: string;
  images: string[];
  today: string;
  me: MemberId;
  names: { a: string; b: string };
  settings: LedgerSettings;
  categories: { out: string[]; in: string[] };
}) {
  return post<{ entries: unknown[] }>({
    mode: 'entries',
    text: args.text,
    images: args.images,
    today: args.today,
    me: args.me,
    names: args.names,
    base: args.settings.base,
    currencies: Object.keys(args.settings.rates),
    categories: args.categories,
  });
}

/** 联网查汇率：返回 { 币种: 每 1 单位折合多少加币 } */
export async function fetchCadRates(codes: string[]) {
  const data = await post<{ date: string; rates: { code: string; cadPerUnit: number }[]; sourceUrl: string }>(
    { mode: 'rates', codes: codes.filter((c) => c !== ANCHOR) },
    60_000
  );
  const rates: Record<string, number> = {};
  for (const item of data.rates ?? []) {
    if (typeof item.code === 'string' && /^[A-Z]{3}$/.test(item.code) && item.cadPerUnit > 0 && Number.isFinite(item.cadPerUnit)) {
      rates[item.code] = item.cadPerUnit;
    }
  }
  return { date: /^\d{4}-\d{2}-\d{2}$/.test(data.date) ? data.date : null, rates, sourceUrl: /^https:\/\//.test(data.sourceUrl ?? '') ? data.sourceUrl : null };
}
