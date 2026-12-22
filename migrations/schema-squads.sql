-- ============================================================
-- CUP SQUADS — which players are in each cup team
-- Run in Supabase: SQL Editor > New query > Run
-- (Run AFTER schema-tournament.sql)
--
-- Keyed by the same team letters as team_names:
--   {"A":[{"id":"<players.id>","name":"Manoj Acharya"},{"name":"Guest"}], ...}
-- Roster players carry their id; guests who aren't on the roster only have
-- a name. The name is kept with the id so the squad still reads correctly
-- if the player is later removed from the roster. A captain chosen in the
-- team randomizer also has "captain": true.
--
-- Who can read / edit is already covered by the tournaments table rules.
-- ============================================================

alter table tournaments add column if not exists squads jsonb not null default '{}'::jsonb;
