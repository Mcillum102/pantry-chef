-- 记账增强：记账人、标签、待报销、固定开销自动记、AA 结清转账、常用模板、分类预算
--
-- ledger_entries
--   created_by   谁记的这笔（a / b）；旧数据和固定开销自动记的为 null
--   tags         标签 / 专题，比如 {旅行, 搬家}
--   pending      待报销 / 待退款
--   is_auto      固定开销自动记的
--   type         新增 'settle'：AA 结清转账，不算支出也不算收入
-- ledger_settings
--   recurring         每月固定开销（jsonb 数组）
--   templates         常用模板（jsonb 数组）
--   category_budgets  分类每月预算 { "餐饮": 600 }
--
-- 只新增列、放宽 type 的取值，不改已有数据。可重复执行。
-- 回滚见 supabase/rollback/20261223000000_ledger_extras_down.sql。
-- 依赖 20261201000000_ledger.sql。

alter table public.ledger_entries add column if not exists created_by text
  check (created_by is null or created_by in ('a', 'b'));
alter table public.ledger_entries add column if not exists tags text[] not null default '{}'
  check (cardinality(tags) <= 8);
alter table public.ledger_entries add column if not exists pending boolean not null default false;
alter table public.ledger_entries add column if not exists is_auto boolean not null default false;

alter table public.ledger_entries drop constraint if exists ledger_entries_type_check;
alter table public.ledger_entries add constraint ledger_entries_type_check
  check (type in ('out', 'in', 'settle'));

alter table public.ledger_settings add column if not exists recurring jsonb not null default '[]'::jsonb;
alter table public.ledger_settings add column if not exists templates jsonb not null default '[]'::jsonb;
alter table public.ledger_settings add column if not exists category_budgets jsonb not null default '{}'::jsonb;

-- 按标签搜索用
create index if not exists ledger_entries_tags_idx on public.ledger_entries using gin (tags);
