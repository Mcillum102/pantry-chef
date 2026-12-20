-- 回滚 20261201000000_ledger：删除记账的两张表（账目和设置会一起删除）。
-- 不删 private.touch_updated_at()，因为提醒也在用。

do $$
declare
  t text;
begin
  foreach t in array array['ledger_settings', 'ledger_entries'] loop
    if exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end;
$$;

drop table if exists public.ledger_settings;
drop table if exists public.ledger_entries;
