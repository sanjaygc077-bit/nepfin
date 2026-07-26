-- ============================================================
-- PENALTY SHOOTOUTS — knockout / final tiebreakers
-- Run in Supabase: SQL Editor > New query > Run
-- (Run AFTER schema-tournament.sql)
--
-- Only used when a knockout match (3rd-place play-off or Final)
-- ends level. The shootout score decides the winner. Penalty
-- goals are stored here on the match, NOT in the goals table, so
-- they never count toward a player's tournament goal tally.
-- ============================================================

alter table matches add column if not exists pens_home  int;   -- shootout score, home
alter table matches add column if not exists pens_away  int;   -- shootout score, away
-- [{team, scorer}, ...] successful penalty takers (informational)
alter table matches add column if not exists pen_scorers jsonb not null default '[]'::jsonb;
