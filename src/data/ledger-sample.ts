// 示例账目：第一次打开想看看效果时一键载入，也可以一键清掉
import { addDays } from '@/data/reminders';
import type { EntryInput } from '@/context/ledger-context';

export function sampleEntries(today: string): EntryInput[] {
  const e = (daysAgo: number, v: Omit<EntryInput, 'date' | 'ratio' | 'ai'> & { ratio?: number | null }): EntryInput => ({
    ratio: null, ...v, date: addDays(today, -daysAgo), ai: false,
  });
  return [
    e(0, { type: 'out', amount: 38.6, currency: 'CAD', category: '餐饮', note: '晚饭（日料）', by: 'a', split: true }),
    e(1, { type: 'out', amount: 86.4, currency: 'CAD', category: '买菜', note: 'T&T 超市', by: 'b', split: true }),
    e(2, { type: 'out', amount: 5.5, currency: 'CAD', category: '交通', note: '公交', by: 'a', split: false }),
    e(3, { type: 'out', amount: 129, currency: 'CAD', category: '购物', note: '运动鞋', by: 'b', split: false }),
    e(4, { type: 'out', amount: 40, currency: 'USD', category: '娱乐', note: '游戏订阅', by: 'a', split: true, ratio: 0.6 }),
    e(5, { type: 'out', amount: 1200, currency: 'MXN', category: '旅行', note: '坎昆打车', by: 'b', split: true }),
    e(6, { type: 'in', amount: 200, currency: 'CAD', category: '红包', note: '生日红包', by: 'a', split: false }),
  ];
}
