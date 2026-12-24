-- ============================================================
-- KEEP RECORDS — cup scores and payments can't disappear by accident
-- Run in Supabase: SQL Editor > New query > Run
-- (Run AFTER schema-multiclub.sql. Safe to run more than once.)
--
-- 1. Deleting a player keeps their payments, under their name.
-- 2. Matches that have a result can only be deleted by rebuilding the
--    cup's fixtures through generate_fixtures(), which checks that the
--    person was told how many results they are about to erase.
-- ============================================================

-- ---------- 1. Payments outlive the player ----------
alter table payments add column if not exists player_name text;  -- set when the player is deleted

alter table payments drop constraint if exists payments_player_id_fkey;
alter table payments add constraint payments_player_id_fkey
  foreign key (player_id) references players(id) on delete set null;

-- Security definer: a coach can delete a player but can't see payments.
create or replace function keep_player_payments()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  update payments set player_name = old.name where player_id = old.id;
  return old;
end;
$$;
drop trigger if exists keep_player_payments on players;
create trigger keep_player_payments before delete on players
  for each row execute function keep_player_payments();

-- ---------- 2. Results are only erased on purpose ----------
create or replace function match_has_result(m matches)
returns boolean language sql stable set search_path = public
as $$
  select m.home_goals is not null or m.away_goals is not null
      or m.pens_home is not null or m.pens_away is not null
      or m.pen_scorers <> '[]'::jsonb
      or exists (select 1 from goals g where g.match_id = m.id);
$$;

create or replace function guard_match_results()
returns trigger language plpgsql set search_path = public
as $$
begin
  -- Depth above 1: the whole cup or club is being deleted.
  if pg_trigger_depth() = 1
     and coalesce(current_setting('app.erase_results', true), '') <> 'yes'
     and match_has_result(old) then
    raise exception 'This match has a result, so it was not deleted';
  end if;
  return old;
end;
$$;
drop trigger if exists guard_match_results on matches;
create trigger guard_match_results before delete on matches
  for each row execute function guard_match_results();

-- A cup can't get the same fixture list twice.
create unique index if not exists matches_cup_no_idx on matches (tournament_id, match_no);

-- Replace the cup's fixtures in one step: all of it happens, or none.
-- p_pairs:   [["A","D"],["B","C"],…] in playing order.
-- p_results: how many matches with a result the person agreed to erase.
-- p_num_teams / p_names / p_squads: null leaves them as they are.
-- p_format:  see schema-tournament.sql. Left out with a new number of teams, it is
--            everyone plays everyone. A straight knockout has no pairs.
-- Runs with the caller's own rights, so the tables' rules still apply.
drop function if exists generate_fixtures(uuid, jsonb, int, int, jsonb, jsonb);  -- before p_format
create or replace function generate_fixtures(p_cup uuid, p_pairs jsonb, p_results int,
  p_num_teams int default null, p_names jsonb default null, p_squads jsonb default null,
  p_format jsonb default null)
returns void language plpgsql set search_path = public
as $$
declare n int; cup tournaments;
begin
  update tournaments set num_teams = coalesce(p_num_teams, num_teams),
    team_names = coalesce(p_names, team_names), squads = coalesce(p_squads, squads),
    format = coalesce(p_format, case when p_num_teams is null then format else '{}' end)
  where id = p_cup returning * into cup;
  if not found then raise exception 'Only a coach or admin can change the fixtures'; end if;
  if cup.num_teams not between 2 and 20 then raise exception 'A cup can have up to 20 teams'; end if;
  if jsonb_typeof(p_pairs) is distinct from 'array'
     or (jsonb_array_length(p_pairs) = 0 and cup.format->>'type' is distinct from 'knockout') then
    raise exception 'There are no fixtures to save';
  end if;
  -- Locked, so a score saved at this moment is either counted or refused.
  perform 1 from matches where tournament_id = p_cup for update;
  select count(*) into n from matches m where m.tournament_id = p_cup and match_has_result(m);
  if n > coalesce(p_results, 0) then
    raise exception 'This cup has % with a result. Nothing was changed. Reload the page and check the scores first.',
      case when n = 1 then '1 match' else n || ' matches' end;
  end if;
  perform set_config('app.erase_results', 'yes', true);
  delete from matches where tournament_id = p_cup;
  perform set_config('app.erase_results', '', true);
  insert into matches (tournament_id, match_no, stage, home_team, away_team)
  select p_cup, x.no, 'league', x.pair->>0, x.pair->>1
  from jsonb_array_elements(p_pairs) with ordinality as x(pair, no);
  -- A straight knockout starts with its first round (schema-knockouts.sql).
  if cup.format->>'type' = 'knockout' then perform seed_knockouts(p_cup); end if;
end;
$$;

revoke all on function keep_player_payments(), guard_match_results() from public, anon, authenticated;
revoke all on function generate_fixtures(uuid, jsonb, int, int, jsonb, jsonb, jsonb) from public, anon;
grant execute on function generate_fixtures(uuid, jsonb, int, int, jsonb, jsonb, jsonb) to authenticated;
