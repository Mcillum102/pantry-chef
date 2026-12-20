-- 记账：账目 + 家庭级设置（结算币种、汇率、自定义分类、月预算）
--
-- ledger_entries   一笔收入 / 支出。金额按「原始币种」存，换算成结算币种只在显示和统计时做
-- ledger_settings  每个家庭一行：结算币种（默认加币）、汇率表、自定义分类、月预算
--
-- 两人共用一个 Supabase 账号，所以「谁付的」用成员编号 a / b 表示，权限按家庭划分（和提醒一致）。
-- 只新增对象，不改旧表。可重复执行。回滚见 supabase/rollback/20261201000000_ledger_down.sql。
-- 依赖 20261115000000_reminders_and_nudges.sql（private.touch_updated_at）。

create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  type text not null check (type in ('out', 'in')),
  amount numeric(14, 2) not null check (amount > 0 and amount < 100000000),
  currency text not null default 'CAD' check (currency ~ '^[A-Z]{3}$'),
  category text not null default '其他' check (char_length(trim(category)) between 1 and 8),
  note text not null default '' check (char_length(note) <= 40),
  entry_date date not null,
  paid_by text not null check (paid_by in ('a', 'b')),
  -- 支出是否按 AA 算进共同开销；ratio 是成员 a 承担的比例（0–1），null 表示平分
  split boolean not null default true,
  ratio numeric(6, 5) check (ratio is null or (ratio > 0 and ratio < 1)),
  is_sample boolean not null default false,
  is_ai boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ledger_entries_household_idx on public.ledger_entries(household_id, entry_date desc);

create table if not exists public.ledger_settings (
  household_id uuid primary key references public.households(id) on delete cascade,
  base_currency text not null default 'CAD' check (base_currency ~ '^[A-Z]{3}$'),
  -- { "USD": 1.447, ... }  每 1 单位该币种折合多少加币
  rates jsonb not null default '{}'::jsonb,
  rates_at date,
  rates_note text check (rates_note is null or char_length(rates_note) <= 200),
  -- { "out": ["猫粮"], "in": [] }
  custom_categories jsonb not null default '{"out": [], "in": []}'::jsonb,
  budget numeric(14, 2) not null default 0 check (budget >= 0),
  updated_at timestamptz not null default now()
);

drop trigger if exists ledger_entries_touch_updated_at on public.ledger_entries;
create trigger ledger_entries_touch_updated_at
before update on public.ledger_entries
for each row execute function private.touch_updated_at();

drop trigger if exists ledger_settings_touch_updated_at on public.ledger_settings;
create trigger ledger_settings_touch_updated_at
before update on public.ledger_settings
for each row execute function private.touch_updated_at();

-- 权限：只有本家庭（白名单内）的账号能读写
alter table public.ledger_entries enable row level security;
alter table public.ledger_settings enable row level security;

drop policy if exists "ledger_entries_all" on public.ledger_entries;
create policy "ledger_entries_all" on public.ledger_entries for all to authenticated
using ((select private.is_household_member(household_id)))
with check ((select private.is_household_member(household_id)));

drop policy if exists "ledger_settings_all" on public.ledger_settings;
create policy "ledger_settings_all" on public.ledger_settings for all to authenticated
using ((select private.is_household_member(household_id)))
with check ((select private.is_household_member(household_id)));

revoke all on public.ledger_entries, public.ledger_settings from anon;
grant select, insert, update, delete on public.ledger_entries, public.ledger_settings to authenticated;

-- Realtime：两台手机实时看到对方的记账
do $$
declare
  t text;
begin
  foreach t in array array['ledger_entries', 'ledger_settings'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
