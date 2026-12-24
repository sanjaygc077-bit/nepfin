-- ============================================================
-- KNOCKOUTS — each match appears as soon as its two teams are known
-- Run in Supabase: SQL Editor > New query > Run
-- (Run AFTER schema-open-scores.sql and schema-keep-records.sql.
--  Safe to run more than once.)
--
-- The first round comes from tournaments.format (see schema-tournament.sql),
-- once every league or group match has a score; a straight knockout has none,
-- so it starts at once. A later match appears when both matches before it have
-- a winner (on penalties if one ended level). Until a knockout match has a
-- result its teams follow the results it was made from.
--
-- Whoever enters the deciding score triggers this, so it also works
-- for visitors while the club lets anyone enter scores. The caller
-- chooses nothing: the teams come from the scores already saved.
-- Returns true if a match was added or changed.
-- ============================================================

-- Which team won a knockout match; null while that isn't decided.
create or replace function match_winner(m matches)
returns text language sql immutable set search_path = public
as $$
  select case
    when m.home_goals > m.away_goals then m.home_team
    when m.away_goals > m.home_goals then m.away_team
    when m.home_goals = m.away_goals and m.pens_home > m.pens_away then m.home_team
    when m.home_goals = m.away_goals and m.pens_away > m.pens_home then m.away_team
  end;
$$;

-- Sets the teams of one knockout match. Only seed_knockouts() calls it.
create or replace function put_knockout(p_cup uuid, p_stage text, p_slot int, p_home text, p_away text)
returns boolean language plpgsql set search_path = public
as $$
declare ex matches;
begin
  if p_home is null or p_away is null then return false; end if;
  select * into ex from matches where tournament_id = p_cup and stage = p_stage
   and coalesce(slot, 1) = p_slot order by match_no limit 1;
  if not found then
    insert into matches (club_id, tournament_id, match_no, stage, slot, home_team, away_team)
    select t.club_id, p_cup, (select coalesce(max(match_no), 0) + 1 from matches where tournament_id = p_cup), p_stage, p_slot, p_home, p_away
    from tournaments t where t.id = p_cup;
    return true;
  end if;
  if (ex.home_team, ex.away_team) is not distinct from (p_home, p_away) or match_has_result(ex) then return false; end if;
  update matches set home_team = p_home, away_team = p_away where id = ex.id;
  return true;
end;
$$;

create or replace function seed_knockouts(p_cup uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare
  c uuid := request_club_id(); cup tournaments; changed boolean := false;
  places jsonb;            -- {"1.1":"A", …} who came where: place.group
  slots jsonb; third jsonb;
  teams text[]; byes boolean[]; next_teams text[]; next_byes boolean[]; lost text[] := '{}';
  size int; round text; m matches; a int; b int;
begin
  if not coalesce(can_edit_club(c) and club_is_writable(c), false)
     and not exists (select 1 from clubs where id = c and open_scores and status = 'active') then
    raise exception 'Sign in as a coach or admin to set up the final';
  end if;
  -- Locked, so two people entering the deciding scores together don't add a match twice.
  select * into cup from tournaments where id = p_cup and club_id = c for update;
  if not found then raise exception 'That cup is not in this club'; end if;

  if (cup.format->>'type' is distinct from 'knockout'
      and not exists (select 1 from matches where tournament_id = p_cup and coalesce(stage, 'league') in ('', 'league')))
     or exists (select 1 from matches where tournament_id = p_cup and coalesce(stage, 'league') in ('', 'league')
                and (home_goals is null or away_goals is null)) then
    return false;
  end if;

  -- Same order as the tables in the app: points, goal difference, goals, letter.
  select jsonb_object_agg(place || '.' || grp, team) into places
  from (
    select t.team, g.grp,
           row_number() over (partition by g.grp
             order by coalesce(sum(r.pts), 0) desc, coalesce(sum(r.gf - r.ga), 0) desc, coalesce(sum(r.gf), 0) desc, t.no) place
    from unnest((string_to_array('A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,Q,R,S,T', ','))[1:cup.num_teams]) with ordinality as t(team, no)
    cross join lateral (select case when cup.format->>'type' = 'groups' then coalesce((cup.format->'groups'->>t.team)::int, 1) else 1 end) g(grp)
    left join (
      select home_team team, home_goals gf, away_goals ga,
             case when home_goals > away_goals then 3 when home_goals = away_goals then 1 else 0 end pts
      from matches where tournament_id = p_cup and coalesce(stage, 'league') in ('', 'league')
      union all
      select away_team, away_goals, home_goals,
             case when away_goals > home_goals then 3 when home_goals = away_goals then 1 else 0 end
      from matches where tournament_id = p_cup and coalesce(stage, 'league') in ('', 'league')
    ) r on r.team = t.team
    group by t.team, t.no, g.grp) s;

  slots := coalesce(cup.format->'bracket', '["1.1","2.1"]');
  third := case when cup.format ? 'third' then cup.format->'third' else '["3.1","4.1"]' end;
  select array_agg(case when x.s ~ '^[A-T]$' then x.s else places->>x.s end order by x.i), array_agg(x.s is null order by x.i)
    into teams, byes from jsonb_array_elements_text(slots) with ordinality x(s, i);
  size := coalesce(array_length(teams, 1), 0);
  if size not in (2, 4, 8, 16, 32) then return false; end if;

  -- From the first round to the final: the winners of two neighbours meet next.
  while size > 1 loop
    round := case size when 2 then 'final' when 4 then 'semi' when 8 then 'quarter' else 'r' || size end;
    if round = 'final' then
      if jsonb_typeof(third) = 'array' then
        changed := put_knockout(p_cup, 'third', 1, places->>(third->>0), places->>(third->>1)) or changed;
      elsif third = 'true' then
        changed := put_knockout(p_cup, 'third', 1, lost[1], lost[2]) or changed;
      end if;
    end if;
    next_teams := '{}'; next_byes := '{}';
    for i in 1 .. size / 2 loop
      a := i * 2 - 1; b := i * 2;
      if byes[a] or byes[b] then
        next_teams := next_teams || case when byes[a] then teams[b] else teams[a] end;
        next_byes := next_byes || (byes[a] and byes[b]);
        continue;
      end if;
      changed := put_knockout(p_cup, round, i, teams[a], teams[b]) or changed;
      select * into m from matches where tournament_id = p_cup and stage = round and coalesce(slot, 1) = i order by match_no limit 1;
      next_teams := next_teams || match_winner(m);
      next_byes := next_byes || false;
      if round = 'semi' then
        lost := lost || case match_winner(m) when m.home_team then m.away_team when m.away_team then m.home_team end;
      end if;
    end loop;
    teams := next_teams; byes := next_byes; size := size / 2;
  end loop;
  return changed;
end;
$$;
revoke all on function match_winner(matches), put_knockout(uuid, text, int, text, text) from public, anon, authenticated;
revoke all on function seed_knockouts(uuid) from public;
grant execute on function seed_knockouts(uuid) to anon, authenticated;
