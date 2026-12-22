-- Run after multiclub-access-test.sql (uses its t_run / t_check helpers) and ../schema-no-truncate.sql.
\set ON_ERROR_STOP 1
-- Nobody outside the team can delete anything, from any table, signed in or not.
do $$
declare nep uuid := (select id from clubs where is_original); t text; w text; before bigint; after bigint;
begin
  foreach w in array array['anon','authenticated'] loop
    for t in select format('%I.%I', schemaname, tablename) from pg_tables
             where schemaname='public' or (schemaname='storage' and tablename='objects') loop
      execute 'select count(*) from ' || t into before;
      perform t_run(w, case w when 'anon' then null else '00000000-0000-0000-0000-0000000000f0' end, nep, 'delete from ' || t);
      execute 'select count(*) from ' || t into after;
      perform t_check(format('%s cannot delete from %s (%s rows)', w, t, before), (after = before)::text, 'true');
      if t like 'public.%' then   -- storage tables are managed by Supabase
        perform t_check(format('%s cannot truncate %s', w, t), has_table_privilege(w, t, 'truncate')::text, 'false');
      end if;
    end loop;
  end loop;
end $$;
