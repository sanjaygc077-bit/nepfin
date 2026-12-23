-- ============================================================
-- SECURE TEAM — invites, the team list and handing over a club
-- Run in Supabase: SQL Editor > New query > Run
-- (Run right AFTER schema-multiclub.sql. Safe to run more than once.)
--
-- An invite is accepted with the secret code in the personal link the
-- inviter sends AND the invited email. The email alone is not enough:
-- anyone can type somebody else's email when creating an account.
-- ============================================================

alter table club_invites add column if not exists code text not null
  default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists club_invites_code_idx on club_invites (code);

-- Replaced by accept_invite(code).
drop function if exists accept_invites();
-- These two return something different from before.
drop function if exists club_team();
drop function if exists invite_member(text, text);

-- Join the club this invite is for. Returns the role.
create or replace function accept_invite(p_code text)
returns text language plpgsql security definer set search_path = public, auth
as $$
declare v_email text; inv club_invites;
begin
  select lower(email) into v_email from auth.users
  where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then raise exception 'Confirm your email address first'; end if;
  select * into inv from club_invites where code = p_code;
  if not found then raise exception 'It was already used or cancelled. Ask the club for a new one.'; end if;
  if inv.email <> v_email then raise exception 'It is for a different email address. Sign out, then sign in with the email the club invited.'; end if;
  insert into club_members (club_id, user_id, role, added_by)
  values (inv.club_id, auth.uid(), inv.role, inv.invited_by)
  on conflict (club_id, user_id) do nothing;
  delete from club_invites where club_id = inv.club_id and email = inv.email;
  return inv.role;
end;
$$;

-- Team list for the current club (owner/admin only): members + pending invites.
create or replace function club_team()
returns table (kind text, user_id uuid, email text, role text, since timestamptz, code text)
language plpgsql stable security definer set search_path = public, auth
as $$
declare c uuid := request_club_id();
begin
  if not can_manage_club(c) then raise exception 'Only the club owner or an admin can see the team list'; end if;
  return query
    select 'member'::text, m.user_id, lower(u.email)::text, m.role, m.created_at, null::text
      from club_members m join auth.users u on u.id = m.user_id
     where m.club_id = c
    union all
    select 'invite'::text, null::uuid, i.email, i.role, i.created_at, i.code
      from club_invites i where i.club_id = c
    order by 1, 4, 3;
end;
$$;

-- Returns the invite's code. Inviting the same email again makes a new code,
-- so the earlier link stops working.
create or replace function invite_member(p_email text, p_role text)
returns text language plpgsql security definer set search_path = public, auth
as $$
declare c uuid := request_club_id(); v_email text := lower(trim(p_email)); v_uid uuid; v_code text;
begin
  if not can_manage_club(c) then raise exception 'Only the club owner or an admin can invite people'; end if;
  if not club_is_writable(c) then raise exception 'This club is read-only'; end if;
  if p_role is null or p_role not in ('admin','coach','player') then raise exception 'Role must be admin, coach or player'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email address does not look right'; end if;
  select id into v_uid from auth.users where lower(email) = v_email;
  if v_uid is not null and exists (select 1 from club_members where club_id = c and user_id = v_uid) then
    raise exception 'That person is already on the team — change their role instead';
  end if;
  if (select count(*) from club_invites where club_id = c) >= 200 then
    raise exception 'Too many pending invites — cancel some first';
  end if;
  insert into club_invites (club_id, email, role, invited_by) values (c, v_email, p_role, auth.uid())
  on conflict (club_id, email) do update set role = excluded.role, invited_by = excluded.invited_by,
    created_at = now(), code = excluded.code
  returning code into v_code;
  return v_code;
end;
$$;

-- club_role() is null for someone who isn't on the team, and "not null" doesn't
-- stop an IF, so the check has to turn it into false.
create or replace function transfer_ownership(p_user uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare c uuid := request_club_id();
begin
  if not (is_super_admin() or coalesce(club_role(c) = 'owner', false)) then raise exception 'Only the owner can hand over the club'; end if;
  if not exists (select 1 from club_members where club_id = c and user_id = p_user) then
    raise exception 'The new owner must already be on the team';
  end if;
  update club_members set role = 'admin' where club_id = c and role = 'owner';
  update club_members set role = 'owner' where club_id = c and user_id = p_user;
  update clubs set owner_id = p_user where id = c;
end;
$$;

revoke all on function accept_invite(text), club_team(), invite_member(text, text), transfer_ownership(uuid) from public, anon;
grant execute on function accept_invite(text), club_team(), invite_member(text, text), transfer_ownership(uuid) to authenticated;
