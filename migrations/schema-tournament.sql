-- ============================================================
-- TOURNAMENT tables — run this AFTER schema.sql
-- Paste into Supabase: SQL Editor > New query > Run
-- ============================================================

-- A tournament = one event with N teams. We keep a single
-- "active" tournament at a time for simplicity, but the table
-- supports many.
create table if not exists tournaments (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default 'NEP Cali',
  num_teams   int  not null default 4,
  team_names  jsonb not null default '{}'::jsonb,  -- {"A":"Lions","B":"Tigers",...}
  created_at  timestamptz default now()
);

-- How the cup is played (up to 20 teams). '{}' = everyone plays everyone, then a final.
--   type     'league' | 'groups' | 'knockout'
--   groups   {"A":1,"B":2,…}   the group each team plays in
--   bracket  the first knockout round, two by two: "2.1" = 2nd of group 1 (a league
--            is group 1), "C" = team C, null = nobody, so the other team skips the
--            round. Its length is 2, 4, 8, 16 or 32; [] = the table decides.
--   third    3rd-place play-off: true = the losing semi-finalists, ["3.1","4.1"] = these
--            two, null = none
--   through, order   what was chosen in Setup, to show it there again
alter table tournaments add column if not exists format jsonb not null default '{}'::jsonb;

-- Each league + knockout match.
create table if not exists matches (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid references tournaments(id) on delete cascade,
  match_no      int,                 -- ordering within the tournament
  stage         text default 'league',  -- 'league' (also group matches) | 'r32' | 'r16' | 'quarter' | 'semi' | 'third' | 'final'
  home_team     text,                -- team id letter, e.g. "A"
  away_team     text,
  home_goals    int,                 -- null until played
  away_goals    int,
  created_at    timestamptz default now()
);

-- Place of a knockout match in its round, counted from the top of the bracket.
alter table matches add column if not exists slot int;

-- Goal scorers, linked to a match. Names are free text (independent
-- of the roster, per your choice).
create table if not exists goals (
  id          uuid primary key default gen_random_uuid(),
  match_id    uuid references matches(id) on delete cascade,
  team        text,                  -- which team the scorer is on
  scorer      text,                  -- player name (free text)
  created_at  timestamptz default now()
);

-- ============================================================
-- Row Level Security on; rules are in schema-lockdown.sql.
-- ============================================================
alter table tournaments enable row level security;
alter table matches     enable row level security;
alter table goals       enable row level security;

-- Access rules (who can read / edit) live in schema-lockdown.sql — run that last.
