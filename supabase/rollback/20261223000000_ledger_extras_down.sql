-- 回滚 20261223000000_ledger_extras
-- 注意：会删除 AA 结清转账记录，以及记账人、标签、待报销、固定开销、常用模板、分类预算这些数据。

drop index if exists public.ledger_entries_tags_idx;

delete from public.ledger_entries where type = 'settle';
alter table public.ledger_entries drop constraint if exists ledger_entries_type_check;
alter table public.ledger_entries add constraint ledger_entries_type_check check (type in ('out', 'in'));

alter table public.ledger_entries drop column if exists created_by;
alter table public.ledger_entries drop column if exists tags;
alter table public.ledger_entries drop column if exists pending;
alter table public.ledger_entries drop column if exists is_auto;

alter table public.ledger_settings drop column if exists recurring;
alter table public.ledger_settings drop column if exists templates;
alter table public.ledger_settings drop column if exists category_budgets;
