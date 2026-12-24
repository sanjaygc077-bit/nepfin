# Database migrations

All the SQL that sets up the Supabase (Postgres) backend for Nepcali FC.
Every file is **idempotent** — safe to run more than once.

## How to apply

**Option A — one command (needs the `psql` client):**

```bash
cd migrations
export SUPABASE_DB_URL="postgresql://postgres:<password>@<host>:5432/postgres"
./apply.sh          # schema + policies
./apply.sh --seed   # also insert sample roster / money data
```

Get `SUPABASE_DB_URL` from **Supabase → Project Settings → Database → Connection string → URI**.

**Option B — copy/paste:** open each file below **in the order listed** and run it in
**Supabase → SQL Editor → New query**.

## Order

### 1. Tables (`CORE`)
| # | File | Creates |
|---|------|---------|
| 1 | `schema.sql` | `players`, `payments` |
| 2 | `schema-tournament.sql` | `tournaments`, `matches`, `goals` (internal Cup, up to 20 teams; `tournaments.format` = league, groups or knockout) |
| 2b | `schema-penalties.sql` | `matches.pens_home / pens_away / pen_scorers` (shoot-outs) |
| 3 | `schema-history.sql` | `tournament_history` |
| 3b | `schema-squads.sql` | `tournaments.squads` (players in each cup team) |
| 4 | `schema-dashboard.sql` | `club_settings` (Starting XI, events, social links) |
| 5 | `schema-usage.sql` | visit analytics |
| 6 | `schema-polls.sql` | `polls`, `poll_responses` (RSVP) |
| 7 | `schema-results.sql` | `results` (external match cards) |
| 8 | `schema-snaps.sql` | `snaps` table + public `snaps` storage bucket |
| 9 | `schema-player-photos.sql` | `players.photo_url / photo_path / ratings` (reuses the `snaps` bucket) |
| 10 | `schema-expense-date.sql` | `payments.txn_date` |

### 2. Access rules (`POLICIES`) — run LAST
| File | Effect |
|------|--------|
| `schema-lockdown.sql` | Anyone can **view**. Only people in the `club_admins` table can **change** anything (`coach` = everything except Money, `admin` = everything). Payment rows are admin-only; totals were public through `money_summary()` until `schema-multiclub.sql` removed it. Anyone can still add an RSVP answer, but can't change or delete one. Also locks photo uploads in the `snaps` bucket to admins/coaches. |
| `schema-multiclub.sql` | Turns the site into a multi-club service. Adds `clubs` (name, address, colours, crest, banner, hero words, sponsors), `club_members` (owner / admin / coach / player), `club_invites` and `platform_admins`. Every table gets a `club_id`; existing rows become the first club (Nepcali FC). The app sends an `x-club-id` header and the database only shows and changes that club's rows. Run after `schema-lockdown.sql`. |
| `schema-secure-team.sql` | Invites that only work through the personal link the inviter sends, the team list, and handing over a club (owner only). Run right after `schema-multiclub.sql`. |
| `schema-open-scores.sql` | Adds `clubs.open_scores` (off by default). When an owner or admin switches it on in Cup > Setup, anyone can enter scores for the current cup through `enter_score()`; everything else stays editor-only. |
| `schema-keep-records.sql` | Deleting a player keeps their payments (`payments.player_name`). Matches with a result can only be erased by `generate_fixtures()`, which replaces a cup's fixtures in one step after the person agreed to it. |
| `schema-knockouts.sql` | `seed_knockouts()` adds each knockout match as soon as its two teams are known, whoever entered the deciding score. |
| `schema-no-truncate.sql` | Removes the default permission to empty whole tables from visitors and signed-in users. Run last. |

The table files above only switch Row Level Security **on**; they no longer add
any "anyone can edit" rules, so re-running one of them can't reopen the site.

### 3. Seeds (optional)
`seed-roster.sql`, `seed-money.sql`

## Adding or removing a coach / admin

Use the **Team & club** page inside the app (owner and admins see it in the menu):
type their email, pick Admin, Coach or Player, and send them the message it shows.
The message holds a personal link. They open it and sign in or create an account with that email;
the email alone, without the link, gives no access.

- Owner: everything, removes admins, hands over the club
- Admin: everything incl. Money and club details; can invite admins
- Coach: everything except Money and the team list
- Player: on the team list; read-only for now

New clubs: anyone signed in can tap **My clubs → Start a new club site** and becomes that club's owner.
