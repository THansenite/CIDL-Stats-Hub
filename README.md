# CIDL Hockey Stats Hub

A full-stack Next.js and PostgreSQL web application that scrapes live adult recreational ice hockey data from GameSheet, stores it in Neon PostgreSQL via Prisma 8, and merges it with historic Excel/CSV league statistics.

## Tech Stack

| Layer | Tool | Purpose |
| :--- | :--- | :--- |
| **Website & API** | Next.js (App Router, TypeScript, Tailwind CSS) | Frontend UI and backend API routes in a single codebase. |
| **Database** | Neon (PostgreSQL) | Serverless PostgreSQL hosting with database branching for testing. |
| **ORM** | Prisma 8 (`prisma/contract.prisma`) | Declarative schema management, contract emission, and type-safe queries. |
| **UI Scraper** | Playwright + `tsx` | Drives a persistent local Chrome session to bypass Cloudflare and sync GameSheet data. |
| **Historic Imports** | SheetJS (`xlsx`) + `csv-parse` | Parses legacy `.xlsx` and `.csv` league spreadsheets into PostgreSQL. |

## Project Structure

```text
hockey-stats-hub/
├── docs/
│   ├── architecture.md      # How the scraper, DB, and website connect
│   ├── database-schema.md   # Table explanations & how historic/live data merge
│   └── scraping-notes.md    # GameSheet URLs, selectors, and rate-limit rules
├── prisma/
│   └── contract.prisma      # Prisma 8 schema (single source of truth)
├── scripts/
│   ├── scraper/             # Playwright scripts to scrape GameSheet
│   └── importers/           # One-off scripts to import historic Excel/CSV files
├── src/
│   ├── app/                 # Next.js pages & API routes
│   ├── components/          # Reusable UI tables, player cards, charts
│   ├── lib/                 # Shared helpers
│   └── prisma/              # Prisma 8 database client
├── .env.example             # Template showing required env vars (safe to commit)
├── .env                     # Actual Neon DATABASE_URL (gitignored)
└── README.md
```

## Getting Started

### Prerequisites

- Node.js 20+ (LTS)
- Google Chrome installed locally (required for Playwright scrapers)
- A `.env` file with a valid Neon `DATABASE_URL` (copy from `.env.example`)

### Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Prisma 8 Database Workflow

Whenever you modify `prisma/contract.prisma`, emit the contract artifacts and sync them to Neon:

```bash
npx prisma contract emit
npx prisma db update
npx prisma db verify --json
```

## Database Schema

The schema in `prisma/contract.prisma` is designed for a volatile draft league where divisions, teams, and rosters change every season, while supporting three levels of stat granularity: play-by-play events, per-game box scores, and historic season-only totals.

### League Structure & People

| Table | Description |
| :--- | :--- |
| `Season` | Top-level container for each season (e.g., `"2026-27 CIDL Winter"`), with dates and optional `externalGameSheetId`. |
| `Division` | Season-specific divisions (`D1`, `D2`, `D3`), allowing division structures to change year to year. |
| `Team` | Season-specific teams linked to a `Season` and optional `Division`, storing team name, logo URL, and GameSheet ID. |
| `Person` | Single permanent record per individual (skater, goalie, referee, or scorekeeper), plus `isGoalieSubList` for unrostered spare goalies. |
| `RosterEntry` | Links a `Person` to a `Team` per `Season`, tracking `role` (`CAPTAIN`, `ALTERNATE_CAPTAIN`, `SKATER`, `GOALIE`), `status` (`ACTIVE`, `TRADED`, `INJURED`, `REPLACEMENT`), jersey number, and mid-season `joinedAt`/`leftAt` dates. |

### Games & Officiating

| Table | Description |
| :--- | :--- |
| `Game` | Stores scheduled and completed games, including `gameType` (`PRESEASON`, `REGULAR_SEASON`, `PLAYOFFS`, `PRACTICE`), `status` (`SCHEDULED`, `IN_PROGRESS`, `FINAL`, `FORFEIT`, `ENDED_EARLY`, `CANCELLED`), rink location, scores, and `statusNotes`. |
| `GameOfficial` | Optionally links a `Person` to a `Game` as a `REFEREE` or `SCOREKEEPER`. |

### Play-by-Play, Box Scores & Historic Totals

| Table | Description |
| :--- | :--- |
| `GoalEvent` | Play-by-play goal records with period, `timeInPeriod`, scoring team, scorer, primary/secondary assists, and flags (`isPowerPlay`, `isShortHanded`, `isEmptyNet`, `isGameWinner`, `isPenaltyShot`, `isShootout`). |
| `PenaltyEvent` | Play-by-play penalty records with period, `timeInPeriod`, offending player (nullable for bench minors), serving player, infraction, penalty class (`MINOR`, `MAJOR`, `MISCONDUCT`, etc.), and decimal `durationMinutes` (e.g., `1.5` for 1:30 minors). |
| `GameSkaterStat` | Per-game skater box score totals (goals, assists, points, PIM, PP/SH/GWG, shots) from GameSheet or game-level historic spreadsheets. |
| `GameGoalieStat` | Per-game goalie box score totals (shots against, saves, goals against, minutes played, decision) with an `isSub` flag for goalies filling in on any team. |
| `HistoricSeasonStat` | End-of-season skater and goalie totals imported from older Excel/CSV files where game-by-game logs do not exist, with `sourceFile` tracking. |

## GameSheet Scrapers

Both scrapers launch local Google Chrome using Playwright's `launchPersistentContext` (`.playwright-profile/`) with automation flags stripped so requests clear Cloudflare. If Cloudflare prompts for verification, click the checkbox in Chrome and the script will resume automatically.

### 1. Schedule Scraper (`scripts/scraper/scrape-schedule.ts`)

- **What it captures:** Ensures the active `Season` (`15916`) and `Division` records (`D1`/`86326`, `D2`/`90705`, `D3`/`90706`) exist, upserts `Team` records and logos, and captures all scheduled/completed `Game` rows (date/time in Central Time, rink, status, and final scores).
- **How it works:** Resets GameSheet's virtualized schedule table (`data-slot="virtual-table-row"`) to the top, sweeps downward to collect all games deduplicated by `externalGameSheetId`, and idempotently upserts into Neon.

### 2. Box Score Scraper (`scripts/scraper/scrape-boxscore.ts`)

- **What it captures:** Backfills `Team.externalGameSheetId` and exact game details; creates/updates `Person` (with `official-` prefixed IDs for referees/scorekeepers) and `RosterEntry` records; populates `GameSkaterStat`, `GameGoalieStat`, `GoalEvent`, `PenaltyEvent`, and `GameOfficial`.
- **How it works:** Queries Neon for `FINAL` games sorted chronologically, skips games that already have `GameSkaterStat` rows (unless `--force` or `--game-id` is passed), and fetches `/api/games/game/{id}/detail` directly inside the Chrome session with a `1500ms` delay between games.
- **Field-by-field diff & update:** Preserves untouched rows and database IDs during re-scrapes rather than wiping and replacing:
  - `GameSkaterStat` & `GameGoalieStat` are matched by `(teamId, personId)` and updated only if a stat changed.
  - `GoalEvent` & `PenaltyEvent` use a 3-pass diff (skip exact matches → update in place on matching `(teamId, period, timeInPeriod)` → insert/delete leftovers).
  - `GameOfficial` is matched by `(personId, role)`.
  - Logs a per-game diff summary (`+created/~updated/-deleted (unchanged)`) to the terminal.

### Running the Scrapers

```bash
# Schedule scraper
npm run scrape:schedule:dry    # Preview to scripts/scraper/schedule-dry-run.json
npm run scrape:schedule        # Sync schedule to Neon

# Box score scraper (all unscraped FINAL games)
npm run scrape:boxscore:dry    # Preview to scripts/scraper/boxscore-dry-run.json
npm run scrape:boxscore        # Sync box scores to Neon
```

**Passing extra flags (`--force` / `--game-id`):** Use `--` so npm forwards arguments to `tsx`:

```bash
# Re-scrape all FINAL games and apply only changed fields
npm run scrape:boxscore -- --force

# Re-scrape a single game after a scorekeeper stat correction
npm run scrape:boxscore -- --game-id 3162147 --force

# Dry-run a single game
npm run scrape:boxscore:dry -- --game-id 3162147
```

*(Note: `.playwright-profile/` and `scripts/scraper/*-dry-run.json` are gitignored and stay local.)*