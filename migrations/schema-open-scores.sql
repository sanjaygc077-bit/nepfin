-- ============================================================
-- OPEN SCORES — let people enter Cup scores without signing in
-- Run in Supabase: SQL Editor > New query > Run
-- (Run AFTER schema-multiclub.sql)
--
-- Off for every club until its owner or an admin switches it on in
-- Cup > Setup. While on, anyone with the link can set the score of a
-- match in the club's current cup, and nothing else: goal scorers,
-- penalties, squads, fixtures and history still need an editor.
-- The tables' own rules don't change; visitors only go through
-- enter_score().
-- ============================================================

alter table clubs add column if not exists open_scores boolean not null default false;

create or replace function set_open_scores(p_on boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare c uuid := request_club_id();
begin
  if not can_manage_club(c) then raise exception 'Only the club owner or an admin can change this'; end if;
  update clubs set open_scores = coalesce(p_on, false) where id = c;
end;
$$;

-- p_side: 'h' (home) or 'a' (away). p_goals: null clears the box.
create or replace function enter_score(p_match uuid, p_side text, p_goals int)
returns void language plpgsql security definer set search_path = public
as $$
declare c uuid := request_club_id(); cup uuid;
begin
  if not exists (select 1 from clubs where id = c and open_scores and status = 'active') then
    raise exception 'Sign in as a coach or admin to enter scores';
  end if;
  if p_side is null or p_side not in ('h', 'a') or p_goals not between 0 and 99 then
    raise exception 'Scores go from 0 to 99';
  end if;
  -- The current cup: the newest one that has fixtures (same as the app).
  select t.id into cup from tournaments t
   where t.club_id = c and exists (select 1 from matches m where m.tournament_id = t.id)
   order by t.created_at desc limit 1;
  update matches set
    home_goals = case when p_side = 'h' then p_goals else home_goals end,
    away_goals = case when p_side = 'a' then p_goals else away_goals end
  where id = p_match and club_id = c and tournament_id = cup;
  if not found then raise exception 'That match is not in the current cup'; end if;
end;
$$;

revoke all on function set_open_scores(boolean), enter_score(uuid, text, int) from public, anon;
grant execute on function set_open_scores(boolean) to authenticated;
grant execute on function enter_score(uuid, text, int) to anon, authenticated;
