-- ============================================================
-- KNOCKOUTS — the final appears as soon as the league is finished
-- Run in Supabase: SQL Editor > New query > Run
-- (Run AFTER schema-open-scores.sql and schema-keep-records.sql.
--  Safe to run more than once.)
--
-- Once every league match has a score, creates the final (1st v 2nd)
-- and, with four teams or more, the 3rd-place play-off (3rd v 4th).
-- Until a knockout match has a result its teams follow the table.
--
-- Whoever enters the last league score triggers this, so it also works
-- for visitors while the club lets anyone enter scores. The caller
-- chooses nothing: the teams come from the scores already saved.
-- Returns true if a match was added or changed.
-- ============================================================
create or replace function seed_knockouts(p_cup uuid)
returns boolean language plpgsql security definer set search_path = public
as $$
declare c uuid := request_club_id(); n_teams int; ids text[]; w record; ex matches; changed boolean := false;
begin
  if not coalesce(can_edit_club(c) and club_is_writable(c), false)
     and not exists (select 1 from clubs where id = c and open_scores and status = 'active') then
    raise exception 'Sign in as a coach or admin to set up the final';
  end if;
  -- Locked, so two people finishing the league together don't add two finals.
  select num_teams into n_teams from tournaments where id = p_cup and club_id = c for update;
  if not found then raise exception 'That cup is not in this club'; end if;

  if not exists (select 1 from matches where tournament_id = p_cup and coalesce(stage, 'league') in ('', 'league'))
     or exists (select 1 from matches where tournament_id = p_cup and coalesce(stage, 'league') in ('', 'league')
                and (home_goals is null or away_goals is null)) then
    return false;
  end if;

  -- Same order as the table in the app: points, goal difference, goals, letter.
  select array_agg(team order by pts desc, gf - ga desc, gf desc, team) into ids from (
    select t.team, coalesce(sum(r.pts), 0) pts, coalesce(sum(r.gf), 0) gf, coalesce(sum(r.ga), 0) ga
    from unnest((array['A','B','C','D','E','F','G'])[1:n_teams]) as t(team)
    left join (
      select home_team team, home_goals gf, away_goals ga,
             case when home_goals > away_goals then 3 when home_goals = away_goals then 1 else 0 end pts
      from matches where tournament_id = p_cup and coalesce(stage, 'league') in ('', 'league')
      union all
      select away_team, away_goals, home_goals,
             case when away_goals > home_goals then 3 when home_goals = away_goals then 1 else 0 end
      from matches where tournament_id = p_cup and coalesce(stage, 'league') in ('', 'league')
    ) r on r.team = t.team
    group by t.team) s;

  for w in select * from (values (1, 'third', ids[3], ids[4]), (2, 'final', ids[1], ids[2])) v(ord, stage, home, away)
           where home is not null and away is not null order by ord
  loop
    select * into ex from matches where tournament_id = p_cup and stage = w.stage order by match_no limit 1;
    if not found then
      insert into matches (club_id, tournament_id, match_no, stage, home_team, away_team)
      select c, p_cup, coalesce(max(match_no), 0) + 1, w.stage, w.home, w.away from matches where tournament_id = p_cup;
      changed := true;
    elsif (ex.home_team, ex.away_team) is distinct from (w.home, w.away) and not match_has_result(ex) then
      update matches set home_team = w.home, away_team = w.away where id = ex.id;
      changed := true;
    end if;
  end loop;
  return changed;
end;
$$;
revoke all on function seed_knockouts(uuid) from public;
grant execute on function seed_knockouts(uuid) to anon, authenticated;
