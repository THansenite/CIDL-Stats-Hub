This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Project Structure

```text
hockey-stats-hub/
├── docs/
│   ├── architecture.md      # How the scraper, DB, and website connect
│   ├── database-schema.md   # Table explanations & how historic/live data merge
│   └── scraping-notes.md    # GameSheet URLs, CSS selectors, and rate-limit rules
├── prisma/
│   └── schema.prisma        # Single source of truth for your PostgreSQL tables
├── scripts/
│   ├── scraper/             # Playwright scripts to scrape GameSheet UI
│   └── importers/           # One-off scripts to parse Excel/CSV historic files
├── src/
│   ├── app/                 # Next.js pages & API routes
│   ├── components/          # Reusable UI tables, player cards, charts
│   └── lib/                 # Shared DB client and helper functions
├── .env.example             # Template showing required env vars (safe to commit)
├── .env                     # Actual Neon DB URL (NEVER commit—gitignored)
└── README.md                # Setup instructions, scripts, and project overview
```

## Tech Stack

| Layer | Tool | Why It Fits |
| :--- | :--- | :--- |
| Website & API | Next.js (TypeScript) | Handles both the frontend UI and backend API routes in one codebase. |
| Database | Neon (PostgreSQL) | Free tier includes 1 GB storage, 100 compute-hours/month, and database branching for safe testing. |
| Database ORM | Prisma (or Drizzle) | Defines your tables in code, manages migrations, and gives you autocomplete for every query. |
| UI Scraper | Playwright | Runs a headless Chromium browser to render JavaScript-heavy GameSheet pages and extract stats. |
| Historic Imports | SheetJS (`xlsx`) + `csv-parse` | Reads `.xlsx` and `.csv` files directly in TypeScript so you can clean and insert them via Prisma. |

## Database Schema

This project uses PostgreSQL (hosted on Neon) managed via Prisma 8 (`prisma/contract.prisma`). The schema is designed for a draft league where divisions, teams, and rosters change every season, while supporting three levels of stat granularity: full play-by-play events, per-game box scores, and historic season-only totals.

### League Structure & People

| Table | Description |
| :--- | :--- |
| `Season` | Top-level container for each league season (e.g., `"2026-27 Winter"`), including start/end dates and optional GameSheet ID. |
| `Division` | Season-specific league divisions (e.g., Upper, Lower, Division A), allowing division structures to change from year to year. |
| `Team` | Season-specific teams linked to a `Season` and optional `Division`, storing team name, logo URL, and GameSheet ID. |
| `Person` | Single permanent record for every individual in the league—whether a skater, goalie, referee, or scorekeeper—plus a `isGoalieSubList` flag for unrostered spare goalies. |
| `RosterEntry` | Links a `Person` to a `Team` for a specific `Season`, tracking their role (`CAPTAIN`, `ALTERNATE_CAPTAIN`, `SKATER`, `GOALIE`), status (`ACTIVE`, `TRADED`, `INJURED`, `REPLACEMENT`), jersey number, and mid-season join/leave dates. |

### Games & Officiating

| Table | Description |
| :--- | :--- |
| `Game` | Stores every scheduled or completed event, including `gameType` (`PRESEASON`, `REGULAR_SEASON`, `PLAYOFFS`, `PRACTICE`), `status` (`SCHEDULED`, `IN_PROGRESS`, `FINAL`, `FORFEIT`, `ENDED_EARLY`, `CANCELLED`), rink location, scores, and notes for edge cases like injury-shortened games. |
| `GameOfficial` | Links a `Person` to a `Game` as a `REFEREE` or `SCOREKEEPER` (optional per game, since many historic games do not have officiating records). |

### Play-by-Play Events (GameSheet)

| Table | Description |
| :--- | :--- |
| `GoalEvent` | Granular goal records with period, timestamp (`timeInPeriod`), scoring team, scorer, primary/secondary assists, and situation flags (`isPowerPlay`, `isShortHanded`, `isEmptyNet`, `isGameWinner`, `isPenaltyShot`, `isShootout`). |
| `PenaltyEvent` | Granular penalty records with period, timestamp, offending player (nullable for bench minors), serving player, infraction name, penalty class (`MINOR`, `MAJOR`, `MISCONDUCT`, etc.), and decimal duration in minutes (e.g., `1.5` for 1:30 minors). |

### Box Scores & Historic Totals

| Table | Description |
| :--- | :--- |
| `GameSkaterStat` | Per-game skater box score totals (goals, assists, points, PIM, PP/SH/GWG, shots). Populated from GameSheet games or game-level historic spreadsheets. |
| `GameGoalieStat` | Per-game goalie box score totals (shots against, saves, goals against, minutes played, decision) with an `isSub` flag for goalies filling in on another team. |
| `HistoricSeasonStat` | Stores end-of-season skater and goalie totals imported from older Excel/CSV files where game-by-game logs do not exist, including `sourceFile` to track the origin spreadsheet. |

(Note: Anytime you tweak `contract.prisma` later during development, run `npx prisma contract emit` followed by `npx prisma db update` to sync changes to Neon.)

## How This Schema Handles Your League Rules

- **Draft League Volatility:** `Division` and `Team` belong to a specific `Season`, so divisions and team names can change completely every year without breaking history.
- **Unified `Person` Table:** One record per human. A person can have a `RosterEntry` on a team, appear in `GameOfficial` as a `REFEREE` or `SCOREKEEPER`, and/or be flagged `isGoalieSubList = true` for goalies not rostered on a team.
- **Trades, Injuries & Goalie Subs:** `RosterEntry` tracks a player's `role` (`CAPTAIN`, `ALTERNATE_CAPTAIN`, `SKATER`, `GOALIE`) and `status` (`ACTIVE`, `TRADED`, `INJURED`, `REPLACEMENT`) with optional `joinedAt`/`leftAt` dates. `GameGoalieStat` links directly to `Person` and `Team` with an `isSub` flag so any goalie can sub for any team.
- **Three Levels of Stat Granularity:**

1. **Play-by-Play (`GoalEvent`, `PenaltyEvent`):** Full GameSheet detail with timestamps and flags.
2. **Game Box Scores (`GameSkaterStat`, `GameGoalieStat`):** Works for both GameSheet games and historic game-level spreadsheets.
3. **Season Totals (`HistoricSeasonStat`):** Stores older end-of-season CSV/Excel totals where individual game logs don't exist.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
