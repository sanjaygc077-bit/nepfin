-- ============================================================
-- NEP Cali full-stack schema
-- Paste this whole file into Supabase: SQL Editor > New query > Run
-- ============================================================

-- 1. PLAYERS (roster)
create table if not exists players (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  position    text,                       -- GK, DEF, MID, FWD
  team        text,                        -- A, B, C, D...
  jersey_no   int,                         -- jersey number
  created_at  timestamptz default now()
);

-- 2. PAYMENTS (money tracking: fees, balances)
create table if not exists payments (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid references players(id) on delete cascade,
  amount      numeric(10,2) not null,      -- positive = paid, negative = owed/adjustment
  note        text,                        -- "registration fee", "jersey", etc.
  paid        boolean default false,       -- has this been settled?
  created_at  timestamptz default now()
);

-- ============================================================
-- Row Level Security (RLS)
-- RLS is switched on here; the actual rules are in schema-lockdown.sql.
-- ============================================================
alter table players  enable row level security;
alter table payments enable row level security;

-- Optional: a unique jersey number per team (uncomment to enforce)
-- create unique index uniq_jersey_per_team on players (team, jersey_no);

-- Access rules (who can read / edit) live in schema-lockdown.sql — run that last.
