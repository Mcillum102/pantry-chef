import { rejectUnauthenticated } from '@/services/ai-auth-server';

// 记账的 AI 接口：自然语言 / 小票照片 → 账目；联网查汇率。
// 只在服务端读 OPENAI_API_KEY，模型沿用 OPENAI_RECIPE_MODEL（和库存、菜谱识别一致）。

const entriesSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    entries: {
      type: 'array', maxItems: 30,
      items: {
        type: 'object', additionalProperties: false,
        properties: {
          type: { type: 'string', enum: ['out', 'in'] },
          amount: { type: 'number' },
          currency: { type: 'string' },
          category: { type: 'string' },
          note: { type: 'string' },
          date: { type: 'string' },
          by: { type: 'string', enum: ['a', 'b'] },
          split: { type: 'boolean' },
        },
        required: ['type', 'amount', 'currency', 'category', 'note', 'date', 'by', 'split'],
      },
    },
  },
  required: ['entries'],
} as const;

const ratesSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    date: { type: 'string' },
    rates: {
      type: 'array', maxItems: 40,
      items: {
        type: 'object', additionalProperties: false,
        properties: { code: { type: 'string' }, cadPerUnit: { type: 'number' } },
        required: ['code', 'cadPerUnit'],
      },
    },
    sourceUrl: { type: 'string' },
  },
  required: ['date', 'rates', 'sourceUrl'],
} as const;

function extractText(payload: unknown) {
  const output = (payload as { output?: { content?: { type?: string; text?: string }[] }[] })?.output ?? [];
  for (const item of output) {
    for (const content of item.content ?? []) {
      if (content.type === 'output_text' && typeof content.text === 'string') return content.text;
    }
  }
  return null;
}

const cleanName = (value: unknown, fallback: string) => {
  const text = typeof value === 'string' ? value.replace(/[\r\n]/g, ' ').trim().slice(0, 8) : '';
  return text || fallback;
};
const cleanList = (value: unknown, limit = 40) => Array.isArray(value)
  ? value.filter((v): v is string => typeof v === 'string').map((v) => v.replace(/[\r\n]/g, ' ').trim().slice(0, 8)).filter(Boolean).slice(0, limit)
  : [];
const isoDay = /^\d{4}-\d{2}-\d{2}$/;

type Body = {
  mode?: string;
  text?: string;
  images?: unknown;
  today?: string;
  me?: string;
  names?: { a?: string; b?: string };
  base?: string;
  currencies?: unknown;
  categories?: { out?: unknown; in?: unknown };
  codes?: unknown;
};

export async function POST(request: Request) {
  if (!process.env.OPENAI_API_KEY) return Response.json({ error: 'AI is not configured' }, { status: 503 });
  const unauthorized = await rejectUnauthenticated(request);
  if (unauthorized) return unauthorized;
  let body: Body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const isRates = body.mode === 'rates';
  const isEntries = body.mode === 'entries';
  if (!isRates && !isEntries) return Response.json({ error: 'Invalid mode' }, { status: 400 });

  let input: unknown;
  let instructions: string;
  let tools: unknown[] | undefined;

  if (isEntries) {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const images = Array.isArray(body.images) ? body.images.filter((v): v is string => typeof v === 'string').slice(0, 3) : [];
    if (!text && images.length === 0) return Response.json({ error: 'Nothing to analyze' }, { status: 400 });
    if (text.length > 6_000) return Response.json({ error: 'Invalid text' }, { status: 400 });
    if (images.some((v) => !v.startsWith('data:image/') || v.length > 12_000_000)) return Response.json({ error: 'Invalid image' }, { status: 400 });

    const today = typeof body.today === 'string' && isoDay.test(body.today) ? body.today : new Date().toISOString().slice(0, 10);
    const nameA = cleanName(body.names?.a, '丁丁');
    const nameB = cleanName(body.names?.b, '小林');
    const me = body.me === 'b' ? 'b' : 'a';
    const base = typeof body.base === 'string' && /^[A-Z]{3}$/.test(body.base) ? body.base : 'CAD';
    const currencies = cleanList(body.currencies, 40).filter((c) => /^[A-Z]{3}$/.test(c));
    const outCats = cleanList(body.categories?.out);
    const inCats = cleanList(body.categories?.in);

    instructions = [
      `You are a bookkeeping parser for a couple's shared ledger. Today is ${today}.`,
      `Extract EVERY expense or income from the user text${images.length ? ' and the attached receipt image(s)' : ''}.`,
      `type: "out" for money spent, "in" for money received (salary, red packet, refund).`,
      `amount: a positive number in the ORIGINAL currency written; never convert it.`,
      `currency: ISO code. Use ${base} when none is mentioned. Allowed: ${(currencies.length ? currencies : [base]).join(', ')}. Map symbols and words (美元/刀=USD, 人民币/块=CNY unless context says otherwise, 比索=MXN).`,
      `category: prefer one of the existing categories. Expense: ${outCats.join(', ') || '其他'}. Income: ${inCats.join(', ') || '其他'}. Invent a short new Chinese category (at most 4 characters) only if none fits.`,
      `note: a short Chinese description, at most 20 characters.`,
      `date: YYYY-MM-DD. Resolve 今天, 昨天, 前天, 上周五 and similar from today's date. Never a date after today. Default to today.`,
      `by: who paid or received. "a" is ${nameA}, "b" is ${nameB}. The current user is "${me}". Use the current user unless the text says otherwise.`,
      `split: true for shared household expenses that are shared 50/50 (meals together, groceries, rent, utilities). false for personal expenses and for all income. When unsure for an expense, use true.`,
      `For a receipt image, record the total as ONE expense (do not list line items) unless the user text asks otherwise. Never invent an unreadable amount: skip the entry instead.`,
    ].join('\n');
    input = images.length
      ? [{ role: 'user', content: [
          { type: 'input_text', text: text || 'Record this receipt.' },
          ...images.map((url) => ({ type: 'input_image', image_url: url, detail: 'high' })),
        ] }]
      : text;
  } else {
    const codes = cleanList(body.codes, 40).filter((c) => /^[A-Z]{3}$/.test(c) && c !== 'CAD');
    if (codes.length === 0) return Response.json({ error: 'No currencies' }, { status: 400 });
    instructions = [
      'Find the most recent Bank of Canada daily exchange rates, expressed as CAD per 1 unit of each foreign currency listed.',
      `Currencies: ${codes.join(', ')}.`,
      'Use only numbers you actually saw on a source page, with the date of that rate (YYYY-MM-DD).',
      'If you could not find a currency, leave it out of the list. Never estimate or guess. sourceUrl is the https page you used.',
    ].join('\n');
    input = `Look up current CAD exchange rates for: ${codes.join(', ')}`;
    tools = [{ type: 'web_search' }];
  }

  try {
    const upstream = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_RECIPE_MODEL || 'gpt-5.6-luna',
        store: false,
        instructions,
        input,
        ...(tools ? { tools } : {}),
        text: {
          format: {
            type: 'json_schema', name: isRates ? 'cad_rates' : 'ledger_entries',
            strict: true, schema: isRates ? ratesSchema : entriesSchema,
          },
        },
      }),
    });
    if (!upstream.ok) return Response.json({ error: 'OpenAI request failed' }, { status: upstream.status === 429 ? 429 : 502 });
    const outputText = extractText(await upstream.json());
    if (!outputText) return Response.json({ error: 'No analysis result' }, { status: 502 });
    return Response.json({ ...JSON.parse(outputText), source: 'openai' });
  } catch {
    return Response.json({ error: 'Analysis failed' }, { status: 502 });
  }
}
