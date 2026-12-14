-- ============================================================
-- MULTI-CLUB — many clubs on one app, each fully walled off
--
-- Run AFTER schema-lockdown.sql. Safe to run more than once.
-- It does NOT delete any club data: every existing row is tagged
-- as belonging to the first club (Nepcali FC).
--
-- What it adds
--   clubs            one row per club: name, address (slug), colours,
--                    crest, banner, hero text, sponsors, plan/status
--   club_members     who belongs to which club, with a role:
--                      owner  - created the club; everything, incl. removing
--                               admins and (later) billing/cancelling
--                      admin  - everything incl. Money, branding, inviting
--                               (can invite other admins)
--                      coach  - edit everything except Money and the team list
--                      player - member; read-only for now (can RSVP like anyone)
--   club_invites     pending invites by email; they turn into memberships
--                    the first time that person signs in with that email
--   platform_admins  the platform owner(s): full access to every club
--
-- How a request knows which club it is for
--   The app sends an "x-club-id" header with every database call.
--   Reads are filtered to that club, new rows are stamped with it, and
--   every write checks the signed-in user's role IN THE ROW'S CLUB.
--   No header = the original club (keeps the old app working).
-- ============================================================

-- 0) Tables ---------------------------------------------------
create table if not exists clubs (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique
              check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'
                     and slug not in ('www','app','api','admin','mail','static','assets','help','support','billing')),
  name        text not null check (length(trim(name)) between 2 and 60),
  short_name  text check (length(short_name) <= 30),
  founded     text check (length(founded) <= 20),
  motto       text check (length(motto) <= 120),
  tagline     text check (length(tagline) <= 300),
  footer      text check (length(footer) <= 120),
  crest_url   text,
  banner_url  text,
  theme       jsonb not null default '{}'::jsonb,   -- {"primary":"#c0392b","accent":"#cf9a34"}
  hero        jsonb not null default '{}'::jsonb,   -- {"lines":["Pride.","Roots."],"style":"flag"|"club"}
  sponsors    jsonb not null default '[]'::jsonb,   -- [{"name":"…","label":"…","cta":"…","url":"https://…"}]
  plan        text not null default 'free',
  status      text not null default 'active' check (status in ('active','read_only','cancelled')),
  is_original boolean not null default false,       -- the first club: owns pre-multi-club photos, default when no club is given
  owner_id    uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index if not exists clubs_one_original on clubs (is_original) where is_original;

create table if not exists platform_admins (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);

create table if not exists club_members (
  club_id    uuid not null references clubs(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('owner','admin','coach','player')),
  added_by   uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (club_id, user_id)
);
create unique index if not exists club_members_one_owner on club_members (club_id) where role = 'owner';
create index if not exists club_members_user_idx on club_members (user_id);

create table if not exists club_invites (
  club_id    uuid not null references clubs(id) on delete cascade,
  email      text not null check (email = lower(trim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role       text not null check (role in ('admin','coach','player')),
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (club_id, email)
);

alter table clubs           enable row level security;
alter table platform_admins enable row level security;
alter table club_members    enable row level security;
alter table club_invites    enable row level security;
-- clubs: public profile is readable by anyone (it is the club's public website).
-- Changes go through update_club_profile() / create_club() below.
-- platform_admins, club_members, club_invites: no direct access at all;
-- only through the functions below.
drop policy if exists "public read" on clubs;
create policy "public read" on clubs for select to anon, authenticated using (true);

-- 1) Who is asking, and for which club -----------------------
create or replace function original_club_id()
returns uuid language sql stable security definer set search_path = public
as $$ select id from clubs where is_original limit 1; $$;

-- The club this request is for: the x-club-id header, else the original club.
create or replace function request_club_id()
returns uuid language plpgsql stable security definer set search_path = public
as $$
declare h text;
begin
  h := nullif(current_setting('request.headers', true), '')::json->>'x-club-id';
  if h ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return h::uuid;
  end if;
  return original_club_id();
exception when others then
  return original_club_id();
end;
$$;

create or replace function is_super_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from platform_admins where user_id = auth.uid()); $$;

-- Role of the signed-in user in a club: owner/admin/coach/player, or null.
create or replace function club_role(p_club uuid)
returns text language sql stable security definer set search_path = public
as $$ select role from club_members where club_id = p_club and user_id = auth.uid(); $$;

create or replace function can_edit_club(p_club uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select is_super_admin() or coalesce(club_role(p_club) in ('owner','admin','coach'), false); $$;

create or replace function can_manage_club(p_club uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select is_super_admin() or coalesce(club_role(p_club) in ('owner','admin'), false); $$;

-- Read-only clubs (unpaid / cancelled) can't be changed, except by the platform admin.
create or replace function club_is_writable(p_club uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select is_super_admin() or exists (select 1 from clubs where id = p_club and status = 'active'); $$;

-- What the app asks on load: my role in the current club.
-- 'superadmin' when the platform owner looks at a club they are not a member of.
create or replace function my_club_role()
returns text language sql stable security definer set search_path = public
as $$
  select coalesce(club_role(request_club_id()),
                  case when is_super_admin() then 'superadmin' end);
$$;

-- 2) Create the first club (Nepcali FC) from today's site ----
insert into clubs (slug, name, short_name, founded, motto, tagline, footer,
                   crest_url, banner_url, theme, hero, sponsors, plan, is_original)
select 'nepcali', 'Nepcali FC', 'NEP Cali', '2015', 'Pride. Roots. Heritage.',
       'The home of our Nepali football family — live scores, the squad, matchday graphics, attendance and more.',
       'Play hard · Have fun · Respect all',
       'crest.png?v=1', 'club-banner.png',
       '{"primary":"#c0392b","accent":"#cf9a34"}'::jsonb,
       '{"lines":["Pride.","Roots.","Heritage."],"style":"flag"}'::jsonb,
       '[{"name":"GALAMART","label":"Official Partner","cta":"Visit store →","url":"https://queex.com/"}]'::jsonb,
       'founder', true
where not exists (select 1 from clubs where is_original);

-- Owner = the first admin from the old club_admins list (the current Money admin).
-- They also become the platform admin. Other old admins/coaches carry over.
do $$
declare v_club uuid := original_club_id(); r record; v_owner uuid;
begin
  if to_regclass('public.club_admins') is null then return; end if;
  for r in
    select a.email, a.role, u.id as uid
    from club_admins a
    left join auth.users u on lower(u.email) = a.email and u.email_confirmed_at is not null
    order by (a.role = 'admin') desc, a.added_at, a.email
  loop
    if r.uid is not null and v_owner is null and r.role = 'admin'
       and not exists (select 1 from club_members where club_id = v_club and role = 'owner') then
      v_owner := r.uid;
      insert into club_members (club_id, user_id, role) values (v_club, r.uid, 'owner')
        on conflict (club_id, user_id) do update set role = 'owner';
      update clubs set owner_id = r.uid where id = v_club and owner_id is null;
      insert into platform_admins (user_id) values (r.uid) on conflict do nothing;
    elsif r.uid is not null then
      insert into club_members (club_id, user_id, role) values (v_club, r.uid, r.role)
        on conflict (club_id, user_id) do nothing;
    else
      insert into club_invites (club_id, email, role) values (v_club, r.email, r.role)
        on conflict (club_id, email) do nothing;
    end if;
  end loop;
end $$;

-- 3) Tag every club table with club_id -----------------------
do $$
declare t text; v_club uuid := original_club_id();
begin
  foreach t in array array['players','payments','club_settings','tournaments','matches','goals',
                           'tournament_history','polls','poll_responses','results','snaps','visitors']
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table public.%I add column if not exists club_id uuid references clubs(id) on delete cascade', t);
    execute format('update public.%I set club_id = %L where club_id is null', t, v_club);
    execute format('alter table public.%I alter column club_id set default request_club_id()', t);
    execute format('alter table public.%I alter column club_id set not null', t);
    execute format('create index if not exists %I on public.%I (club_id)', t || '_club_idx', t);
  end loop;
end $$;

-- club_settings: was one row with id = 1; now one row per club.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.club_settings'::regclass and contype in ('p','c')
             and pg_get_constraintdef(oid) ~ '\mid\M' and pg_get_constraintdef(oid) !~ 'club_id'
  loop
    execute format('alter table public.club_settings drop constraint %I', c.conname);
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.club_settings'::regclass and contype = 'p') then
    alter table public.club_settings add primary key (club_id);
  end if;
end $$;

-- visitors: unique per club, not globally.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.visitors'::regclass and contype = 'p'
             and pg_get_constraintdef(oid) !~ 'club_id'
  loop
    execute format('alter table public.visitors drop constraint %I', c.conname);
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.visitors'::regclass and contype = 'p') then
    alter table public.visitors add primary key (club_id, ip_hash);
  end if;
end $$;

-- 4) Access rules: this club only, by role in the row's club --
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('players','payments','club_settings','tournaments','matches','goals',
                        'tournament_history','polls','poll_responses','results','snaps','visitors')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array['players','club_settings','tournaments','matches','goals',
                           'tournament_history','polls','results','snaps']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "club read" on public.%I for select to anon, authenticated
                    using (club_id = request_club_id())', t);
    execute format('create policy "editors insert" on public.%I for insert to authenticated
                    with check (can_edit_club(club_id) and club_is_writable(club_id))', t);
    execute format('create policy "editors update" on public.%I for update to authenticated
                    using (club_id = request_club_id() and can_edit_club(club_id))
                    with check (can_edit_club(club_id) and club_is_writable(club_id))', t);
    execute format('create policy "editors delete" on public.%I for delete to authenticated
                    using (club_id = request_club_id() and can_edit_club(club_id) and club_is_writable(club_id))', t);
  end loop;
end $$;

-- RSVP: anyone can add an answer to a poll of this club; editors change/remove.
alter table poll_responses enable row level security;
create policy "club read" on poll_responses for select to anon, authenticated
  using (club_id = request_club_id());
create policy "anyone can rsvp" on poll_responses for insert to anon, authenticated
  with check (
    club_is_writable(club_id)
    and exists (select 1 from polls p where p.id = poll_id and p.club_id = poll_responses.club_id)
    and length(trim(name)) between 1 and 60
    and coalesce(status, 'going') in ('going','maybe','cant')
    and coalesce(guests, 0) between 0 and 20
    and coalesce(length(guest_names), 0) <= 300
  );
create policy "editors update" on poll_responses for update to authenticated
  using (club_id = request_club_id() and can_edit_club(club_id))
  with check (can_edit_club(club_id) and club_is_writable(club_id));
create policy "editors delete" on poll_responses for delete to authenticated
  using (club_id = request_club_id() and can_edit_club(club_id) and club_is_writable(club_id));

-- Money: owner/admin of that club only. Everyone sees that club's totals.
alter table payments enable row level security;
create policy "admins read payments" on payments for select to authenticated
  using (club_id = request_club_id() and can_manage_club(club_id));
create policy "admins insert payments" on payments for insert to authenticated
  with check (can_manage_club(club_id) and club_is_writable(club_id));
create policy "admins update payments" on payments for update to authenticated
  using (club_id = request_club_id() and can_manage_club(club_id))
  with check (can_manage_club(club_id) and club_is_writable(club_id));
create policy "admins delete payments" on payments for delete to authenticated
  using (club_id = request_club_id() and can_manage_club(club_id) and club_is_writable(club_id));

-- visitors: no direct access (only log_visit / visit_stats).
alter table visitors enable row level security;

create or replace function money_summary()
returns table (collected numeric, spent numeric, owed numeric)
language sql stable security definer set search_path = public
as $$
  select
    coalesce(sum(amount) filter (where paid and amount >= 0), 0),
    coalesce(sum(-amount) filter (where paid and amount < 0), 0),
    coalesce(sum(amount) filter (where not coalesce(paid, false)), 0)
  from payments where club_id = request_club_id();
$$;

create or replace function log_visit(p_hash text)
returns int language plpgsql security definer set search_path = public
as $$
declare v int; c uuid := request_club_id();
begin
  if c is null or p_hash is null or length(p_hash) > 128 then return 0; end if;
  insert into visitors (club_id, ip_hash) values (c, p_hash)
  on conflict (club_id, ip_hash) do update
    set visits = visitors.visits + 1, last_seen = now()
  returning visits into v;
  return v;
end;
$$;

create or replace function visit_stats()
returns table(unique_visitors bigint, total_visits bigint)
language sql security definer set search_path = public
as $$
  select count(*)::bigint, coalesce(sum(visits), 0)::bigint
  from visitors where club_id = request_club_id();
$$;

-- 5) Photo storage: new uploads go to clubs/<club id>/… -------
-- Files uploaded before multi-club (no clubs/ folder) belong to the original club.
create or replace function storage_club_id(p_name text)
returns uuid language sql stable security definer set search_path = public
as $$
  select case
    when split_part(p_name, '/', 1) = 'clubs'
     and split_part(p_name, '/', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then split_part(p_name, '/', 2)::uuid
    when split_part(p_name, '/', 1) = 'clubs' then null
    else original_club_id()
  end;
$$;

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

create policy "snaps read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'snaps');
create policy "snaps insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'snaps' and split_part(name, '/', 1) = 'clubs'
              and public.can_edit_club(public.storage_club_id(name))
              and public.club_is_writable(public.storage_club_id(name)));
create policy "snaps update" on storage.objects for update to authenticated
  using (bucket_id = 'snaps' and public.can_edit_club(public.storage_club_id(name)))
  with check (bucket_id = 'snaps' and split_part(name, '/', 1) = 'clubs'
              and public.can_edit_club(public.storage_club_id(name)));
create policy "snaps delete" on storage.objects for delete to authenticated
  using (bucket_id = 'snaps' and public.can_edit_club(public.storage_club_id(name)));

-- Old single-club helpers are no longer used by any rule.
drop function if exists is_club_editor();
drop function if exists is_club_admin();

-- 6) Team: invites, roles, removal ---------------------------
-- Turn my pending invites into memberships (called by the app after sign-in).
create or replace function accept_invites()
returns int language plpgsql security definer set search_path = public, auth
as $$
declare v_email text; n int := 0; r record;
begin
  select lower(email) into v_email from auth.users
  where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  for r in select * from club_invites where email = v_email loop
    insert into club_members (club_id, user_id, role, added_by)
    values (r.club_id, auth.uid(), r.role, r.invited_by)
    on conflict (club_id, user_id) do nothing;
    delete from club_invites where club_id = r.club_id and email = r.email;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Team list for the current club (owner/admin only): members + pending invites.
create or replace function club_team()
returns table (kind text, user_id uuid, email text, role text, since timestamptz)
language plpgsql stable security definer set search_path = public, auth
as $$
declare c uuid := request_club_id();
begin
  if not can_manage_club(c) then raise exception 'Only the club owner or an admin can see the team list'; end if;
  return query
    select 'member'::text, m.user_id, lower(u.email)::text, m.role, m.created_at
      from club_members m join auth.users u on u.id = m.user_id
     where m.club_id = c
    union all
    select 'invite'::text, null::uuid, i.email, i.role, i.created_at
      from club_invites i where i.club_id = c
    order by 1, 4, 3;
end;
$$;

create or replace function invite_member(p_email text, p_role text)
returns text language plpgsql security definer set search_path = public, auth
as $$
declare c uuid := request_club_id(); v_email text := lower(trim(p_email)); v_uid uuid;
begin
  if not can_manage_club(c) then raise exception 'Only the club owner or an admin can invite people'; end if;
  if not club_is_writable(c) then raise exception 'This club is read-only'; end if;
  if p_role not in ('admin','coach','player') then raise exception 'Role must be admin, coach or player'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email address does not look right'; end if;
  select id into v_uid from auth.users where lower(email) = v_email;
  if v_uid is not null and exists (select 1 from club_members where club_id = c and user_id = v_uid) then
    raise exception 'That person is already on the team — change their role instead';
  end if;
  if (select count(*) from club_invites where club_id = c) >= 200 then
    raise exception 'Too many pending invites — cancel some first';
  end if;
  insert into club_invites (club_id, email, role, invited_by) values (c, v_email, p_role, auth.uid())
  on conflict (club_id, email) do update set role = excluded.role, invited_by = excluded.invited_by, created_at = now();
  return 'invited';
end;
$$;

create or replace function cancel_invite(p_email text)
returns void language plpgsql security definer set search_path = public
as $$
declare c uuid := request_club_id();
begin
  if not can_manage_club(c) then raise exception 'Only the club owner or an admin can cancel invites'; end if;
  delete from club_invites where club_id = c and email = lower(trim(p_email));
end;
$$;

-- Owner can change anyone (except themselves); admins can change coaches and players,
-- and promote them to admin, but can't demote another admin.
create or replace function set_member_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public
as $$
declare c uuid := request_club_id(); me text := club_role(c); cur text;
begin
  if p_role not in ('admin','coach','player') then raise exception 'Role must be admin, coach or player'; end if;
  select role into cur from club_members where club_id = c and user_id = p_user;
  if cur is null then raise exception 'Not a member of this club'; end if;
  if cur = 'owner' then raise exception 'The owner''s role can''t be changed here — transfer ownership instead'; end if;
  if is_super_admin() or me = 'owner' then null;
  elsif me = 'admin' and cur <> 'admin' then null;
  else raise exception 'Only the owner can change an admin''s role'; end if;
  update club_members set role = p_role where club_id = c and user_id = p_user;
end;
$$;

-- Owner removes anyone; admins remove coaches/players; anyone can leave (except the owner).
create or replace function remove_member(p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare c uuid := request_club_id(); me text := club_role(c); cur text;
begin
  select role into cur from club_members where club_id = c and user_id = p_user;
  if cur is null then return; end if;
  if cur = 'owner' then raise exception 'The owner can''t be removed — transfer ownership first'; end if;
  if p_user = auth.uid() or is_super_admin() or me = 'owner' then null;
  elsif me = 'admin' and cur in ('coach','player') then null;
  else raise exception 'Only the owner can remove an admin'; end if;
  delete from club_members where club_id = c and user_id = p_user;
end;
$$;

create or replace function transfer_ownership(p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare c uuid := request_club_id();
begin
  if not (is_super_admin() or club_role(c) = 'owner') then raise exception 'Only the owner can hand over the club'; end if;
  if not exists (select 1 from club_members where club_id = c and user_id = p_user) then
    raise exception 'The new owner must already be on the team';
  end if;
  update club_members set role = 'admin' where club_id = c and role = 'owner';
  update club_members set role = 'owner' where club_id = c and user_id = p_user;
  update clubs set owner_id = p_user where id = c;
end;
$$;

-- 7) Clubs: sign up, edit profile, platform list --------------
create or replace function create_club(p_name text, p_slug text)
returns uuid language plpgsql security definer set search_path = public, auth
as $$
declare v_id uuid; v_slug text := lower(trim(p_slug));
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null) then
    raise exception 'Confirm your email address first';
  end if;
  if not is_super_admin()
     and (select count(*) from clubs where owner_id = auth.uid()) >= 3 then
    raise exception 'You already own 3 clubs — contact support to add more';
  end if;
  if exists (select 1 from clubs where slug = v_slug) then raise exception 'That web address is taken — try another'; end if;
  insert into clubs (slug, name, short_name, owner_id, theme, hero)
  values (v_slug, trim(p_name), left(trim(p_name), 30), auth.uid(),
          '{"primary":"#1d4ed8","accent":"#f59e0b"}'::jsonb,
          jsonb_build_object('lines', jsonb_build_array(trim(p_name)), 'style', 'club'))
  returning id into v_id;
  insert into club_members (club_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into club_settings (club_id, data) values (v_id, '{}'::jsonb);
  return v_id;
end;
$$;

-- Owner/admin edit the club's public profile. Plan, status and owner can't be changed here.
create or replace function update_club_profile(p jsonb)
returns void language plpgsql security definer set search_path = public
as $$
declare c uuid := request_club_id(); s jsonb;
begin
  if not can_manage_club(c) then raise exception 'Only the club owner or an admin can change club details'; end if;
  if p ? 'sponsors' then
    if jsonb_typeof(p->'sponsors') <> 'array' or jsonb_array_length(p->'sponsors') > 5 then
      raise exception 'Up to 5 sponsors';
    end if;
    for s in select * from jsonb_array_elements(p->'sponsors') loop
      if coalesce(s->>'url','') <> '' and (s->>'url') !~* '^https?://' then
        raise exception 'Sponsor links must start with https://';
      end if;
    end loop;
  end if;
  if coalesce(p->>'crest_url','') ~* '^\s*(javascript|data):' or coalesce(p->>'banner_url','') ~* '^\s*(javascript|data):' then
    raise exception 'Image links must be normal web addresses';
  end if;
  if p ? 'theme' and (coalesce(p->'theme'->>'primary','#000000') !~* '^#[0-9a-f]{6}$'
                      or coalesce(p->'theme'->>'accent','#000000') !~* '^#[0-9a-f]{6}$') then
    raise exception 'Colours must look like #c0392b';
  end if;
  update clubs set
    name       = coalesce(nullif(trim(p->>'name'), ''), name),
    short_name = case when p ? 'short_name' then nullif(trim(p->>'short_name'), '') else short_name end,
    founded    = case when p ? 'founded'    then nullif(trim(p->>'founded'), '')    else founded end,
    motto      = case when p ? 'motto'      then nullif(trim(p->>'motto'), '')      else motto end,
    tagline    = case when p ? 'tagline'    then nullif(trim(p->>'tagline'), '')    else tagline end,
    footer     = case when p ? 'footer'     then nullif(trim(p->>'footer'), '')     else footer end,
    crest_url  = case when p ? 'crest_url'  then nullif(trim(p->>'crest_url'), '')  else crest_url end,
    banner_url = case when p ? 'banner_url' then nullif(trim(p->>'banner_url'), '') else banner_url end,
    theme      = case when p ? 'theme'      then p->'theme'    else theme end,
    hero       = case when p ? 'hero'       then p->'hero'     else hero end,
    sponsors   = case when p ? 'sponsors'   then p->'sponsors' else sponsors end
  where id = c;
end;
$$;

-- Clubs I belong to (for the club switcher).
create or replace function my_clubs()
returns table (id uuid, slug text, name text, role text)
language sql stable security definer set search_path = public
as $$
  select c.id, c.slug, c.name, m.role
  from club_members m join clubs c on c.id = m.club_id
  where m.user_id = auth.uid()
  order by c.name;
$$;

-- Platform admin: every club with its size.
create or replace function platform_clubs()
returns table (id uuid, slug text, name text, plan text, status text, owner_email text,
               members bigint, players bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = public, auth
as $$
begin
  if not is_super_admin() then raise exception 'Platform admins only'; end if;
  return query
    select c.id, c.slug, c.name, c.plan, c.status, lower(u.email)::text,
           (select count(*) from club_members m where m.club_id = c.id),
           (select count(*) from players p where p.club_id = c.id),
           c.created_at
    from clubs c left join auth.users u on u.id = c.owner_id
    order by c.created_at;
end;
$$;

create or replace function platform_set_club_status(p_club uuid, p_status text, p_plan text default null)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not is_super_admin() then raise exception 'Platform admins only'; end if;
  update clubs set status = p_status, plan = coalesce(p_plan, plan) where id = p_club;
end;
$$;

-- 8) Who may call what ---------------------------------------
revoke all on function original_club_id(), request_club_id(), is_super_admin(), club_role(uuid),
  can_edit_club(uuid), can_manage_club(uuid), club_is_writable(uuid), my_club_role(), storage_club_id(text),
  money_summary(), log_visit(text), visit_stats(), accept_invites(), club_team(), invite_member(text, text),
  cancel_invite(text), set_member_role(uuid, text), remove_member(uuid), transfer_ownership(uuid),
  create_club(text, text), update_club_profile(jsonb), my_clubs(), platform_clubs(),
  platform_set_club_status(uuid, text, text) from public;

grant execute on function original_club_id(), request_club_id(), is_super_admin(), club_role(uuid),
  can_edit_club(uuid), can_manage_club(uuid), club_is_writable(uuid), my_club_role(), storage_club_id(text),
  money_summary(), log_visit(text), visit_stats() to anon, authenticated;
grant execute on function accept_invites(), club_team(), invite_member(text, text), cancel_invite(text),
  set_member_role(uuid, text), remove_member(uuid), transfer_ownership(uuid), create_club(text, text),
  update_club_profile(jsonb), my_clubs(), platform_clubs(), platform_set_club_status(uuid, text, text)
  to authenticated;
revoke execute on function accept_invites(), club_team(), invite_member(text, text), cancel_invite(text),
  set_member_role(uuid, text), remove_member(uuid), transfer_ownership(uuid), create_club(text, text),
  update_club_profile(jsonb), my_clubs(), platform_clubs(), platform_set_club_status(uuid, text, text)
  from anon;

-- The old club_admins list is kept (unused) so nothing is lost; it can be dropped later.
comment on table club_admins is 'Replaced by club_members (schema-multiclub.sql). Kept for history; not used.';

-- 9) Quick check ---------------------------------------------
select c.slug, c.name, m.role, (select count(*) from players p where p.club_id = c.id) as players
from clubs c left join club_members m on m.club_id = c.id;
