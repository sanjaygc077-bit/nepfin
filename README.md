# NEP Cali Manager

A lightweight, single-page web app for running a football (soccer) club — Nepcali FC. It tracks tournaments, live scores and standings, the starting XI, the player roster, and club money, all backed by [Supabase](https://supabase.com).

The entire frontend is a single `index.html` (vanilla HTML/CSS/JS, no build step). Data is stored in Supabase Postgres with Row Level Security controlling who can read and write.

## Features

| Tab | What it does | Access |
|-----|--------------|--------|
| Cup | Up to 20 teams as a league, in groups then knockouts, or as a straight knockout; score entry, goal scorers, squads with a team randomizer, saved history of completed tournaments | Public read/write |
| Dash | Club dashboard: upcoming tournament/events, money totals | Public read |
| XI | Starting XI builder (formation + 11 picks) | Public read |
| Roster | Player list with inline editing; import from a pasted list, CSV, Excel file or photo | Public read, login to edit |
| Money | Fees, balances, and payment tracking | Login only |

Other bits:
- Public welcome/landing page with club banner
- Unique-visitor counter (privacy-preserving: stores only a salted SHA-256 hash of the IP, never the raw IP)

## Tech stack

- Frontend: single `index.html` — plain HTML, CSS, and JavaScript (no framework, no bundler)
- Backend: Supabase (Postgres + Auth + Row Level Security)
- Config: `config.js` holds the Supabase project URL and anon public key

## Project structure

```
nepfin/
├── index.html              # Page layout
├── js/app.js               # App logic (a club's site)
├── js/format.js            # Cup formats: league, groups, knockout, and Cup > Setup
├── js/randomizer.js        # Cup team randomizer (whole pool / round by round)
├── js/import.js            # Roster import (pasted list, CSV, Excel, photo)
├── js/club.js              # Which club, its branding, Team & club page
├── js/landing.js           # Product page + "Create your club" wizard
├── css/styles.css          # Styles (club site)
├── css/landing.css         # Styles (product page)
├── config.js               # Supabase URL + anon key
├── club-banner.png         # Landing page banner
└── migrations/             # All database SQL — see migrations/README.md
    ├── schema*.sql         # Tables
    ├── schema-lockdown.sql # Who can view / edit (run last)
    └── seed-*.sql          # Optional sample data
```

## Setup

### 1. Create a Supabase project
Sign in at [supabase.com](https://supabase.com) and create a new project.

### 2. Run the SQL files
Follow [`migrations/README.md`](migrations/README.md): run the table files in the
order listed, then `schema-lockdown.sql` **last**. That one makes the site
read-only for visitors and lets only the people in the `club_admins` table edit.

### 3. Configure credentials
In **Project Settings > API**, copy your **Project URL** and **anon public** key into `config.js`:

```js
const SUPABASE_URL      = "https://YOUR-PROJECT.supabase.co";
const SUPABASE_ANON_KEY = "your-anon-public-key";
```

The anon key is safe to ship in frontend code — Row Level Security policies decide what it can actually do. Never put the `service_role` key here.

### 4. Run locally
It's a static site, so any static server works:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

Or just open `index.html` directly in a browser.

## Access model

- **Cup data** (tournaments, matches, goals): anyone can read and write — no login needed.
- **Roster & payment totals**: anyone can read; only logged-in users can add, edit, or delete.
- **Money transactions**: editing is login-gated in the UI.

> Note: payments are publicly *readable* by design so the dashboard can show money totals. Don't store anything sensitive you wouldn't want public.

## Addresses

- `…/nepfin/?club=<address>` — a club's site (e.g. `?club=nepcali`).
- `…/nepfin/?home` — the product page: what the app does, **Create your club**, **Find my club**.
- `…/nepfin/?start=1` — the product page with the setup wizard open.
- `…/nepfin/` (no club) — the product page for new visitors. Old links like
  `…/nepfin/#rsvp`, and anyone whose device has opened a club before, are sent on
  to that club (`LEGACY_CLUB` in `config.js` for links from before clubs existed).

## Deployment

Being a static site, it can be hosted on any static host (e.g. GitHub Pages, Netlify, Vercel, or Supabase Storage). Just deploy the folder and make sure `config.js` points at your Supabase project.
