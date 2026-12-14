-- ============================================================
-- LOCKDOWN — only club admins and coaches can change anything
--
-- Run in Supabase: SQL Editor > New query > paste this whole file > Run
-- Run it LAST (after all the schema-*.sql table files).
-- Safe to run more than once. It changes access rules only:
-- it does NOT delete, edit or move any of your existing data.
--
-- After this runs:
--   * Anyone (no login)      : can VIEW roster, cup, results, snaps, RSVP polls,
--                              dashboard, history, and the money TOTALS.
--                              Can add their own RSVP answer to a poll.
--                              Can NOT edit or delete anything.
--   * Coach (in club_admins) : can add / edit / delete everything except Money.
--   * Admin (in club_admins) : everything, including Money details.
--   * Payment rows (who paid what) are visible to admins only.
--
-- To add a coach or admin later, run (use their sign-in email, lowercase):
--   insert into club_admins (email, role) values ('coach@example.com', 'coach')
--   on conflict (email) do update set role = excluded.role;
-- To remove someone:
--   delete from club_admins where email = 'coach@example.com';
-- ============================================================

-- 1) Who can edit --------------------------------------------
create table if not exists club_admins (
  email     text primary key check (email = lower(email)),
  role      text not null default 'coach' check (role in ('admin', 'coach')),
  added_at  timestamptz default now()
);
alter table club_admins enable row level security;
-- No policies on purpose: the list is only read by the functions below,
-- and only changed from the Supabase SQL Editor.

-- The current Money admin becomes the first club admin.
insert into club_admins (email, role) values ('sanjay.gc09@gmail.com', 'admin')
on conflict (email) do update set role = 'admin';

-- Role of the signed-in user: 'admin', 'coach' or null.
-- Uses auth.users so the email must be a confirmed sign-in, not just a claim.
create or replace function my_club_role()
returns text
language sql stable security definer
set search_path = public, auth
as $$
  select a.role
  from club_admins a
  join auth.users u on lower(u.email) = a.email
  where u.id = auth.uid()
    and u.email_confirmed_at is not null
  limit 1;
$$;

create or replace function is_club_editor()
returns boolean language sql stable security definer set search_path = public, auth
as $$ select coalesce(my_club_role() in ('admin', 'coach'), false); $$;

create or replace function is_club_admin()
returns boolean language sql stable security definer set search_path = public, auth
as $$ select coalesce(my_club_role() = 'admin', false); $$;

grant execute on function my_club_role()   to anon, authenticated;
grant execute on function is_club_editor() to anon, authenticated;
grant execute on function is_club_admin()  to anon, authenticated;

-- 2) Remove every old rule on the club tables ----------------
-- (the old "anyone can edit" ones, whatever they were named)
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('players', 'payments', 'club_settings', 'tournaments', 'matches',
                        'goals', 'tournament_history', 'polls', 'poll_responses',
                        'results', 'snaps')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- 3) Public read, coach/admin write --------------------------
do $$
declare t text;
begin
  foreach t in array array['players', 'club_settings', 'tournaments', 'matches', 'goals',
                           'tournament_history', 'polls', 'results', 'snaps']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
      execute format('create policy "editors insert" on public.%I for insert to authenticated with check (is_club_editor())', t);
      execute format('create policy "editors update" on public.%I for update to authenticated using (is_club_editor()) with check (is_club_editor())', t);
      execute format('create policy "editors delete" on public.%I for delete to authenticated using (is_club_editor())', t);
    end if;
  end loop;
end $$;

-- 4) RSVP answers: anyone can ADD one; only coaches/admins can change or remove
do $$
begin
  if to_regclass('public.poll_responses') is not null then
    alter table poll_responses enable row level security;
    create policy "public read" on poll_responses for select to anon, authenticated using (true);
    create policy "anyone can rsvp" on poll_responses for insert to anon, authenticated
      with check (
        length(trim(name)) between 1 and 60
        and coalesce(status, 'going') in ('going', 'maybe', 'cant')
        and coalesce(guests, 0) between 0 and 20
        and coalesce(length(guest_names), 0) <= 300
      );
    create policy "editors update" on poll_responses for update to authenticated
      using (is_club_editor()) with check (is_club_editor());
    create policy "editors delete" on poll_responses for delete to authenticated
      using (is_club_editor());
  end if;
end $$;

-- 5) Money: details for admins only; everyone sees totals ----
alter table payments enable row level security;
create policy "admins read payments"   on payments for select to authenticated using (is_club_admin());
create policy "admins insert payments" on payments for insert to authenticated with check (is_club_admin());
create policy "admins update payments" on payments for update to authenticated using (is_club_admin()) with check (is_club_admin());
create policy "admins delete payments" on payments for delete to authenticated using (is_club_admin());

-- Totals for the public dashboard (same maths as the app).
create or replace function money_summary()
returns table (collected numeric, spent numeric, owed numeric)
language sql stable security definer set search_path = public
as $$
  select
    coalesce(sum(amount) filter (where paid and amount >= 0), 0)  as collected,
    coalesce(sum(-amount) filter (where paid and amount < 0), 0)  as spent,
    coalesce(sum(amount) filter (where not coalesce(paid, false)), 0) as owed
  from payments;
$$;
grant execute on function money_summary() to anon, authenticated;

-- 6) Photo storage ("snaps" bucket, also holds player photos)
do $$
declare r record;
begin
  for r in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (policyname like 'snaps %'
           or coalesce(qual, '') like '%''snaps''%'
           or coalesce(with_check, '') like '%''snaps''%')
  loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;

create policy "snaps read"   on storage.objects for select to anon, authenticated
  using (bucket_id = 'snaps');
create policy "snaps insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'snaps' and public.is_club_editor());
create policy "snaps update" on storage.objects for update to authenticated
  using (bucket_id = 'snaps' and public.is_club_editor())
  with check (bucket_id = 'snaps' and public.is_club_editor());
create policy "snaps delete" on storage.objects for delete to authenticated
  using (bucket_id = 'snaps' and public.is_club_editor());

-- 7) Quick check — shows who can edit. You should see your email as 'admin'.
select email, role from club_admins order by role, email;
