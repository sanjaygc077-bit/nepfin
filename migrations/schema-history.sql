-- ============================================================
-- TOURNAMENT HISTORY — saved records of completed tournaments
-- Run in Supabase: SQL Editor > New query > Run
-- (Run AFTER schema.sql and schema-tournament.sql)
--
-- Each row is a snapshot taken when you press "Finish & save" on
-- the Cup > Table tab: final standings, champion, and top scorers
-- frozen at that moment. Deleting/regenerating the live tournament
-- does NOT affect these records.
-- ============================================================

create table if not exists tournament_history (
  id           uuid primary key default gen_random_uuid(),
  name         text,
  num_teams    int,
  champion     text,                          -- team name, or null
  runner_up    text,                          -- team name, or null
  standings    jsonb not null default '[]'::jsonb,  -- [{team,p,w,d,l,gf,ga,gd,pts}, ...]
  top_scorers  jsonb not null default '[]'::jsonb,  -- [{name,team,goals}, ...]
  final_match  jsonb,                               -- {home,away,hs,as,home_scorers[],away_scorers[]} or null
  team_names   jsonb not null default '{}'::jsonb,
  completed_at timestamptz default now()
);

-- For databases created before final_match existed, add the column in place.
alter table tournament_history add column if not exists final_match jsonb;

-- Anyone can read; only club admins/coaches can write (schema-lockdown.sql).
alter table tournament_history enable row level security;

-- Access rules (who can read / edit) live in schema-lockdown.sql — run that last.
