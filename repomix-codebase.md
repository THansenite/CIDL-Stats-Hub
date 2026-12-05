This file is a merged representation of a subset of the codebase, containing files not matching ignore patterns, combined into a single document by Repomix.

# File Summary

## Purpose
This file contains a packed representation of a subset of the repository's contents that is considered the most important context.
It is designed to be easily consumable by AI systems for analysis, code review,
or other automated processes.

## File Format
The content is organized as follows:
1. This summary section
2. Repository information
3. Directory structure
4. Repository files (if enabled)
5. Multiple file entries, each consisting of:
  a. A header with the file path (## File: path/to/file)
  b. The full contents of the file in a code block

## Usage Guidelines
- This file should be treated as read-only. Any changes should be made to the
  original repository files, not this packed version.
- When processing this file, use the file path to distinguish
  between different files in the repository.
- Be aware that this file may contain sensitive information. Handle it with
  the same level of security as you would the original repository.

## Notes
- Some files may have been excluded based on .gitignore rules and Repomix's configuration
- Binary files are not included in this packed representation. Please refer to the Repository Structure section for a complete list of file paths, including binary files
- Files matching these patterns are excluded: .agents/**, .claude/**, .cursor/**, .devin/**, migrations/snapshots/**, src/prisma/contract.json, src/prisma/contract.d.ts, public/**, **/.env*, package-lock.json, **/*.xlsx, **/*.csv, **/*.png, **/*.jpg, **/*.ico, public/**
- Files matching patterns in .gitignore are excluded
- Files matching default ignore patterns are excluded
- Files are sorted by Git change count (files with more changes are at the bottom)

# Directory Structure
````
.github/
  workflows/
    scrape-gamesheet.yml
docs/
  architecture.md
  database-schema.md
  scraping-notes.md
  todo.md
migrations/
  app/
    refs/
      db.json
scripts/
  importers/
    import-historic-schedule.ts
  scraper/
    index.ts
    scrape-boxscore.ts
    scrape-schedule.ts
src/
  app/
    games/
      [id]/
        page.tsx
    historic/
      page.tsx
    players/
      [id]/
        page.tsx
    schedule/
      page.tsx
    teams/
      [id]/
        page.tsx
    globals.css
    layout.tsx
    page.tsx
  components/
    HistoricSeasonStandingsTable.tsx
    HistoricStandingsTable.tsx
    HistoricTabs.tsx
    LeagueDashboard.tsx
    ScheduleView.tsx
    TopNav.tsx
  lib/
    games.ts
    historic.ts
    profiles.ts
    stats.ts
  prisma/
    contract.prisma
    db.ts
.gitattributes
.gitignore
AGENTS.md
eslint.config.mjs
next.config.ts
package.json
prisma-8.md
prisma.config.ts
README.md
repomix.config.json
tsconfig.json
````

# Files

## File: docs/architecture.md
````markdown

````

## File: docs/database-schema.md
````markdown

````

## File: docs/scraping-notes.md
````markdown

````

## File: migrations/app/refs/db.json
````json
{
  "hash": "87e2ac1c8995f1802317bcdb8e26a66c76355bbf9c065d91129fb128d6a26eb7",
  "invariants": []
}
````

## File: scripts/scraper/index.ts
````typescript
import "dotenv/config";
import { chromium } from "playwright";

async function main() {
  const url = process.env["GAMESHEET_URL"];

  if (!url) {
    throw new Error("Set GAMESHEET_URL in .env before running the scraper.");
  }

  const browser = await chromium.launch({ headless: true });

  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: "networkidle" });
    console.log(`Loaded ${url}`);
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
````

## File: scripts/scraper/scrape-boxscore.ts
````typescript
// scripts/scraper/scrape-boxscore.ts
import { chromium, type Page } from 'playwright';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { db } from '../../src/prisma/db';

const SEASON_EXTERNAL_ID = '15916';

// --- Raw GameSheet API Types (from /api/games/game/:id/detail) ---

interface GsPlayer {
  id: number;
  firstName: string;
  lastName: string;
  number: string;
  position: string;
  status: string; // e.g. "playing"
  affiliated: boolean;
  stats: {
    g: number;
    a: number;
    pts: number;
    pim: number;
    ppg: number;
    shg: number;
    gwg: number;
    eng: number;
    shots: number;
  };
}

interface GsGoalie {
  id: number;
  firstName: string;
  lastName: string;
  number: string;
  status: string;
  affiliated?: boolean;
  stats: {
    ga: number;
    sa: number;
    toi: number; // seconds (e.g. 3240 = 54 minutes)
    win: number;
    loss: number;
    shutout: number;
  };
}

interface GsGoalEvent {
  period: string | number;
  clockTime: string;
  scorer: number | null;
  assist1: number | null;
  assist2: number | null;
  ppg: boolean;
  shg: boolean;
  en: boolean;
  gwg: boolean;
  ps?: boolean;
  so?: boolean;
}

interface GsPenaltyEvent {
  id: number;
  penalized?: {
    id: string | number;
    type: string; // e.g. "players"
  } | null;
  penalty: {
    code?: string;
    clockTime: string;
    duration?: string; // e.g. "00:02:00" or "00:01:30"
    label: string; // e.g. "Cross-Checking - Minor"
    length?: string; // e.g. "2"
    major?: boolean;
    period: string | number;
    penalty_class?: string; // e.g. "minor"
  };
  served_by?: string | number | null;
}

interface GsReferee {
  id: number | string;
  position: string; // e.g. "head_referee", "linesman", "scorekeeper"
  firstName: string;
  lastName: string;
}

interface GsGameDetailResponse {
  status: string;
  data: {
    status: string;
    game: {
      id: number;
      seasonId: number;
      scheduledStartTime: string;
      location: string | null;
      hasOvertime: boolean;
      hasShootout: boolean;
    };
    teams: {
      home: { id: number; title: string };
      visitor: { id: number; title: string };
    };
    score: {
      home: { final: number };
      visitor: { final: number };
    };
    lineups: {
      home: { players: GsPlayer[]; goalies: GsGoalie[] };
      visitor: { players: GsPlayer[]; goalies: GsGoalie[] };
    };
    boxScore: {
      goals: { home: GsGoalEvent[]; visitor: GsGoalEvent[] };
      penalties: { home: GsPenaltyEvent[]; visitor: GsPenaltyEvent[] };
      referees: GsReferee[];
    };
  };
}

interface DiffCounts {
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
}

function emptyCounts(): DiffCounts {
  return { created: 0, updated: 0, deleted: 0, unchanged: 0 };
}

function fmtCounts(label: string, c: DiffCounts): string {
  return `${label}: +${c.created}/~${c.updated}/-${c.deleted} (${c.unchanged} same)`;
}

// --- Helpers ---

function toTitleCase(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function parsePeriod(p: string | number | undefined): number {
  if (typeof p === 'number') return p;
  const s = String(p ?? '1').trim().toUpperCase();
  if (s === 'OT') return 4;
  if (s === 'SO') return 5;
  const n = Number.parseInt(s, 10);
  return Number.isNaN(n) ? 1 : n;
}

function parseDurationMinutes(duration?: string, length?: string): number {
  if (duration && /^\d{2}:\d{2}:\d{2}$/.test(duration)) {
    const [hh, mm, ss] = duration.split(':').map(Number);
    return Number((hh * 60 + mm + ss / 60).toFixed(2));
  }
  const parsed = Number.parseFloat(length ?? '');
  return Number.isNaN(parsed) ? 2 : parsed;
}

function parsePenaltyClass(
  raw: string | undefined,
  minutes: number
): 'MINOR' | 'MAJOR' | 'MISCONDUCT' | 'GAME_MISCONDUCT' | 'MATCH' | 'PENALTY_SHOT' {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('game') && s.includes('misconduct')) return 'GAME_MISCONDUCT';
  if (s.includes('misconduct')) return 'MISCONDUCT';
  if (s.includes('match')) return 'MATCH';
  if (s.includes('penalty') && s.includes('shot')) return 'PENALTY_SHOT';
  if (s.includes('major') || minutes === 5) return 'MAJOR';
  return 'MINOR';
}

function parseGoalieDecision(
  g: GsGoalie,
  hasOvertime: boolean,
  hasShootout: boolean,
  homeScore: number,
  awayScore: number
): 'WIN' | 'LOSS' | 'TIE' | 'OTL' | 'SOL' | null {
  if (g.stats.win === 1) return 'WIN';
  if (g.stats.loss === 1) {
    if (hasShootout) return 'SOL';
    if (hasOvertime) return 'OTL';
    return 'LOSS';
  }
  if (homeScore === awayScore && g.stats.toi > 0) return 'TIE';
  return null;
}

async function fetchGameDetail(
  page: Page,
  externalGameId: string
): Promise<GsGameDetailResponse> {
  // Load gamesheetstats.com once so Chrome is on the right origin with Cloudflare cookies
  if (!page.url().startsWith('https://gamesheetstats.com')) {
    const gameUrl = `https://gamesheetstats.com/seasons/${SEASON_EXTERNAL_ID}/games/${externalGameId}?tab=box-score`;
    console.log(`Opening origin: ${gameUrl}`);
    await page.goto(gameUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForTimeout(2000);
  }

  console.log(`Fetching API for game ${externalGameId}...`);

  // Poll up to 20 times (60s) if Cloudflare returns 403 so you have time to click the checkbox
  for (let attempt = 1; attempt <= 20; attempt++) {
    const result = await page.evaluate(async (id) => {
      const res = await fetch(`/api/games/game/${id}/detail`);
      const text = await res.text();
      return { status: res.status, text };
    }, externalGameId);

    if (result.status === 200) {
      return JSON.parse(result.text) as GsGameDetailResponse;
    }

    if (result.status === 403) {
      if (attempt === 1) {
        console.log(
          '  >>> Cloudflare returned 403 — click the checkbox in Chrome (or refresh the page) to continue...'
        );
      }
      await page.waitForTimeout(3000);
      continue;
    }

    throw new Error(`HTTP ${result.status}: ${result.text.slice(0, 200)}`);
  }

  throw new Error(`Timed out waiting for Cloudflare clearance on game ${externalGameId}`);
}

async function syncBoxScoreToNeon(
  dbGameId: number,
  seasonId: number,
  homeTeamId: number,
  awayTeamId: number,
  detail: GsGameDetailResponse['data']
) {
  // 1. Backfill Team.externalGameSheetId only if changed
  const homeTeam = await db.orm.public.Team.where({ id: homeTeamId }).first();
  if (homeTeam && homeTeam.externalGameSheetId !== String(detail.teams.home.id)) {
    await db.orm.public.Team.where({ id: homeTeamId }).update({
      externalGameSheetId: String(detail.teams.home.id),
    });
  }
  const awayTeam = await db.orm.public.Team.where({ id: awayTeamId }).first();
  if (awayTeam && awayTeam.externalGameSheetId !== String(detail.teams.visitor.id)) {
    await db.orm.public.Team.where({ id: awayTeamId }).update({
      externalGameSheetId: String(detail.teams.visitor.id),
    });
  }

  // 2. Update Game scores/startTime/location only if changed
  const existingGame = await db.orm.public.Game.where({ id: dbGameId }).first();
  const parsedStart = new Date(`${detail.game.scheduledStartTime} CST`);
  const validStart = !Number.isNaN(parsedStart.getTime()) ? parsedStart : null;

  if (existingGame) {
    const gameUpdates: Record<string, unknown> = {};
    if (existingGame.homeScore !== detail.score.home.final) {
      gameUpdates.homeScore = detail.score.home.final;
    }
    if (existingGame.awayScore !== detail.score.visitor.final) {
      gameUpdates.awayScore = detail.score.visitor.final;
    }
    if (
      validStart &&
      (!existingGame.scheduledAt ||
        new Date(existingGame.scheduledAt).getTime() !== validStart.getTime())
    ) {
      gameUpdates.scheduledAt = validStart;
    }
    if (detail.game.location && existingGame.location !== detail.game.location) {
      gameUpdates.location = detail.game.location;
    }
    if (Object.keys(gameUpdates).length > 0) {
      await db.orm.public.Game.where({ id: dbGameId }).update(gameUpdates);
    }
  }

  // Helper: find or create Person by externalGameSheetId (update name only if changed)
  const personIdByExternalId = new Map<string, number>();

  async function getOrCreatePerson(
    externalId: number | string,
    firstName: string,
    lastName: string
  ): Promise<number> {
    const extKey = String(externalId);
    const cached = personIdByExternalId.get(extKey);
    if (cached) return cached;

    const cleanFirst = toTitleCase(firstName);
    const cleanLast = toTitleCase(lastName);

    let person = await db.orm.public.Person.where({
      externalGameSheetId: extKey,
    }).first();

    if (!person) {
      person = await db.orm.public.Person.create({
        firstName: cleanFirst,
        lastName: cleanLast,
        externalGameSheetId: extKey,
      });
    } else if (person.firstName !== cleanFirst || person.lastName !== cleanLast) {
      await db.orm.public.Person.where({ id: person.id }).update({
        firstName: cleanFirst,
        lastName: cleanLast,
      });
    }

    personIdByExternalId.set(extKey, person.id);
    return person.id;
  }

  // Helper: ensure RosterEntry exists and update jerseyNumber only if changed
  async function ensureRosterEntry(
    teamId: number,
    personId: number,
    role: 'SKATER' | 'GOALIE',
    jerseyNumber: string | null
  ) {
    const cleanJersey = jerseyNumber || null;
    const existing = await db.orm.public.RosterEntry.where({
      seasonId,
      teamId,
      personId,
    }).first();

    if (!existing) {
      await db.orm.public.RosterEntry.create({
        seasonId,
        teamId,
        personId,
        role,
        status: 'ACTIVE',
        jerseyNumber: cleanJersey,
      });
    } else if (cleanJersey && existing.jerseyNumber !== cleanJersey) {
      await db.orm.public.RosterEntry.where({ id: existing.id }).update({
        jerseyNumber: cleanJersey,
      });
    }
  }

  // 3. Build desired datasets for both sides
  const sides: Array<{ side: 'home' | 'visitor'; teamId: number }> = [
    { side: 'home', teamId: homeTeamId },
    { side: 'visitor', teamId: awayTeamId },
  ];

  const desiredSkaters = new Map<
    string,
    {
      gameId: number;
      teamId: number;
      personId: number;
      jerseyNumber: string | null;
      goals: number;
      assists: number;
      points: number;
      pim: number;
      ppGoals: number;
      shGoals: number;
      gwg: number;
      shots: number | null;
    }
  >();

  const desiredGoalies = new Map<
    string,
    {
      gameId: number;
      teamId: number;
      personId: number;
      isSub: boolean;
      shotsAgainst: number | null;
      saves: number | null;
      goalsAgainst: number;
      minutesPlayed: number | null;
      decision: 'WIN' | 'LOSS' | 'TIE' | 'OTL' | 'SOL' | null;
    }
  >();

  const desiredGoals: Array<{
    gameId: number;
    teamId: number;
    period: number;
    timeInPeriod: string;
    scorerId: number | null;
    assist1Id: number | null;
    assist2Id: number | null;
    isPowerPlay: boolean;
    isShortHanded: boolean;
    isEmptyNet: boolean;
    isGameWinner: boolean;
    isPenaltyShot: boolean;
    isShootout: boolean;
  }> = [];

  const desiredPenalties: Array<{
    gameId: number;
    teamId: number;
    period: number;
    timeInPeriod: string;
    playerId: number | null;
    servedById: number | null;
    infraction: string;
    penaltyClass: 'MINOR' | 'MAJOR' | 'MISCONDUCT' | 'GAME_MISCONDUCT' | 'MATCH' | 'PENALTY_SHOT';
    durationMinutes: number;
  }> = [];

  for (const { side, teamId } of sides) {
    const lineup = detail.lineups[side];

    for (const p of lineup.players) {
      const personId = await getOrCreatePerson(p.id, p.firstName, p.lastName);
      await ensureRosterEntry(teamId, personId, 'SKATER', p.number);

      if (p.status === 'playing') {
        const key = `${teamId}-${personId}`;
        if (!desiredSkaters.has(key)) {
          desiredSkaters.set(key, {
            gameId: dbGameId,
            teamId,
            personId,
            jerseyNumber: p.number || null,
            goals: p.stats.g ?? 0,
            assists: p.stats.a ?? 0,
            points: p.stats.pts ?? 0,
            pim: p.stats.pim ?? 0,
            ppGoals: p.stats.ppg ?? 0,
            shGoals: p.stats.shg ?? 0,
            gwg: p.stats.gwg ?? 0,
            shots: p.stats.shots ?? null,
          });
        }
      }
    }

    for (const g of lineup.goalies) {
      const personId = await getOrCreatePerson(g.id, g.firstName, g.lastName);
      await ensureRosterEntry(teamId, personId, 'GOALIE', g.number);

      if (g.status === 'playing') {
        const key = `${teamId}-${personId}`;
        if (!desiredGoalies.has(key)) {
          const shotsAgainst = g.stats.sa ?? null;
          const goalsAgainst = g.stats.ga ?? 0;
          const saves = shotsAgainst !== null ? Math.max(0, shotsAgainst - goalsAgainst) : null;
          const minutesPlayed =
            typeof g.stats.toi === 'number' ? Number((g.stats.toi / 60).toFixed(2)) : null;

          desiredGoalies.set(key, {
            gameId: dbGameId,
            teamId,
            personId,
            isSub: Boolean(g.affiliated),
            shotsAgainst,
            saves,
            goalsAgainst,
            minutesPlayed,
            decision: parseGoalieDecision(
              g,
              detail.game.hasOvertime,
              detail.game.hasShootout,
              detail.score.home.final,
              detail.score.visitor.final
            ),
          });
        }
      }
    }

    for (const goal of detail.boxScore.goals[side]) {
      desiredGoals.push({
        gameId: dbGameId,
        teamId,
        period: parsePeriod(goal.period),
        timeInPeriod: goal.clockTime ?? '00:00',
        scorerId: goal.scorer ? personIdByExternalId.get(String(goal.scorer)) ?? null : null,
        assist1Id: goal.assist1 ? personIdByExternalId.get(String(goal.assist1)) ?? null : null,
        assist2Id: goal.assist2 ? personIdByExternalId.get(String(goal.assist2)) ?? null : null,
        isPowerPlay: Boolean(goal.ppg),
        isShortHanded: Boolean(goal.shg),
        isEmptyNet: Boolean(goal.en),
        isGameWinner: Boolean(goal.gwg),
        isPenaltyShot: Boolean(goal.ps),
        isShootout: Boolean(goal.so),
      });
    }

    for (const pen of detail.boxScore.penalties[side]) {
      const pInfo = pen.penalty;
      const rawPlayerId = pen.penalized?.id ?? null;
      const rawServedById = pen.served_by ?? null;
      const durationMinutes = parseDurationMinutes(pInfo?.duration, pInfo?.length);

      desiredPenalties.push({
        gameId: dbGameId,
        teamId,
        period: parsePeriod(pInfo?.period),
        timeInPeriod: pInfo?.clockTime ?? '00:00',
        playerId: rawPlayerId ? personIdByExternalId.get(String(rawPlayerId)) ?? null : null,
        servedById: rawServedById ? personIdByExternalId.get(String(rawServedById)) ?? null : null,
        infraction: (pInfo?.label ?? pInfo?.code ?? 'Unknown').trim(),
        penaltyClass: parsePenaltyClass(
          pInfo?.penalty_class ?? (pInfo?.major ? 'major' : undefined),
          durationMinutes
        ),
        durationMinutes,
      });
    }
  }

  // 4. Diff & Sync GameSkaterStat
  const skaterCounts = emptyCounts();
  const existingSkaters = await db.orm.public.GameSkaterStat.where({ gameId: dbGameId }).all();
  const existingSkaterMap = new Map(existingSkaters.map((r) => [`${r.teamId}-${r.personId}`, r]));

  for (const [key, desired] of desiredSkaters) {
    const existing = existingSkaterMap.get(key);
    if (!existing) {
      await db.orm.public.GameSkaterStat.create(desired);
      skaterCounts.created++;
    } else {
      existingSkaterMap.delete(key);
      const changed =
        (existing.jerseyNumber ?? null) !== desired.jerseyNumber ||
        existing.goals !== desired.goals ||
        existing.assists !== desired.assists ||
        existing.points !== desired.points ||
        existing.pim !== desired.pim ||
        existing.ppGoals !== desired.ppGoals ||
        existing.shGoals !== desired.shGoals ||
        existing.gwg !== desired.gwg ||
        (existing.shots ?? null) !== desired.shots;

      if (changed) {
        await db.orm.public.GameSkaterStat.where({ id: existing.id }).update(desired);
        skaterCounts.updated++;
      } else {
        skaterCounts.unchanged++;
      }
    }
  }
  for (const stale of existingSkaterMap.values()) {
    await db.orm.public.GameSkaterStat.where({ id: stale.id }).delete();
    skaterCounts.deleted++;
  }

  // 5. Diff & Sync GameGoalieStat
  const goalieCounts = emptyCounts();
  const existingGoalies = await db.orm.public.GameGoalieStat.where({ gameId: dbGameId }).all();
  const existingGoalieMap = new Map(existingGoalies.map((r) => [`${r.teamId}-${r.personId}`, r]));

  for (const [key, desired] of desiredGoalies) {
    const existing = existingGoalieMap.get(key);
    if (!existing) {
      await db.orm.public.GameGoalieStat.create(desired);
      goalieCounts.created++;
    } else {
      existingGoalieMap.delete(key);
      const changed =
        Boolean(existing.isSub) !== desired.isSub ||
        (existing.shotsAgainst ?? null) !== desired.shotsAgainst ||
        (existing.saves ?? null) !== desired.saves ||
        existing.goalsAgainst !== desired.goalsAgainst ||
        (existing.minutesPlayed ?? null) !== desired.minutesPlayed ||
        (existing.decision ?? null) !== desired.decision;

      if (changed) {
        await db.orm.public.GameGoalieStat.where({ id: existing.id }).update(desired);
        goalieCounts.updated++;
      } else {
        goalieCounts.unchanged++;
      }
    }
  }
  for (const stale of existingGoalieMap.values()) {
    await db.orm.public.GameGoalieStat.where({ id: stale.id }).delete();
    goalieCounts.deleted++;
  }

  // 6. Diff & Sync GoalEvent (3-pass: exact -> same time/team -> create/delete)
  const goalCounts = emptyCounts();
  const goalFingerprint = (g: (typeof desiredGoals)[number]) =>
    [
      g.teamId,
      g.period,
      g.timeInPeriod,
      g.scorerId ?? '',
      g.assist1Id ?? '',
      g.assist2Id ?? '',
      g.isPowerPlay,
      g.isShortHanded,
      g.isEmptyNet,
      g.isGameWinner,
      g.isPenaltyShot,
      g.isShootout,
    ].join('|');

  const remExistingGoals = await db.orm.public.GoalEvent.where({ gameId: dbGameId }).all();
  const remDesiredGoals: typeof desiredGoals = [];

  for (const desired of desiredGoals) {
    const fp = goalFingerprint(desired);
    const exactIdx = remExistingGoals.findIndex(
      (e) =>
        goalFingerprint({
          gameId: e.gameId,
          teamId: e.teamId,
          period: e.period,
          timeInPeriod: e.timeInPeriod,
          scorerId: e.scorerId ?? null,
          assist1Id: e.assist1Id ?? null,
          assist2Id: e.assist2Id ?? null,
          isPowerPlay: Boolean(e.isPowerPlay),
          isShortHanded: Boolean(e.isShortHanded),
          isEmptyNet: Boolean(e.isEmptyNet),
          isGameWinner: Boolean(e.isGameWinner),
          isPenaltyShot: Boolean(e.isPenaltyShot),
          isShootout: Boolean(e.isShootout),
        }) === fp
    );

    if (exactIdx !== -1) {
      remExistingGoals.splice(exactIdx, 1);
      goalCounts.unchanged++;
    } else {
      remDesiredGoals.push(desired);
    }
  }

  for (const desired of remDesiredGoals) {
    const slotIdx = remExistingGoals.findIndex(
      (e) =>
        e.teamId === desired.teamId &&
        e.period === desired.period &&
        e.timeInPeriod === desired.timeInPeriod
    );
    if (slotIdx !== -1) {
      const target = remExistingGoals.splice(slotIdx, 1)[0];
      await db.orm.public.GoalEvent.where({ id: target.id }).update(desired);
      goalCounts.updated++;
    } else {
      await db.orm.public.GoalEvent.create(desired);
      goalCounts.created++;
    }
  }
  for (const stale of remExistingGoals) {
    await db.orm.public.GoalEvent.where({ id: stale.id }).delete();
    goalCounts.deleted++;
  }

  // 7. Diff & Sync PenaltyEvent (3-pass: exact -> same time/team -> create/delete)
  const penCounts = emptyCounts();
  const penFingerprint = (p: (typeof desiredPenalties)[number]) =>
    [
      p.teamId,
      p.period,
      p.timeInPeriod,
      p.playerId ?? '',
      p.servedById ?? '',
      p.infraction,
      p.penaltyClass,
      p.durationMinutes,
    ].join('|');

  const remExistingPens = await db.orm.public.PenaltyEvent.where({ gameId: dbGameId }).all();
  const remDesiredPens: typeof desiredPenalties = [];

  for (const desired of desiredPenalties) {
    const fp = penFingerprint(desired);
    const exactIdx = remExistingPens.findIndex(
      (e) =>
        penFingerprint({
          gameId: e.gameId,
          teamId: e.teamId,
          period: e.period,
          timeInPeriod: e.timeInPeriod,
          playerId: e.playerId ?? null,
          servedById: e.servedById ?? null,
          infraction: e.infraction,
          penaltyClass: e.penaltyClass as (typeof desiredPenalties)[number]['penaltyClass'],
          durationMinutes: Number(e.durationMinutes),
        }) === fp
    );

    if (exactIdx !== -1) {
      remExistingPens.splice(exactIdx, 1);
      penCounts.unchanged++;
    } else {
      remDesiredPens.push(desired);
    }
  }

  for (const desired of remDesiredPens) {
    const slotIdx = remExistingPens.findIndex(
      (e) =>
        e.teamId === desired.teamId &&
        e.period === desired.period &&
        e.timeInPeriod === desired.timeInPeriod
    );
    if (slotIdx !== -1) {
      const target = remExistingPens.splice(slotIdx, 1)[0];
      await db.orm.public.PenaltyEvent.where({ id: target.id }).update(desired);
      penCounts.updated++;
    } else {
      await db.orm.public.PenaltyEvent.create(desired);
      penCounts.created++;
    }
  }
  for (const stale of remExistingPens) {
    await db.orm.public.PenaltyEvent.where({ id: stale.id }).delete();
    penCounts.deleted++;
  }

  // 8. Diff & Sync GameOfficial
  const refCounts = emptyCounts();
  const desiredRefs = new Map<string, { gameId: number; personId: number; role: 'REFEREE' | 'SCOREKEEPER' }>();
  for (const ref of detail.boxScore.referees ?? []) {
    const personId = await getOrCreatePerson(`official-${ref.id}`, ref.firstName, ref.lastName);
    const role: 'REFEREE' | 'SCOREKEEPER' = ref.position?.toLowerCase().includes('score')
      ? 'SCOREKEEPER'
      : 'REFEREE';
    desiredRefs.set(`${personId}-${role}`, { gameId: dbGameId, personId, role });
  }

  const existingRefs = await db.orm.public.GameOfficial.where({ gameId: dbGameId }).all();
  const existingRefMap = new Map(existingRefs.map((r) => [`${r.personId}-${r.role}`, r]));

  for (const [key, desired] of desiredRefs) {
    if (existingRefMap.has(key)) {
      existingRefMap.delete(key);
      refCounts.unchanged++;
    } else {
      await db.orm.public.GameOfficial.create(desired);
      refCounts.created++;
    }
  }
  for (const stale of existingRefMap.values()) {
    await db.orm.public.GameOfficial.where({ id: stale.id }).delete();
    refCounts.deleted++;
  }

  console.log(
    `  Diff summary -> ${fmtCounts('Skaters', skaterCounts)} | ${fmtCounts('Goalies', goalieCounts)} | ` +
      `${fmtCounts('Goals', goalCounts)} | ${fmtCounts('Penalties', penCounts)} | ${fmtCounts('Refs', refCounts)}`
  );
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');
  const isForce = args.includes('--force');
  const gameIdFlagIdx = args.indexOf('--game-id');
  const singleGameId = gameIdFlagIdx !== -1 ? args[gameIdFlagIdx + 1] : null;

  const allFinalGames = singleGameId
    ? await db.orm.public.Game.where({ externalGameSheetId: singleGameId }).all()
    : await db.orm.public.Game.where({ status: 'FINAL' }).all();

  allFinalGames.sort(
    (a, b) =>
      (a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0) -
      (b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0)
  );

  const gamesToScrape = [];
  for (const g of allFinalGames) {
    if (!g.externalGameSheetId || !g.homeTeamId || !g.awayTeamId) continue;
    if (!isForce && !singleGameId) {
      const existingStat = await db.orm.public.GameSkaterStat.where({ gameId: g.id }).first();
      if (existingStat) continue;
    }
    gamesToScrape.push(g);
  }

  if (gamesToScrape.length === 0) {
    console.log('No unscraped FINAL games found. Use --force or --game-id <id> to re-scrape.');
    return;
  }

  console.log(`Found ${gamesToScrape.length} game(s) to scrape.`);

  const userDataDir = path.join(process.cwd(), '.playwright-profile');
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--disable-blink-features=AutomationControlled'],
  });

  const page = context.pages()[0] ?? (await context.newPage());
  const dryRunResults: unknown[] = [];
  const failedGameIds: string[] = [];

  try {
    for (const g of gamesToScrape) {
      try {
        const res = await fetchGameDetail(page, g.externalGameSheetId!);
        const d = res.data;

        console.log(
          `  Captured #${g.externalGameSheetId}: ${d.teams.visitor.title} ${d.score.visitor.final} - ${d.score.home.final} ${d.teams.home.title} ` +
            `(Goals: ${d.boxScore.goals.home.length + d.boxScore.goals.visitor.length}, ` +
            `Penalties: ${d.boxScore.penalties.home.length + d.boxScore.penalties.visitor.length}, ` +
            `Refs: ${d.boxScore.referees.length})`
        );

        if (isDryRun) {
          dryRunResults.push({
            dbGameId: g.id,
            externalGameSheetId: g.externalGameSheetId,
            detail: d,
          });
        } else {
          await syncBoxScoreToNeon(g.id, g.seasonId, g.homeTeamId!, g.awayTeamId!, d);
        }
      } catch (err) {
        console.error(`  [FAILED] Game ${g.externalGameSheetId}:`, (err as Error).message);
        failedGameIds.push(g.externalGameSheetId!);
      }

      if (gamesToScrape.length > 1) {
        await page.waitForTimeout(1500);
      }
    }
  } finally {
    if (isDryRun && dryRunResults.length > 0) {
      const outPath = path.join(process.cwd(), 'scripts', 'scraper', 'boxscore-dry-run.json');
      await fs.writeFile(outPath, JSON.stringify(dryRunResults, null, 2), 'utf-8');
      console.log(`\nDry run saved ${dryRunResults.length} game(s) to:\n  ${outPath}`);
    }
    if (failedGameIds.length > 0) {
      console.warn(`\nFailed games (${failedGameIds.length}): ${failedGameIds.join(', ')}`);
    }
    await context.close();
  }
}

main()
  .catch((err) => {
    console.error('Box score scraper failed:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    process.exit();
  });
````

## File: scripts/scraper/scrape-schedule.ts
````typescript
// scripts/scraper/scrape-schedule.ts
import { chromium } from 'playwright';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { db } from '../../src/prisma/db';

const SEASON_EXTERNAL_ID = '15916';
const SEASON_NAME = '2026-27 CIDL Winter';
const TARGET_URL =
  'https://gamesheetstats.com/seasons/15916/games?filter[division]=86326,90705,90706';

// Flip to false if the left team column on GameSheet is the Home team
const LEFT_IS_AWAY = true;

// Map the division label shown in the UI to your DB Division name & GameSheet ID
const DIVISION_MAP: Record<string, { name: string; externalGameSheetId: string }> = {
  'CIDL - D1': { name: 'D1', externalGameSheetId: '86326' },
  'CIDL - D2': { name: 'D2', externalGameSheetId: '90705' },
  'CIDL - D3': { name: 'D3', externalGameSheetId: '90706' },
};

type GameTypeEnum = 'PRESEASON' | 'REGULAR_SEASON' | 'PLAYOFFS' | 'PRACTICE';
type GameStatusEnum =
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'FINAL'
  | 'FORFEIT'
  | 'ENDED_EARLY'
  | 'CANCELLED';

interface ScrapedGame {
  externalGameSheetId: string;
  gameNumber: string | null;
  dateText: string;
  centerText: string;
  scheduledAt: string | null; // ISO string
  divisionLabel: string;
  divisionName: string;
  divisionExternalId: string | null;
  homeTeamName: string;
  homeTeamLogoUrl: string | null;
  awayTeamName: string;
  awayTeamLogoUrl: string | null;
  homeScore: number | null;
  awayScore: number | null;
  location: string | null;
  gameType: GameTypeEnum;
  status: GameStatusEnum;
  statusNotes: string | null;
}

function parseGameType(raw: string): GameTypeEnum {
  const normalized = raw.trim().toLowerCase();
  if (normalized.includes('playoff')) return 'PLAYOFFS';
  if (normalized.includes('preseason') || normalized.includes('pre-season')) return 'PRESEASON';
  if (normalized.includes('practice')) return 'PRACTICE';
  return 'REGULAR_SEASON';
}

function parseCenterCell(
  centerText: string,
  dateText: string
): {
  status: GameStatusEnum;
  statusNotes: string | null;
  leftScore: number | null;
  rightScore: number | null;
  scheduledAt: string | null;
} {
  const text = centerText.trim();

  // Case 1: Score format like "4-0", "4 - 3 OT", "2-1 SO"
  const scoreMatch = text.match(/^(\d+)\s*-\s*(\d+)(?:\s+(.*))?$/);
  if (scoreMatch) {
    const leftScore = Number(scoreMatch[1]);
    const rightScore = Number(scoreMatch[2]);
    const extra = scoreMatch[3]?.trim() || null;
    const parsedDate = new Date(`${dateText} 12:00:00 CST`);

    return {
      status: 'FINAL',
      statusNotes: extra,
      leftScore,
      rightScore,
      scheduledAt: Number.isNaN(parsedDate.getTime()) ? null : parsedDate.toISOString(),
    };
  }

  // Case 2: Special statuses
  const lower = text.toLowerCase();
  if (lower.includes('forfeit')) {
    return { status: 'FORFEIT', statusNotes: text, leftScore: null, rightScore: null, scheduledAt: null };
  }
  if (lower.includes('cancel')) {
    return { status: 'CANCELLED', statusNotes: text, leftScore: null, rightScore: null, scheduledAt: null };
  }

  // Case 3: Scheduled time like "6:15 PM"
  // Combine dateText ("Dec 5, 2026") + time ("6:15 PM") in Central Time
  const combined = new Date(`${dateText} ${text} CST`);
  return {
    status: 'SCHEDULED',
    statusNotes: null,
    leftScore: null,
    rightScore: null,
    scheduledAt: Number.isNaN(combined.getTime()) ? null : combined.toISOString(),
  };
}

async function scrapeSchedule(): Promise<ScrapedGame[]> {
  console.log(`Launching Chrome for: ${TARGET_URL}`);

  // Persistent profile + stripped automation flags clears Cloudflare's JS challenge
  const userDataDir = path.join(process.cwd(), '.playwright-profile');
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--disable-blink-features=AutomationControlled'],
  });

  const page = context.pages()[0] ?? (await context.newPage());
  const gamesMap = new Map<string, ScrapedGame>();

  // Watch the pagination endpoint so we can see 200 vs 403 immediately
  page.on('response', (res) => {
    if (res.url().includes('/api/unified-games/')) {
      console.log(`  [PAGINATION ${res.status()}] ${res.url()}`);
    }
  });

  try {
    await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.locator('[role="row"][data-slot="virtual-table-row"]').first().waitFor({
      timeout: 30_000,
    });

    await page.waitForTimeout(1500);

    // GameSheet auto-scrolls to today's date on load—jump back to the very top first
    await page.evaluate(() => {
      const firstRow = document.querySelector('[role="row"][data-slot="virtual-table-row"]');
      let el: HTMLElement | null = firstRow?.parentElement ?? null;
      while (el && el !== document.body) {
        const style = window.getComputedStyle(el);
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight
        ) {
          el.scrollTop = 0;
          return;
        }
        el = el.parentElement;
      }
      window.scrollTo(0, 0);
    });

    // Give the virtual table a moment to mount the top rows (games 1–10)
    await page.waitForTimeout(800);

    let stagnantPasses = 0;
    const MAX_STAGNANT_PASSES = 10; // Extra buffer while waiting for offset=25/50/etc.

    while (stagnantPasses < MAX_STAGNANT_PASSES) {
      const beforeCount = gamesMap.size;

      const visibleRows = await page.evaluate(() => {
        const rows = Array.from(
          document.querySelectorAll('[role="row"][data-slot="virtual-table-row"]')
        );

        return rows.map((row) => {
          const cells = Array.from(
            row.querySelectorAll('[role="cell"][data-slot="virtual-table-cell"]')
          );

          const link = cells[0]?.querySelector('a');
          const href = link?.getAttribute('href') ?? '';
          const gameIdMatch = href.match(/\/games\/(\d+)/);
          const externalGameSheetId = gameIdMatch?.[1] ?? '';
          const dateText = link?.textContent?.trim() ?? '';

          const leftSpans = cells[1]?.querySelectorAll('span') ?? [];
          const leftTeamName = leftSpans[0]?.textContent?.trim() ?? '';
          const leftDivision = leftSpans[1]?.textContent?.trim() ?? '';
          const leftLogo = cells[1]?.querySelector('img')?.getAttribute('src') ?? null;

          const centerText = cells[2]?.textContent?.trim() ?? '';

          const rightSpans = cells[3]?.querySelectorAll('span') ?? [];
          const rightTeamName = rightSpans[0]?.textContent?.trim() ?? '';
          const rightDivision = rightSpans[1]?.textContent?.trim() ?? '';
          const rightLogo = cells[3]?.querySelector('img')?.getAttribute('src') ?? null;

          const location = cells[4]?.textContent?.trim() || null;
          const gameNumber = cells[5]?.textContent?.trim() || null;
          const gameTypeText = cells[6]?.textContent?.trim() ?? 'Regular Season';

          return {
            externalGameSheetId,
            dateText,
            leftTeamName,
            leftDivision,
            leftLogo,
            centerText,
            rightTeamName,
            rightDivision,
            rightLogo,
            location,
            gameNumber,
            gameTypeText,
          };
        });
      });

      for (const r of visibleRows) {
        if (!r.externalGameSheetId) continue;

        const divisionLabel = r.leftDivision || r.rightDivision;
        const mappedDiv = DIVISION_MAP[divisionLabel];
        const parsedCenter = parseCenterCell(r.centerText, r.dateText);

        const homeTeamName = LEFT_IS_AWAY ? r.rightTeamName : r.leftTeamName;
        const homeTeamLogoUrl = LEFT_IS_AWAY ? r.rightLogo : r.leftLogo;
        const awayTeamName = LEFT_IS_AWAY ? r.leftTeamName : r.rightTeamName;
        const awayTeamLogoUrl = LEFT_IS_AWAY ? r.leftLogo : r.rightLogo;

        const homeScore = LEFT_IS_AWAY ? parsedCenter.rightScore : parsedCenter.leftScore;
        const awayScore = LEFT_IS_AWAY ? parsedCenter.leftScore : parsedCenter.rightScore;

        gamesMap.set(r.externalGameSheetId, {
          externalGameSheetId: r.externalGameSheetId,
          gameNumber: r.gameNumber,
          dateText: r.dateText,
          centerText: r.centerText,
          scheduledAt: parsedCenter.scheduledAt,
          divisionLabel,
          divisionName: mappedDiv?.name ?? divisionLabel,
          divisionExternalId: mappedDiv?.externalGameSheetId ?? null,
          homeTeamName,
          homeTeamLogoUrl,
          awayTeamName,
          awayTeamLogoUrl,
          homeScore,
          awayScore,
          location: r.location,
          gameType: parseGameType(r.gameTypeText),
          status: parsedCenter.status,
          statusNotes: parsedCenter.statusNotes,
        });
      }

      if (gamesMap.size === beforeCount) {
        stagnantPasses++;
      } else {
        stagnantPasses = 0;
        console.log(`Collected ${gamesMap.size} unique games so far...`);
      }

      // Scroll the virtual table container (or window) down
      await page.evaluate(() => {
        const firstRow = document.querySelector('[role="row"][data-slot="virtual-table-row"]');
        let el: HTMLElement | null = firstRow?.parentElement ?? null;
        while (el && el !== document.body) {
          const style = window.getComputedStyle(el);
          if (
            (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
            el.scrollHeight > el.clientHeight
          ) {
            el.scrollTop += 600;
            return;
          }
          el = el.parentElement;
        }
        window.scrollBy(0, 600);
      });

      await page.waitForTimeout(700);
    }
  } finally {
    await context.close();
  }

  return Array.from(gamesMap.values());
}

async function syncToNeon(games: ScrapedGame[]) {
  console.log(`\nSyncing ${games.length} games to Neon...`);

  // 1. Ensure Season exists
  let season = await db.orm.public.Season.where({
    externalGameSheetId: SEASON_EXTERNAL_ID,
  }).first();

  if (!season) {
    season = await db.orm.public.Season.where({ name: SEASON_NAME }).first();
  }

  if (!season) {
    season = await db.orm.public.Season.create({
      name: SEASON_NAME,
      externalGameSheetId: SEASON_EXTERNAL_ID,
    });
    console.log(`Created Season: ${season.name} (id=${season.id})`);
  }

  // 2. Ensure Divisions exist
  const divisionIdByName = new Map<string, number>();
  for (const divConfig of Object.values(DIVISION_MAP)) {
    let division = await db.orm.public.Division.where({
      seasonId: season.id,
      name: divConfig.name,
    }).first();

    if (!division) {
      division = await db.orm.public.Division.create({
        seasonId: season.id,
        name: divConfig.name,
        externalGameSheetId: divConfig.externalGameSheetId,
      });
      console.log(`Created Division: ${division.name} (id=${division.id})`);
    }
    divisionIdByName.set(division.name, division.id);
  }

  // 3. Helper to find or create a Team within the season
  const teamIdByName = new Map<string, number>();
  async function getOrCreateTeam(
    teamName: string,
    divisionId: number | null,
    logoUrl: string | null
  ): Promise<number> {
    const cached = teamIdByName.get(teamName);
    if (cached) return cached;

    let team = await db.orm.public.Team.where({
      seasonId: season!.id,
      name: teamName,
    }).first();

    if (!team) {
      team = await db.orm.public.Team.create({
        seasonId: season!.id,
        divisionId,
        name: teamName,
        logoUrl,
      });
      console.log(`Created Team: ${team.name} (id=${team.id})`);
    } else if (logoUrl && !team.logoUrl) {
      await db.orm.public.Team.where({ id: team.id }).update({ logoUrl });
    }

    teamIdByName.set(teamName, team.id);
    return team.id;
  }

  // 4. Upsert Games
  let created = 0;
  let updated = 0;

  for (const g of games) {
    const divisionId = divisionIdByName.get(g.divisionName) ?? null;
    const homeTeamId = g.homeTeamName
      ? await getOrCreateTeam(g.homeTeamName, divisionId, g.homeTeamLogoUrl)
      : null;
    const awayTeamId = g.awayTeamName
      ? await getOrCreateTeam(g.awayTeamName, divisionId, g.awayTeamLogoUrl)
      : null;

    const existing = await db.orm.public.Game.where({
      externalGameSheetId: g.externalGameSheetId,
    }).first();

    const payload = {
      seasonId: season.id,
      divisionId,
      homeTeamId,
      awayTeamId,
      gameType: g.gameType,
      status: g.status,
      statusNotes: g.statusNotes,
      scheduledAt: g.scheduledAt ? new Date(g.scheduledAt) : null,
      location: g.location,
      homeScore: g.homeScore,
      awayScore: g.awayScore,
    };

    if (!existing) {
      await db.orm.public.Game.create({
        ...payload,
        externalGameSheetId: g.externalGameSheetId,
      });
      created++;
    } else {
      await db.orm.public.Game.where({ id: existing.id }).update(payload);
      updated++;
    }
  }

  console.log(`Neon sync complete: ${created} created, ${updated} updated.`);
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  const games = await scrapeSchedule();

  console.log(`\nTotal unique games scraped: ${games.length}`);
  const finalCount = games.filter((g) => g.status === 'FINAL').length;
  const scheduledCount = games.filter((g) => g.status === 'SCHEDULED').length;
  console.log(`  FINAL: ${finalCount} | SCHEDULED: ${scheduledCount}`);

  if (isDryRun) {
    const outPath = path.join(process.cwd(), 'scripts', 'scraper', 'schedule-dry-run.json');
    await fs.writeFile(outPath, JSON.stringify(games, null, 2), 'utf-8');
    console.log(`\nDry run complete. Saved preview to:\n  ${outPath}`);
    return;
  }

  await syncToNeon(games);
}

main()
  .catch((err) => {
    console.error('Schedule scraper failed:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    // Ensure Neon connection pool doesn't keep Node open
    process.exit();
  });
````

## File: src/app/players/[id]/page.tsx
````typescript
// src/app/players/[id]/page.tsx
import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getPlayerProfile } from '@/lib/profiles';

export default function PlayerProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading player profile...</div>
        </main>
      }
    >
      <PlayerProfileContent params={params} />
    </Suspense>
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return 'TBD';
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
  });
}

async function PlayerProfileContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const personId = Number.parseInt(id, 10);
  if (Number.isNaN(personId)) notFound();

  const player = await getPlayerProfile(personId);
  if (!player) notFound();

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Header */}
        <header className="space-y-4 border-b border-slate-800 pb-6">
          <Link
            href="/"
            className="text-xs font-semibold uppercase tracking-widest text-sky-400 hover:text-sky-300"
          >
            ← Back to Standings &amp; Leaders
          </Link>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-white">
                {player.name}
              </h1>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {player.rosters.map((r, idx) => (
                  <Link
                    key={`${r.teamId}-${idx}`}
                    href={`/teams/${r.teamId}`}
                    className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-slate-300 hover:border-sky-500/50 hover:text-white transition-colors"
                  >
                    {r.jerseyNumber ? `#${r.jerseyNumber} ` : ''}
                    {r.teamName} ({r.divisionName})
                  </Link>
                ))}
                {player.isGoalieSubList && (
                  <span className="rounded-md bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-300">
                    Goalie Sub List
                  </span>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Skater Season Totals + Game Log */}
        {player.skaterTotals && (
          <section className="space-y-4">
            <h2 className="text-xl font-semibold text-white">Skater Stats</h2>

            <div className="grid grid-cols-3 gap-3 sm:grid-cols-7">
              {[
                { label: 'GP', value: player.skaterTotals.gp },
                { label: 'G', value: player.skaterTotals.g },
                { label: 'A', value: player.skaterTotals.a },
                { label: 'PTS', value: player.skaterTotals.pts, accent: true },
                { label: 'PPG', value: player.skaterTotals.ppg },
                { label: 'GWG', value: player.skaterTotals.gwg },
                { label: 'PIM', value: player.skaterTotals.pim },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-center"
                >
                  <div className="text-xs uppercase text-slate-400">
                    {stat.label}
                  </div>
                  <div
                    className={`mt-1 text-xl font-bold ${
                      stat.accent ? 'text-sky-400' : 'text-white'
                    }`}
                  >
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Team</th>
                      <th className="px-4 py-3">Opponent</th>
                      <th className="px-3 py-3 text-right">G</th>
                      <th className="px-3 py-3 text-right">A</th>
                      <th className="px-3 py-3 text-right font-bold text-white">PTS</th>
                      <th className="px-3 py-3 text-right">PIM</th>
                      <th className="px-4 py-3 text-right">Game</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {player.skaterGameLog.map((g) => (
                      <tr key={g.gameId} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 text-slate-300 whitespace-nowrap">
                          {formatDate(g.scheduledAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <Link
                            href={`/teams/${g.teamId}`}
                            className="text-slate-300 hover:text-white"
                          >
                            {g.teamName}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5">
                          {g.opponentId ? (
                            <Link
                              href={`/teams/${g.opponentId}`}
                              className="text-white hover:text-sky-400"
                            >
                              {g.opponentName}
                            </Link>
                          ) : (
                            g.opponentName
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.goals}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.assists}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-sky-400">
                          {g.points}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.pim}</td>
                        <td className="px-4 py-2.5 text-right">
                          <Link
                            href={`/games/${g.gameId}`}
                            className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                          >
                            Box →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* Goalie Season Totals + Game Log */}
        {player.goalieTotals && (
          <section className="space-y-4">
            <h2 className="text-xl font-semibold text-white">Goalie Stats</h2>

            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {[
                { label: 'GP', value: player.goalieTotals.gp },
                {
                  label: 'W-L-T',
                  value: `${player.goalieTotals.w}-${player.goalieTotals.l}-${player.goalieTotals.t}`,
                },
                { label: 'SA', value: player.goalieTotals.sa },
                { label: 'SV', value: player.goalieTotals.sv },
                {
                  label: 'SV%',
                  value:
                    player.goalieTotals.svPct !== null
                      ? player.goalieTotals.svPct.toFixed(3)
                      : '—',
                  emerald: true,
                },
                {
                  label: 'GAA',
                  value:
                    player.goalieTotals.gaa !== null
                      ? player.goalieTotals.gaa.toFixed(2)
                      : '—',
                  sky: true,
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-center"
                >
                  <div className="text-xs uppercase text-slate-400">
                    {stat.label}
                  </div>
                  <div
                    className={`mt-1 text-xl font-bold ${
                      stat.emerald
                        ? 'text-emerald-400'
                        : stat.sky
                        ? 'text-sky-400'
                        : 'text-white'
                    }`}
                  >
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Team</th>
                      <th className="px-4 py-3">Opponent</th>
                      <th className="px-3 py-3 text-right">DEC</th>
                      <th className="px-3 py-3 text-right">SA</th>
                      <th className="px-3 py-3 text-right">SV</th>
                      <th className="px-3 py-3 text-right">GA</th>
                      <th className="px-3 py-3 text-right">SV%</th>
                      <th className="px-4 py-3 text-right">Game</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {player.goalieGameLog.map((g) => (
                      <tr key={g.gameId} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 text-slate-300 whitespace-nowrap">
                          {formatDate(g.scheduledAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <Link
                            href={`/teams/${g.teamId}`}
                            className="text-slate-300 hover:text-white"
                          >
                            {g.teamName}
                          </Link>
                          {g.isSub && (
                            <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                              Sub
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          {g.opponentId ? (
                            <Link
                              href={`/teams/${g.opponentId}`}
                              className="text-white hover:text-sky-400"
                            >
                              {g.opponentName}
                            </Link>
                          ) : (
                            g.opponentName
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {g.decision ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {g.shotsAgainst ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {g.saves ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {g.goalsAgainst}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-emerald-400">
                          {g.svPct !== null ? g.svPct.toFixed(3) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Link
                            href={`/games/${g.gameId}`}
                            className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                          >
                            Box →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
````

## File: src/app/schedule/page.tsx
````typescript
// src/app/schedule/page.tsx
import { Suspense } from 'react';
import { connection } from 'next/server';
import { getScheduleData } from '@/lib/games';
import ScheduleView from '@/components/ScheduleView';

export default function SchedulePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading CIDL schedule...</div>
        </main>
      }
    >
      <ScheduleContent />
    </Suspense>
  );
}

async function ScheduleContent() {
  await connection();
  const data = await getScheduleData();
  return <ScheduleView {...data} />;
}
````

## File: src/app/teams/[id]/page.tsx
````typescript
// src/app/teams/[id]/page.tsx
import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getTeamProfile } from '@/lib/profiles';

export default function TeamProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading team profile...</div>
        </main>
      }
    >
      <TeamProfileContent params={params} />
    </Suspense>
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return 'TBD';
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
  });
}

async function TeamProfileContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const teamId = Number.parseInt(id, 10);
  if (Number.isNaN(teamId)) notFound();

  const team = await getTeamProfile(teamId);
  if (!team) notFound();

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Header & Team Summary */}
        <header className="space-y-4 border-b border-slate-800 pb-6">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-widest">
            <Link href="/" className="text-sky-400 hover:text-sky-300">
              ← Back to Standings
            </Link>
            <span className="text-slate-400">
              {team.seasonName} • {team.divisionName}
            </span>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <h1 className="text-3xl font-bold tracking-tight text-white">
              {team.name}
            </h1>

            <div className="flex flex-wrap gap-3 text-center">
              <div className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-2">
                <div className="text-xs uppercase text-slate-400">Record</div>
                <div className="text-lg font-bold text-white">
                  {team.record.w}-{team.record.l}-{team.record.t}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-2">
                <div className="text-xs uppercase text-slate-400">PTS</div>
                <div className="text-lg font-bold text-sky-400">
                  {team.record.pts}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-2">
                <div className="text-xs uppercase text-slate-400">GF / GA</div>
                <div className="text-lg font-bold text-white">
                  {team.record.gf} / {team.record.ga}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-2">
                <div className="text-xs uppercase text-slate-400">DIFF</div>
                <div
                  className={`text-lg font-bold ${
                    team.record.diff > 0
                      ? 'text-emerald-400'
                      : team.record.diff < 0
                      ? 'text-rose-400'
                      : 'text-slate-400'
                  }`}
                >
                  {team.record.diff > 0 ? `+${team.record.diff}` : team.record.diff}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Skater Roster */}
        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-white">Skater Roster</h2>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Player</th>
                    <th className="px-3 py-3 text-right">GP</th>
                    <th className="px-3 py-3 text-right">G</th>
                    <th className="px-3 py-3 text-right">A</th>
                    <th className="px-3 py-3 text-right font-bold text-white">PTS</th>
                    <th className="px-4 py-3 text-right">PIM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {team.skaters.map((s) => (
                    <tr key={s.personId} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 text-slate-500">
                        {s.jerseyNumber ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 font-medium">
                        <Link
                          href={`/players/${s.personId}`}
                          className="text-white hover:text-sky-400 transition-colors"
                        >
                          {s.name}
                        </Link>
                        {s.role === 'CAPTAIN' && (
                          <span className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                            C
                          </span>
                        )}
                        {s.role === 'ALTERNATE_CAPTAIN' && (
                          <span className="ml-2 rounded bg-slate-700 px-1.5 py-0.5 text-[10px] font-bold text-slate-200">
                            A
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{s.gp}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{s.g}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{s.a}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-sky-400">
                        {s.pts}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-300">{s.pim}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Goalies */}
        {team.goalies.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xl font-semibold text-white">Goalies</h2>
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Goalie</th>
                      <th className="px-3 py-3 text-right">GP</th>
                      <th className="px-3 py-3 text-right">W-L-T</th>
                      <th className="px-3 py-3 text-right">SA</th>
                      <th className="px-3 py-3 text-right">SV</th>
                      <th className="px-3 py-3 text-right">GA</th>
                      <th className="px-3 py-3 text-right">SV%</th>
                      <th className="px-4 py-3 text-right">GAA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {team.goalies.map((g) => (
                      <tr key={g.personId} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-medium">
                          <Link
                            href={`/players/${g.personId}`}
                            className="text-white hover:text-sky-400 transition-colors"
                          >
                            {g.name}
                          </Link>
                          {g.isSub && (
                            <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                              Sub
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.gp}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {g.w}-{g.l}-{g.t}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.sa}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.sv}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.ga}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-emerald-400">
                          {g.svPct !== null ? g.svPct.toFixed(3) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-bold text-sky-400">
                          {g.gaa !== null ? g.gaa.toFixed(2) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* Team Schedule & Game Log */}
        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-white">Schedule &amp; Results</h2>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Opponent</th>
                    <th className="px-3 py-3 text-center">Result</th>
                    <th className="px-4 py-3 text-right">Box Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {team.games.map((g) => (
                    <tr key={g.gameId} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 text-slate-300 whitespace-nowrap">
                        {formatDate(g.scheduledAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="mr-1.5 text-xs text-slate-500">
                          {g.isHome ? 'vs' : '@'}
                        </span>
                        {g.opponentId ? (
                          <Link
                            href={`/teams/${g.opponentId}`}
                            className="font-medium text-white hover:text-sky-400 transition-colors"
                          >
                            {g.opponentName}
                          </Link>
                        ) : (
                          <span className="text-slate-400">{g.opponentName}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {g.status === 'FINAL' ? (
                          <span className="inline-flex items-center gap-2">
                            <span
                              className={`text-xs font-bold ${
                                g.result === 'W'
                                  ? 'text-emerald-400'
                                  : g.result === 'L'
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {g.result}
                            </span>
                            <span className="font-mono text-white">
                              {g.teamScore} - {g.opponentScore}
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs uppercase text-slate-500">
                            {g.status}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {g.status === 'FINAL' ? (
                          <Link
                            href={`/games/${g.gameId}`}
                            className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                          >
                            Box Score →
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
````

## File: src/app/globals.css
````css
@import "tailwindcss";

:root {
  --background: #ffffff;
  --foreground: #171717;
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --font-sans: var(--font-geist-sans);
  --font-mono: var(--font-geist-mono);
}

@media (prefers-color-scheme: dark) {
  :root {
    --background: #0a0a0a;
    --foreground: #ededed;
  }
}

body {
  background: var(--background);
  color: var(--foreground);
  font-family: Arial, Helvetica, sans-serif;
}
````

## File: src/components/HistoricTabs.tsx
````typescript
'use client';

import { useState } from 'react';
import type {
  AllTimeTeamStanding,
  SingleSeasonTeamStanding,
} from '@/lib/historic';
import HistoricStandingsTable from '@/components/HistoricStandingsTable';
import HistoricSeasonStandingsTable from '@/components/HistoricSeasonStandingsTable';

type HistoricTab = 'all-time' | 'single-season';

interface HistoricTabsProps {
  standings: AllTimeTeamStanding[];
  seasonStandings: SingleSeasonTeamStanding[];
}

export default function HistoricTabs({
  standings,
  seasonStandings,
}: HistoricTabsProps) {
  const [activeTab, setActiveTab] = useState<HistoricTab>('all-time');

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-4">
        <button
          type="button"
          onClick={() => setActiveTab('all-time')}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'all-time'
              ? 'bg-sky-500 text-slate-950'
              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
          }`}
        >
          All-Time Standings
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('single-season')}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'single-season'
              ? 'bg-sky-500 text-slate-950'
              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
          }`}
        >
          Single-Season Records
        </button>
      </div>

      {activeTab === 'all-time' ? (
        <div className="space-y-4">
          <h2 className="text-xl font-semibold text-white">
            All-Time Standings
          </h2>
          <HistoricStandingsTable standings={standings} />
        </div>
      ) : (
        <div className="space-y-4">
          <h2 className="text-xl font-semibold text-white">
            Single-Season Team Records
          </h2>
          <HistoricSeasonStandingsTable seasonStandings={seasonStandings} />
        </div>
      )}
    </section>
  );
}
````

## File: src/components/ScheduleView.tsx
````typescript
'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { ScheduleGame } from '@/lib/games';

interface ScheduleViewProps {
  seasonName: string;
  divisions: string[];
  games: ScheduleGame[];
}

type StatusFilter = 'ALL' | 'FINAL' | 'UPCOMING';

function formatDateTime(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: 'TBD', time: '' };
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString('en-US', {
      timeZone: 'America/Chicago',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }),
    time: d.toLocaleTimeString('en-US', {
      timeZone: 'America/Chicago',
      hour: 'numeric',
      minute: '2-digit',
    }),
  };
}

export default function ScheduleView({
  seasonName,
  divisions,
  games,
}: ScheduleViewProps) {
  const [selectedDivision, setSelectedDivision] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  const filteredGames = useMemo(() => {
    return games.filter((g) => {
      if (selectedDivision !== 'All' && g.divisionName !== selectedDivision) {
        return false;
      }
      if (statusFilter === 'FINAL' && g.status !== 'FINAL') return false;
      if (statusFilter === 'UPCOMING' && g.status === 'FINAL') return false;
      return true;
    });
  }, [games, selectedDivision, statusFilter]);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Header */}
        <header className="flex flex-col gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link
              href="/"
              className="text-xs font-semibold uppercase tracking-widest text-sky-400 hover:text-sky-300"
            >
              ← Back to Standings &amp; Leaders
            </Link>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
              League Schedule
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {seasonName} • Showing {filteredGames.length} of {games.length} games
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Status Filter */}
            <div className="flex rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs">
              {(['ALL', 'FINAL', 'UPCOMING'] as StatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                    statusFilter === st
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {st === 'ALL' ? 'All Games' : st === 'FINAL' ? 'Completed' : 'Upcoming'}
                </button>
              ))}
            </div>

            {/* Division Filter */}
            <div className="flex flex-wrap gap-1.5">
              {['All', ...divisions].map((div) => (
                <button
                  key={div}
                  type="button"
                  onClick={() => setSelectedDivision(div)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedDivision === div
                      ? 'bg-sky-500 text-slate-950'
                      : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  {div}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* Games Table */}
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-3 py-3">Div</th>
                  <th className="px-4 py-3">Visitor</th>
                  <th className="px-3 py-3 text-center">Score</th>
                  <th className="px-4 py-3">Home</th>
                  <th className="px-4 py-3">Rink</th>
                  <th className="px-4 py-3 text-right">Box Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredGames.map((g) => {
                  const { date, time } = formatDateTime(g.scheduledAt);
                  const isFinal = g.status === 'FINAL';

                  return (
                    <tr
                      key={g.id}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-white">{date}</div>
                        <div className="text-xs text-slate-400">{time}</div>
                      </td>
                      <td className="px-3 py-3 text-slate-400">{g.divisionName}</td>
                      <td className="px-4 py-3 font-medium text-slate-200">
                        {g.awayTeamName}
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        {isFinal ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1 font-bold text-white">
                            <span>{g.awayScore ?? 0}</span>
                            <span className="text-slate-500">-</span>
                            <span>{g.homeScore ?? 0}</span>
                          </span>
                        ) : (
                          <span className="text-xs uppercase tracking-wider text-slate-500">
                            {g.status}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-200">
                        {g.homeTeamName}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400">
                        {g.location ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {isFinal ? (
                          <Link
                            href={`/games/${g.id}`}
                            className="inline-flex items-center rounded-md bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-400 ring-1 ring-inset ring-sky-500/30 hover:bg-sky-500/20"
                          >
                            Box Score →
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </main>
  );
}
````

## File: src/lib/games.ts
````typescript
// src/lib/games.ts
import { db } from '@/prisma/db';

const ACTIVE_SEASON_EXTERNAL_ID = '15916';

export interface ScheduleGame {
  id: number;
  externalGameSheetId: string | null;
  scheduledAt: string | null; // ISO string for safe Client Component serialization
  location: string | null;
  status: string;
  gameType: string;
  divisionName: string;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number | null;
  awayScore: number | null;
}

export interface BoxScoreGoal {
  id: number;
  period: number;
  timeInPeriod: string;
  teamId: number;
  teamName: string;
  scorerName: string;
  assist1Name: string | null;
  assist2Name: string | null;
  flags: string[];
}

export interface BoxScorePenalty {
  id: number;
  period: number;
  timeInPeriod: string;
  teamId: number;
  teamName: string;
  playerName: string;
  servedByName: string | null;
  infraction: string;
  penaltyClass: string;
  durationMinutes: number;
}

export interface BoxScoreSkater {
  id: number;
  personId: number;
  name: string;
  jerseyNumber: string | null;
  goals: number;
  assists: number;
  points: number;
  pim: number;
  ppGoals: number;
  shGoals: number;
  gwg: number;
  shots: number | null;
}

export interface BoxScoreGoalie {
  id: number;
  personId: number;
  name: string;
  isSub: boolean;
  shotsAgainst: number | null;
  saves: number | null;
  goalsAgainst: number;
  minutesPlayed: number | null;
  decision: string | null;
  svPct: number | null;
}

export interface GameBoxScoreData {
  id: number;
  externalGameSheetId: string | null;
  seasonName: string;
  divisionName: string;
  scheduledAt: string | null;
  location: string | null;
  status: string;
  gameType: string;
  homeTeam: { id: number; name: string; score: number | null };
  awayTeam: { id: number; name: string; score: number | null };
  goals: BoxScoreGoal[];
  penalties: BoxScorePenalty[];
  awaySkaters: BoxScoreSkater[];
  homeSkaters: BoxScoreSkater[];
  awayGoalies: BoxScoreGoalie[];
  homeGoalies: BoxScoreGoalie[];
  officials: Array<{ id: number; name: string; role: string }>;
}

export async function getScheduleData() {
  const season =
    (await db.orm.public.Season.where({
      externalGameSheetId: ACTIVE_SEASON_EXTERNAL_ID,
    }).first()) ?? (await db.orm.public.Season.all())[0];

  if (!season) {
    return {
      seasonName: 'No Season Found',
      divisions: [] as string[],
      games: [] as ScheduleGame[],
    };
  }

  const [divisions, teams, games] = await Promise.all([
    db.orm.public.Division.where({ seasonId: season.id }).all(),
    db.orm.public.Team.where({ seasonId: season.id }).all(),
    db.orm.public.Game.where({ seasonId: season.id }).all(),
  ]);

  const divisionById = new Map(divisions.map((d) => [d.id, d.name]));
  const teamById = new Map(teams.map((t) => [t.id, t]));

  const formattedGames: ScheduleGame[] = games
    .map((g) => {
      const home = g.homeTeamId ? teamById.get(g.homeTeamId) : undefined;
      const away = g.awayTeamId ? teamById.get(g.awayTeamId) : undefined;
      const divId = home?.divisionId ?? away?.divisionId ?? null;

      return {
        id: g.id,
        externalGameSheetId: g.externalGameSheetId ?? null,
        scheduledAt: g.scheduledAt ? new Date(g.scheduledAt).toISOString() : null,
        location: g.location ?? null,
        status: g.status,
        gameType: g.gameType,
        divisionName: divId ? divisionById.get(divId) ?? 'Unassigned' : 'Unassigned',
        homeTeamName: home?.name ?? 'TBD',
        awayTeamName: away?.name ?? 'TBD',
        homeScore: g.homeScore ?? null,
        awayScore: g.awayScore ?? null,
      };
    })
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
      return ta - tb;
    });

  return {
    seasonName: season.name,
    divisions: divisions.map((d) => d.name).sort(),
    games: formattedGames,
  };
}

export async function getGameBoxScore(gameId: number): Promise<GameBoxScoreData | null> {
  const game = await db.orm.public.Game.where({ id: gameId }).first();
  if (!game) return null;

  const [
    season,
    homeTeam,
    awayTeam,
    people,
    skaterStats,
    goalieStats,
    goalEvents,
    penaltyEvents,
    officials,
  ] = await Promise.all([
    db.orm.public.Season.where({ id: game.seasonId }).first(),
    game.homeTeamId ? db.orm.public.Team.where({ id: game.homeTeamId }).first() : null,
    game.awayTeamId ? db.orm.public.Team.where({ id: game.awayTeamId }).first() : null,
    db.orm.public.Person.all(),
    db.orm.public.GameSkaterStat.where({ gameId: game.id }).all(),
    db.orm.public.GameGoalieStat.where({ gameId: game.id }).all(),
    db.orm.public.GoalEvent.where({ gameId: game.id }).all(),
    db.orm.public.PenaltyEvent.where({ gameId: game.id }).all(),
    db.orm.public.GameOfficial.where({ gameId: game.id }).all(),
  ]);

  const divId = homeTeam?.divisionId ?? awayTeam?.divisionId ?? null;
  const division = divId
    ? await db.orm.public.Division.where({ id: divId }).first()
    : null;

  const personById = new Map(
    people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()])
  );

  const teamNameFor = (teamId: number) => {
    if (teamId === homeTeam?.id) return homeTeam.name;
    if (teamId === awayTeam?.id) return awayTeam.name;
    return 'Unknown';
  };

  // Sort events by period ascending, then clock time descending (e.g. 17:45 before 02:10)
  const parseClockSeconds = (clock: string) => {
    const [m, s] = clock.split(':').map(Number);
    return (Number.isNaN(m) ? 0 : m) * 60 + (Number.isNaN(s) ? 0 : s);
  };

  const goals: BoxScoreGoal[] = goalEvents
    .map((g) => {
      const flags: string[] = [];
      if (g.isPowerPlay) flags.push('PP');
      if (g.isShortHanded) flags.push('SH');
      if (g.isEmptyNet) flags.push('EN');
      if (g.isGameWinner) flags.push('GWG');
      if (g.isPenaltyShot) flags.push('PS');
      if (g.isShootout) flags.push('SO');

      return {
        id: g.id,
        period: g.period,
        timeInPeriod: g.timeInPeriod,
        teamId: g.teamId,
        teamName: teamNameFor(g.teamId),
        scorerName: g.scorerId ? personById.get(g.scorerId) ?? 'Unknown' : 'Unknown',
        assist1Name: g.assist1Id ? personById.get(g.assist1Id) ?? null : null,
        assist2Name: g.assist2Id ? personById.get(g.assist2Id) ?? null : null,
        flags,
      };
    })
    .sort(
      (a, b) =>
        a.period - b.period ||
        parseClockSeconds(b.timeInPeriod) - parseClockSeconds(a.timeInPeriod)
    );

  const penalties: BoxScorePenalty[] = penaltyEvents
    .map((p) => ({
      id: p.id,
      period: p.period,
      timeInPeriod: p.timeInPeriod,
      teamId: p.teamId,
      teamName: teamNameFor(p.teamId),
      playerName: p.playerId ? personById.get(p.playerId) ?? 'Bench Minor' : 'Bench Minor',
      servedByName: p.servedById ? personById.get(p.servedById) ?? null : null,
      infraction: p.infraction,
      penaltyClass: p.penaltyClass,
      durationMinutes: Number(p.durationMinutes),
    }))
    .sort(
      (a, b) =>
        a.period - b.period ||
        parseClockSeconds(b.timeInPeriod) - parseClockSeconds(a.timeInPeriod)
    );

  const mapSkaters = (teamId: number | undefined): BoxScoreSkater[] =>
    skaterStats
      .filter((s) => s.teamId === teamId)
      .map((s) => ({
        id: s.id,
        personId: s.personId,
        name: personById.get(s.personId) ?? `Player #${s.personId}`,
        jerseyNumber: s.jerseyNumber ?? null,
        goals: s.goals,
        assists: s.assists,
        points: s.points,
        pim: s.pim,
        ppGoals: s.ppGoals,
        shGoals: s.shGoals,
        gwg: s.gwg,
        shots: s.shots ?? null,
      }))
      .sort((a, b) => b.points - a.points || b.goals - a.goals || a.name.localeCompare(b.name));

  const mapGoalies = (teamId: number | undefined): BoxScoreGoalie[] =>
    goalieStats
      .filter((g) => g.teamId === teamId)
      .map((g) => {
        const sa = g.shotsAgainst ?? null;
        const sv = g.saves ?? null;
        return {
          id: g.id,
          personId: g.personId,
          name: personById.get(g.personId) ?? `Goalie #${g.personId}`,
          isSub: Boolean(g.isSub),
          shotsAgainst: sa,
          saves: sv,
          goalsAgainst: g.goalsAgainst,
          minutesPlayed: g.minutesPlayed !== null ? Number(g.minutesPlayed) : null,
          decision: g.decision ?? null,
          svPct: sa && sa > 0 && sv !== null ? sv / sa : null,
        };
      });

  return {
    id: game.id,
    externalGameSheetId: game.externalGameSheetId ?? null,
    seasonName: season?.name ?? 'CIDL Season',
    divisionName: division?.name ?? 'Unassigned',
    scheduledAt: game.scheduledAt ? new Date(game.scheduledAt).toISOString() : null,
    location: game.location ?? null,
    status: game.status,
    gameType: game.gameType,
    homeTeam: {
      id: homeTeam?.id ?? 0,
      name: homeTeam?.name ?? 'Home TBD',
      score: game.homeScore ?? null,
    },
    awayTeam: {
      id: awayTeam?.id ?? 0,
      name: awayTeam?.name ?? 'Visitor TBD',
      score: game.awayScore ?? null,
    },
    goals,
    penalties,
    awaySkaters: mapSkaters(awayTeam?.id),
    homeSkaters: mapSkaters(homeTeam?.id),
    awayGoalies: mapGoalies(awayTeam?.id),
    homeGoalies: mapGoalies(homeTeam?.id),
    officials: officials.map((o) => ({
      id: o.id,
      name: personById.get(o.personId) ?? 'Official',
      role: o.role,
    })),
  };
}
````

## File: src/lib/profiles.ts
````typescript
// src/lib/profiles.ts
import { db } from '@/prisma/db';

export interface TeamRosterSkater {
  personId: number;
  name: string;
  jerseyNumber: string | null;
  role: string;
  status: string;
  gp: number;
  g: number;
  a: number;
  pts: number;
  pim: number;
}

export interface TeamRosterGoalie {
  personId: number;
  name: string;
  isSub: boolean;
  gp: number;
  w: number;
  l: number;
  t: number;
  sa: number;
  sv: number;
  ga: number;
  svPct: number | null;
  gaa: number | null;
}

export interface TeamGameLogRow {
  gameId: number;
  scheduledAt: string | null;
  opponentId: number | null;
  opponentName: string;
  isHome: boolean;
  status: string;
  teamScore: number | null;
  opponentScore: number | null;
  result: 'W' | 'L' | 'T' | null;
}

export interface TeamProfileData {
  id: number;
  name: string;
  seasonName: string;
  divisionName: string;
  record: {
    gp: number;
    w: number;
    l: number;
    t: number;
    pts: number;
    gf: number;
    ga: number;
    diff: number;
  };
  skaters: TeamRosterSkater[];
  goalies: TeamRosterGoalie[];
  games: TeamGameLogRow[];
}

export interface PlayerSkaterGameLog {
  gameId: number;
  scheduledAt: string | null;
  teamId: number;
  teamName: string;
  opponentId: number | null;
  opponentName: string;
  goals: number;
  assists: number;
  points: number;
  pim: number;
  ppGoals: number;
  gwg: number;
}

export interface PlayerGoalieGameLog {
  gameId: number;
  scheduledAt: string | null;
  teamId: number;
  teamName: string;
  opponentId: number | null;
  opponentName: string;
  isSub: boolean;
  decision: string | null;
  minutesPlayed: number | null;
  shotsAgainst: number | null;
  saves: number | null;
  goalsAgainst: number;
  svPct: number | null;
}

export interface PlayerProfileData {
  id: number;
  name: string;
  isGoalieSubList: boolean;
  rosters: Array<{
    seasonName: string;
    teamId: number;
    teamName: string;
    divisionName: string;
    jerseyNumber: string | null;
    role: string;
    status: string;
  }>;
  skaterTotals: {
    gp: number;
    g: number;
    a: number;
    pts: number;
    ppg: number;
    gwg: number;
    pim: number;
  } | null;
  goalieTotals: {
    gp: number;
    w: number;
    l: number;
    t: number;
    sa: number;
    sv: number;
    ga: number;
    svPct: number | null;
    gaa: number | null;
  } | null;
  skaterGameLog: PlayerSkaterGameLog[];
  goalieGameLog: PlayerGoalieGameLog[];
}

function classifyDecision(
  decision: string | null | undefined
): 'W' | 'L' | 'T' | null {
  if (!decision) return null;
  const d = decision.toUpperCase();
  if (d === 'W' || d === 'WIN') return 'W';
  if (d === 'L' || d === 'LOSS') return 'L';
  if (d === 'T' || d === 'TIE' || d === 'OTL' || d === 'OT_LOSS') return 'T';
  return null;
}

export async function getTeamProfile(teamId: number): Promise<TeamProfileData | null> {
  const team = await db.orm.public.Team.where({ id: teamId }).first();
  if (!team) return null;

  const [season, division, allTeams, people, rosterEntries, games, skaterStats, goalieStats] =
    await Promise.all([
      db.orm.public.Season.where({ id: team.seasonId }).first(),
      team.divisionId
        ? db.orm.public.Division.where({ id: team.divisionId }).first()
        : null,
      db.orm.public.Team.where({ seasonId: team.seasonId }).all(),
      db.orm.public.Person.all(),
      db.orm.public.RosterEntry.where({ teamId: team.id }).all(),
      db.orm.public.Game.where({ seasonId: team.seasonId }).all(),
      db.orm.public.GameSkaterStat.where({ teamId: team.id }).all(),
      db.orm.public.GameGoalieStat.where({ teamId: team.id }).all(),
    ]);

  const teamById = new Map(allTeams.map((t) => [t.id, t]));
  const personById = new Map(
    people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()])
  );

  // Team games + record
  const teamGames = games
    .filter((g) => g.homeTeamId === team.id || g.awayTeamId === team.id)
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
      return ta - tb;
    });

  const record = { gp: 0, w: 0, l: 0, t: 0, pts: 0, gf: 0, ga: 0, diff: 0 };

  const gameLog: TeamGameLogRow[] = teamGames.map((g) => {
    const isHome = g.homeTeamId === team.id;
    const opponentId = isHome ? g.awayTeamId ?? null : g.homeTeamId ?? null;
    const opponentName = opponentId
      ? teamById.get(opponentId)?.name ?? 'TBD'
      : 'TBD';
    const teamScore = isHome ? g.homeScore ?? null : g.awayScore ?? null;
    const opponentScore = isHome ? g.awayScore ?? null : g.homeScore ?? null;

    let result: 'W' | 'L' | 'T' | null = null;
    if (g.status === 'FINAL' && teamScore !== null && opponentScore !== null) {
      record.gp += 1;
      record.gf += teamScore;
      record.ga += opponentScore;
      if (teamScore > opponentScore) {
        record.w += 1;
        record.pts += 2;
        result = 'W';
      } else if (teamScore < opponentScore) {
        record.l += 1;
        result = 'L';
      } else {
        record.t += 1;
        record.pts += 1;
        result = 'T';
      }
    }

    return {
      gameId: g.id,
      scheduledAt: g.scheduledAt ? new Date(g.scheduledAt).toISOString() : null,
      opponentId,
      opponentName,
      isHome,
      status: g.status,
      teamScore,
      opponentScore,
      result,
    };
  });

  record.diff = record.gf - record.ga;

  // Aggregate skater stats (seeded from RosterEntry so 0-GP rostered players still appear)
  const skaterMap = new Map<number, TeamRosterSkater>();
  for (const r of rosterEntries) {
    if (r.role === 'GOALIE') continue;
    skaterMap.set(r.personId, {
      personId: r.personId,
      name: personById.get(r.personId) ?? `Player #${r.personId}`,
      jerseyNumber: r.jerseyNumber ?? null,
      role: r.role,
      status: r.status,
      gp: 0,
      g: 0,
      a: 0,
      pts: 0,
      pim: 0,
    });
  }

  for (const s of skaterStats) {
    let entry = skaterMap.get(s.personId);
    if (!entry) {
      entry = {
        personId: s.personId,
        name: personById.get(s.personId) ?? `Player #${s.personId}`,
        jerseyNumber: s.jerseyNumber ?? null,
        role: 'SKATER',
        status: 'ACTIVE',
        gp: 0,
        g: 0,
        a: 0,
        pts: 0,
        pim: 0,
      };
      skaterMap.set(s.personId, entry);
    }
    if (!entry.jerseyNumber && s.jerseyNumber) {
      entry.jerseyNumber = s.jerseyNumber;
    }
    entry.gp += 1;
    entry.g += s.goals;
    entry.a += s.assists;
    entry.pts += s.points;
    entry.pim += s.pim;
  }

  const skaters = Array.from(skaterMap.values()).sort(
    (a, b) => b.pts - a.pts || b.g - a.g || a.name.localeCompare(b.name)
  );

  // Aggregate goalie stats
  const goalieMap = new Map<
    number,
    TeamRosterGoalie & { totalMinutes: number }
  >();

  for (const g of goalieStats) {
    let entry = goalieMap.get(g.personId);
    if (!entry) {
      entry = {
        personId: g.personId,
        name: personById.get(g.personId) ?? `Goalie #${g.personId}`,
        isSub: Boolean(g.isSub),
        gp: 0,
        w: 0,
        l: 0,
        t: 0,
        sa: 0,
        sv: 0,
        ga: 0,
        svPct: null,
        gaa: null,
        totalMinutes: 0,
      };
      goalieMap.set(g.personId, entry);
    }
    
    entry.gp += 1;
    const dec = classifyDecision(g.decision);
    if (dec === 'W') entry.w += 1;
    else if (dec === 'L') entry.l += 1;
    else if (dec === 'T') entry.t += 1;

    entry.sa += g.shotsAgainst ?? 0;
    entry.sv += g.saves ?? 0;
    entry.ga += g.goalsAgainst;
    entry.totalMinutes += g.minutesPlayed !== null ? Number(g.minutesPlayed) : 0;
  }

  const goalies: TeamRosterGoalie[] = Array.from(goalieMap.values())
    .map(({ totalMinutes, ...g }) => ({
      ...g,
      svPct: g.sa > 0 ? g.sv / g.sa : null,
      gaa: totalMinutes > 0 ? (g.ga * 60) / totalMinutes : null,
    }))
    .sort((a, b) => b.gp - a.gp || (a.gaa ?? 99) - (b.gaa ?? 99));

  return {
    id: team.id,
    name: team.name,
    seasonName: season?.name ?? 'CIDL Season',
    divisionName: division?.name ?? 'Unassigned',
    record,
    skaters,
    goalies,
    games: gameLog,
  };
}

export async function getPlayerProfile(
  personId: number
): Promise<PlayerProfileData | null> {
  const person = await db.orm.public.Person.where({ id: personId }).first();
  if (!person) return null;

  const [seasons, divisions, teams, games, rosterEntries, skaterStats, goalieStats] =
    await Promise.all([
      db.orm.public.Season.all(),
      db.orm.public.Division.all(),
      db.orm.public.Team.all(),
      db.orm.public.Game.all(),
      db.orm.public.RosterEntry.where({ personId: person.id }).all(),
      db.orm.public.GameSkaterStat.where({ personId: person.id }).all(),
      db.orm.public.GameGoalieStat.where({ personId: person.id }).all(),
    ]);

  const seasonById = new Map(seasons.map((s) => [s.id, s.name]));
  const divisionById = new Map(divisions.map((d) => [d.id, d.name]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const gameById = new Map(games.map((g) => [g.id, g]));

  const rosters = rosterEntries.map((r) => {
    const team = teamById.get(r.teamId);
    return {
      seasonName: seasonById.get(r.seasonId) ?? 'Season',
      teamId: r.teamId,
      teamName: team?.name ?? 'Unknown Team',
      divisionName: team?.divisionId
        ? divisionById.get(team.divisionId) ?? 'Unassigned'
        : 'Unassigned',
      jerseyNumber: r.jerseyNumber ?? null,
      role: r.role,
      status: r.status,
    };
  });

  // Skater game log + totals
  const skaterGameLog: PlayerSkaterGameLog[] = skaterStats
    .map((s) => {
      const game = gameById.get(s.gameId);
      const isHome = game?.homeTeamId === s.teamId;
      const opponentId = game
        ? isHome
          ? game.awayTeamId ?? null
          : game.homeTeamId ?? null
        : null;

      return {
        gameId: s.gameId,
        scheduledAt: game?.scheduledAt
          ? new Date(game.scheduledAt).toISOString()
          : null,
        teamId: s.teamId,
        teamName: teamById.get(s.teamId)?.name ?? 'Unknown',
        opponentId,
        opponentName: opponentId ? teamById.get(opponentId)?.name ?? 'TBD' : 'TBD',
        goals: s.goals,
        assists: s.assists,
        points: s.points,
        pim: s.pim,
        ppGoals: s.ppGoals,
        gwg: s.gwg,
      };
    })
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
      return tb - ta; // Most recent first
    });

  const skaterTotals =
    skaterStats.length > 0
      ? skaterStats.reduce(
          (acc, s) => ({
            gp: acc.gp + 1,
            g: acc.g + s.goals,
            a: acc.a + s.assists,
            pts: acc.pts + s.points,
            ppg: acc.ppg + s.ppGoals,
            gwg: acc.gwg + s.gwg,
            pim: acc.pim + s.pim,
          }),
          { gp: 0, g: 0, a: 0, pts: 0, ppg: 0, gwg: 0, pim: 0 }
        )
      : null;

  // Goalie game log + totals
  const goalieGameLog: PlayerGoalieGameLog[] = goalieStats
    .map((g) => {
      const game = gameById.get(g.gameId);
      const isHome = game?.homeTeamId === g.teamId;
      const opponentId = game
        ? isHome
          ? game.awayTeamId ?? null
          : game.homeTeamId ?? null
        : null;
      const sa = g.shotsAgainst ?? null;
      const sv = g.saves ?? null;

      return {
        gameId: g.gameId,
        scheduledAt: game?.scheduledAt
          ? new Date(game.scheduledAt).toISOString()
          : null,
        teamId: g.teamId,
        teamName: teamById.get(g.teamId)?.name ?? 'Unknown',
        opponentId,
        opponentName: opponentId ? teamById.get(opponentId)?.name ?? 'TBD' : 'TBD',
        isSub: Boolean(g.isSub),
        decision: g.decision ?? null,
        minutesPlayed: g.minutesPlayed !== null ? Number(g.minutesPlayed) : null,
        shotsAgainst: sa,
        saves: sv,
        goalsAgainst: g.goalsAgainst,
        svPct: sa && sa > 0 && sv !== null ? sv / sa : null,
      };
    })
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
      return tb - ta;
    });

  let goalieTotals: PlayerProfileData['goalieTotals'] = null;
  if (goalieStats.length > 0) {
    let w = 0;
    let l = 0;
    let t = 0;
    let sa = 0;
    let sv = 0;
    let ga = 0;
    let totalMinutes = 0;

    for (const g of goalieStats) {
      const dec = classifyDecision(g.decision);
      if (dec === 'W') w += 1;
      else if (dec === 'L') l += 1;
      else if (dec === 'T') t += 1;
      sa += g.shotsAgainst ?? 0;
      sv += g.saves ?? 0;
      ga += g.goalsAgainst;
      totalMinutes += g.minutesPlayed !== null ? Number(g.minutesPlayed) : 0;
    }

    goalieTotals = {
      gp: goalieStats.length,
      w,
      l,
      t,
      sa,
      sv,
      ga,
      svPct: sa > 0 ? sv / sa : null,
      gaa: totalMinutes > 0 ? (ga * 60) / totalMinutes : null,
    };
  }

  return {
    id: person.id,
    name: `${person.firstName} ${person.lastName}`.trim(),
    isGoalieSubList: Boolean(person.isGoalieSubList),
    rosters,
    skaterTotals,
    goalieTotals,
    skaterGameLog,
    goalieGameLog,
  };
}
````

## File: src/prisma/contract.prisma
````prisma
// use prisma-8

enum GameType {
  PRESEASON
  REGULAR_SEASON
  PLAYOFFS
  PRACTICE
}

enum GameStatus {
  SCHEDULED
  IN_PROGRESS
  FINAL
  FORFEIT
  ENDED_EARLY
  CANCELLED
}

enum RosterRole {
  CAPTAIN
  ALTERNATE_CAPTAIN
  SKATER
  GOALIE
}

enum RosterStatus {
  ACTIVE
  TRADED
  INJURED
  REPLACEMENT
}

enum OfficialRole {
  REFEREE
  SCOREKEEPER
}

enum PenaltyClass {
  MINOR
  MAJOR
  MISCONDUCT
  GAME_MISCONDUCT
  MATCH
  PENALTY_SHOT
}

enum GoalieDecision {
  WIN
  LOSS
  TIE
  OTL
  SOL
}

model Season {
  id                  Int                  @id @default(autoincrement())
  name                String               @unique // e.g., "2026-27 Winter"
  startDate           DateTime?
  endDate             DateTime?
  externalGameSheetId String?              @unique

  divisions           Division[]
  teams               Team[]
  games               Game[]
  rosterEntries       RosterEntry[]
  historicSeasonStats HistoricSeasonStat[]
}

model Division {
  id                  Int                  @id @default(autoincrement())
  seasonId            Int
  name                String               // e.g., "Division A", "Upper"
  externalGameSheetId String?              @unique

  season              Season               @relation(fields: [seasonId], references: [id])
  teams               Team[]
  games               Game[]
  historicSeasonStats HistoricSeasonStat[]

  @@unique([seasonId, name])
}

model Team {
  id                  Int                  @id @default(autoincrement())
  seasonId            Int
  divisionId          Int?
  name                String
  logoUrl             String?
  externalGameSheetId String?              @unique

  season              Season               @relation(fields: [seasonId], references: [id])
  division            Division?            @relation(fields: [divisionId], references: [id])
  rosterEntries       RosterEntry[]
  homeGames           Game[]               @relation("HomeTeam")
  awayGames           Game[]               @relation("AwayTeam")
  goalEvents          GoalEvent[]
  penaltyEvents       PenaltyEvent[]
  skaterStats         GameSkaterStat[]
  goalieStats         GameGoalieStat[]
  historicSeasonStats HistoricSeasonStat[]

  @@unique([seasonId, name])
}

model Person {
  id                  Int                  @id @default(autoincrement())
  firstName           String
  lastName            String
  isGoalieSubList     Boolean              @default(false)
  externalGameSheetId String?              @unique
  createdAt           DateTime             @default(now())

  rosterEntries       RosterEntry[]
  officialGames       GameOfficial[]
  goalsScored         GoalEvent[]          @relation("GoalScorer")
  primaryAssists      GoalEvent[]          @relation("GoalAssist1")
  secondaryAssists    GoalEvent[]          @relation("GoalAssist2")
  penaltiesTaken      PenaltyEvent[]       @relation("PenaltyPlayer")
  penaltiesServed     PenaltyEvent[]       @relation("PenaltyServedBy")
  skaterGameStats     GameSkaterStat[]
  goalieGameStats     GameGoalieStat[]
  historicSeasonStats HistoricSeasonStat[]
}

model RosterEntry {
  id           Int          @id @default(autoincrement())
  seasonId     Int
  teamId       Int
  personId     Int
  role         RosterRole   @default(SKATER)
  status       RosterStatus @default(ACTIVE)
  jerseyNumber String?
  joinedAt     DateTime?
  leftAt       DateTime?
  notes        String?      // e.g., "Traded from Blue Team", "Injury replacement"

  season       Season       @relation(fields: [seasonId], references: [id])
  team         Team         @relation(fields: [teamId], references: [id])
  person       Person       @relation(fields: [personId], references: [id])

  @@index([seasonId, personId])
  @@index([teamId, personId])
}

model Game {
  id                  Int              @id @default(autoincrement())
  seasonId            Int
  divisionId          Int?
  homeTeamId          Int?             // Nullable for practices
  awayTeamId          Int?             // Nullable for practices
  gameType            GameType         @default(REGULAR_SEASON)
  status              GameStatus       @default(SCHEDULED)
  statusNotes         String?          // e.g., "Ended early in 2nd period due to injury"
  scheduledAt         DateTime?
  location            String?          // Rink / sheet name
  homeScore           Int?
  awayScore           Int?
  externalGameSheetId String?          @unique

  season              Season           @relation(fields: [seasonId], references: [id])
  division            Division?        @relation(fields: [divisionId], references: [id])
  homeTeam            Team?            @relation("HomeTeam", fields: [homeTeamId], references: [id])
  awayTeam            Team?            @relation("AwayTeam", fields: [awayTeamId], references: [id])
  officials           GameOfficial[]
  goalEvents          GoalEvent[]
  penaltyEvents       PenaltyEvent[]
  skaterStats         GameSkaterStat[]
  goalieStats         GameGoalieStat[]

  @@index([seasonId, scheduledAt])
}

model GameOfficial {
  id       Int          @id @default(autoincrement())
  gameId   Int
  personId Int
  role     OfficialRole

  game     Game         @relation(fields: [gameId], references: [id])
  person   Person       @relation(fields: [personId], references: [id])

  @@unique([gameId, personId, role])
}

model GoalEvent {
  id            Int     @id @default(autoincrement())
  gameId        Int
  teamId        Int
  period        Int     // 1, 2, 3, 4 (OT), 5 (SO)
  timeInPeriod  String  // e.g., "07:42"
  scorerId      Int?
  assist1Id     Int?
  assist2Id     Int?
  isPowerPlay   Boolean @default(false)
  isShortHanded Boolean @default(false)
  isEmptyNet    Boolean @default(false)
  isGameWinner  Boolean @default(false)
  isPenaltyShot Boolean @default(false)
  isShootout    Boolean @default(false)

  game          Game    @relation(fields: [gameId], references: [id])
  team          Team    @relation(fields: [teamId], references: [id])
  scorer        Person? @relation("GoalScorer", fields: [scorerId], references: [id])
  assist1       Person? @relation("GoalAssist1", fields: [assist1Id], references: [id])
  assist2       Person? @relation("GoalAssist2", fields: [assist2Id], references: [id])

  @@index([gameId, period])
}

model PenaltyEvent {
  id              Int          @id @default(autoincrement())
  gameId          Int
  teamId          Int
  period          Int
  timeInPeriod    String       // e.g., "09:04"
  playerId        Int?         // Null for bench minors
  servedById      Int?         // If another player serves the penalty
  infraction      String       // e.g., "Tripping", "High Sticking"
  penaltyClass    PenaltyClass @default(MINOR)
  durationMinutes Float        // Float supports 1.5 (1:30) minors

  game            Game         @relation(fields: [gameId], references: [id])
  team            Team         @relation(fields: [teamId], references: [id])
  player          Person?      @relation("PenaltyPlayer", fields: [playerId], references: [id])
  servedBy        Person?      @relation("PenaltyServedBy", fields: [servedById], references: [id])

  @@index([gameId, period])
}

model GameSkaterStat {
  id           Int     @id @default(autoincrement())
  gameId       Int
  teamId       Int
  personId     Int
  jerseyNumber String?
  goals        Int     @default(0)
  assists      Int     @default(0)
  points       Int     @default(0)
  pim          Float   @default(0)
  ppGoals      Int     @default(0)
  shGoals      Int     @default(0)
  gwg          Int     @default(0)
  shots        Int?

  game         Game    @relation(fields: [gameId], references: [id])
  team         Team    @relation(fields: [teamId], references: [id])
  person       Person  @relation(fields: [personId], references: [id])

  @@unique([gameId, teamId, personId])
}

model GameGoalieStat {
  id            Int             @id @default(autoincrement())
  gameId        Int
  teamId        Int
  personId      Int
  isSub         Boolean         @default(false)
  shotsAgainst  Int?
  saves         Int?
  goalsAgainst  Int             @default(0)
  minutesPlayed Float?
  decision      GoalieDecision?

  game          Game            @relation(fields: [gameId], references: [id])
  team          Team            @relation(fields: [teamId], references: [id])
  person        Person          @relation(fields: [personId], references: [id])

  @@unique([gameId, teamId, personId])
}

model HistoricSeasonStat {
  id           Int       @id @default(autoincrement())
  seasonId     Int
  divisionId   Int?
  teamId       Int?
  personId     Int
  gameType     GameType  @default(REGULAR_SEASON)
  isGoalie     Boolean   @default(false)
  gamesPlayed  Int?
  goals        Int?
  assists      Int?
  points       Int?
  pim          Float?
  wins         Int?
  losses       Int?
  ties         Int?
  goalsAgainst Int?
  saves        Int?
  shutouts     Int?
  sourceFile   String?   // Tracks which Excel/CSV file this row came from

  season       Season    @relation(fields: [seasonId], references: [id])
  division     Division? @relation(fields: [divisionId], references: [id])
  team         Team?     @relation(fields: [teamId], references: [id])
  person       Person    @relation(fields: [personId], references: [id])

  @@index([seasonId, personId])
}
````

## File: src/prisma/db.ts
````typescript
import 'dotenv/config';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from './contract.d.js';
import contractJson from './contract.json' with { type: 'json' };

export const contract = contractFromJson<Contract>(contractJson);

export const db = postgres({
  contract,
  url: process.env['DATABASE_URL']!,
});
````

## File: .gitattributes
````
src/prisma/contract.json linguist-generated
src/prisma/contract.d.ts linguist-generated
src/prisma/ops.json linguist-generated
src/prisma/migration.json linguist-generated
migrations/snapshots/**/contract.json linguist-generated
migrations/snapshots/**/contract.d.ts linguist-generated
````

## File: AGENTS.md
````markdown
<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
````

## File: eslint.config.mjs
````javascript
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
````

## File: next.config.ts
````typescript
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
````

## File: prisma-8.md
````markdown
# Welcome to Prisma ORM!

Prisma ORM lets you query your database in simple, easy-to-read TypeScript. Define what your data looks like, and Prisma ORM gives you a fully typed client — with autocomplete for every table, column, and relation.

This project is set up for PostgreSQL. Prisma ORM also supports other databases.

## Requirements

- **PostgreSQL 15 or newer.** Older servers are not supported. Run `SELECT version()` against your server to verify.
- The CLI never connects to your database without explicit consent. Pass `--probe-db` to `npx prisma orm init` if you want `init` to verify the server version itself.

## Your data contract

Your data contract is the heart of your application. It lives at [`src/prisma/contract.prisma`](src/prisma/contract.prisma) and describes your models:

```prisma
model User {
  id       Int     @id @default(autoincrement())
  email    String  @unique
  username String?
  name     String?
}
```

Every model you define in your contract can be queried from your app. Your editor will autocomplete the query methods and show you what type each model field is:

```typescript
import { db } from './src/prisma/db';

const user = await db.orm.public.User
  .where({ email: 'alice@example.com' })
  .first();

// Your editor will show the type of user as
// { id: number; email: string; username: string | null; name: string | null; createdAt: Date; posts: Post[] } | null
```

Your contract has two companion files in the same directory:

- **`contract.json`** — this tells your application what models exist, just like `package-lock.json` tells your package manager what dependencies your project has
- **`contract.d.ts`** — this powers autocomplete and type checking in your editor

Commit both files to git. When you change your contract, run `npx prisma contract emit` to update them.

If you use a framework like Next.js or Vite, the Prisma ORM plugin will do this for you automatically.

## Configuration

[`prisma.config.ts`](prisma.config.ts) tells the CLI where your contract lives and how to connect to your database. It loads environment variables from `.env` automatically:

```typescript
import 'dotenv/config';
import { definePrismaConfig } from '@prisma/cli-engine';
import { defineConfig as ormConfig } from '@prisma/orm-postgres/config';

export default definePrismaConfig({
  orm: ormConfig({
    contract: './src/prisma/contract.prisma',
    db: {
      connection: process.env['DATABASE_URL']!,
    },
  }),
});
```

Notice the `DATABASE_URL` above? It's defined in your [`.env`](./.env) file:

```env
DATABASE_URL="postgresql://user:password@localhost:5432/mydb"
```

You can customize how your environment variables are loaded by changing or removing the `import 'dotenv/config'` line.

## Quick reference

### Commands

```bash
npx prisma contract emit       # Update contract.json and contract.d.ts
npx prisma db init             # Create tables in the database
npx prisma migration status    # Show migration status
```

### Files

| File | Purpose |
|---|---|
| [`src/prisma/contract.prisma`](src/prisma/contract.prisma) | Your data contract — define your models here |
| [`prisma.config.ts`](prisma.config.ts) | CLI configuration |
| [`src/prisma/db.ts`](src/prisma/db.ts) | Database client — `import { db } from './src/prisma/db'` |
| `src/prisma/contract.json` | Compiled contract (generated) |
| `src/prisma/contract.d.ts` | Contract types (generated) |

### Workflow

1. Edit [`src/prisma/contract.prisma`](src/prisma/contract.prisma) to add or change models.
2. Run `npx prisma contract emit` to regenerate the contract.
3. Query your models — your IDE will autocomplete everything.

## Monorepo notes (pnpm workspaces)

If this project lives inside a pnpm workspace, a few things are worth knowing:

- **Catalogs.** When the workspace's `pnpm-workspace.yaml` defines a `catalogs` entry for `prisma` or `@prisma/orm-postgres`, pnpm uses the catalog version everywhere — `init` does too. If you wanted the published `latest` instead, update or remove the catalog entry, then re-run `pnpm install`.
- **`pnpm dlx`.** `pnpm dlx prisma@latest orm init …` works in any directory. Inside a workspace, pnpm still resolves dependencies through the workspace's catalog/overrides rather than the registry; expect the installed Prisma ORM packages to reflect the workspace's catalog rather than `latest`.
````

## File: repomix.config.json
````json
{
  "ignore": {
    "customPatterns": [
      ".agents/**",
      ".claude/**",
      ".cursor/**",
      ".devin/**",
      "migrations/snapshots/**",
      "src/prisma/contract.json",
      "src/prisma/contract.d.ts",
      "public/**"
    ]
  }
}
````

## File: scripts/importers/import-historic-schedule.ts
````typescript
// scripts/importers/import-historic-schedule.ts
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { db } from '../../src/prisma/db';

interface CsvRow {
  season: string;
  isPractice: string;
  date: string;
  visitorTeam: string;
  visitorGoals: string;
  homeTeam: string;
  homeGoals: string;
  location: string;
  scheduledTime: string;
  boxScoreUrl: string;
}

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

function cleanTeamName(raw: string): string {
  return raw
    .replace(/\s*\(\d+-\d+-\d+\)\s*$/, '') // strip trailing (W-L-T)
    .replace(/^the\s+/i, '')               // strip leading "The "
    .trim();
}

function parseCentralDateTime(
  seasonStr: string,
  dateStr: string,
  timeStr: string
): Date | null {
  // seasonStr: "2017-18" -> startYear = 2017
  const seasonMatch = seasonStr.match(/^(\d{4})-/);
  if (!seasonMatch) return null;
  const startYear = Number.parseInt(seasonMatch[1], 10);

  // dateStr: "Sun Oct  1" -> month = "oct", day = 1
  const dateMatch = dateStr.trim().match(/^[A-Za-z]+\s+([A-Za-z]{3})\s+(\d{1,2})$/);
  if (!dateMatch) return null;

  const monthIdx = MONTHS[dateMatch[1].toLowerCase()];
  const day = Number.parseInt(dateMatch[2], 10);
  if (monthIdx === undefined || Number.isNaN(day)) return null;

  // Aug–Dec = first year of season, Jan–Jul = second year
  const year = monthIdx >= 7 ? startYear : startYear + 1;

  // Default to 11:59 PM Central if no valid clock time is present
  let hour24 = 23;
  let minute = 59;
  let tzOffset = monthIdx >= 2 && monthIdx <= 10 ? '-05:00' : '-06:00'; // rough CDT/CST fallback

  const timeMatch = timeStr
    .trim()
    .match(/^(\d{1,2}):(\d{2})\s*(AM|PM)(?:\s*(CST|CDT))?$/i);

  if (timeMatch) {
    let h = Number.parseInt(timeMatch[1], 10);
    minute = Number.parseInt(timeMatch[2], 10);
    const ampm = timeMatch[3].toUpperCase();
    const tz = timeMatch[4]?.toUpperCase();

    if (ampm === 'PM' && h !== 12) h += 12;
    if (ampm === 'AM' && h === 12) h = 0;
    hour24 = h;

    if (tz === 'CST') tzOffset = '-06:00';
    else if (tz === 'CDT') tzOffset = '-05:00';
  }

  const mm = String(monthIdx + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour24).padStart(2, '0');
  const min = String(minute).padStart(2, '0');

  return new Date(`${year}-${mm}-${dd}T${hh}:${min}:00${tzOffset}`);
}

function parseUrlIds(url: string): { gameId: string | null; subseasonId: string | null } {
  const gameMatch = url.match(/\/game\/show\/(\d+)/);
  const subseasonMatch = url.match(/subseason=(\d+)/);
  return {
    gameId: gameMatch ? gameMatch[1] : null,
    subseasonId: subseasonMatch ? subseasonMatch[1] : null,
  };
}

function parseScore(val: string): number | null {
  const trimmed = val.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return Number.parseInt(trimmed, 10);
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const fileArgIdx = args.indexOf('--file');
  const csvPath =
    fileArgIdx !== -1 && args[fileArgIdx + 1]
      ? args[fileArgIdx + 1]
      : path.resolve(process.cwd(), 'data/_Combined.csv');

  if (!fs.existsSync(csvPath)) {
    console.error(`CSV file not found: ${csvPath}`);
    process.exit(1);
  }

  const rawCsv = fs.readFileSync(csvPath, 'utf-8');
  const rawRecords = parse(rawCsv, {
    from_line: 2, // Skip the "0,1,2,3,4,5,6,7,8,9" header row
    relax_column_count: true,
    skip_empty_lines: true,
  }) as string[][];

  const rows: CsvRow[] = rawRecords.map((r) => ({
    season: (r[0] ?? '').trim(),
    isPractice: (r[1] ?? '').trim(),
    date: (r[2] ?? '').trim(),
    visitorTeam: (r[3] ?? '').trim(),
    visitorGoals: (r[4] ?? '').trim(),
    homeTeam: (r[5] ?? '').trim(),
    homeGoals: (r[6] ?? '').trim(),
    location: (r[7] ?? '').trim(),
    scheduledTime: (r[8] ?? '').trim(),
    boxScoreUrl: (r[9] ?? '').trim(),
  }));

  console.log(`Loaded ${rows.length} rows from ${csvPath}`);
  if (dryRun) {
    console.log('--- DRY RUN MODE (no database writes) ---');
  }

  const seasonCache = new Map<string, number>(); // externalSeasonId -> db Season.id
  const teamCache = new Map<string, number>(); // `${seasonId}:${teamName}` -> db Team.id

  const stats = {
    seasonsCreated: 0,
    teamsCreated: 0,
    gamesCreated: 0,
    gamesSkippedExisting: 0,
    practices: 0,
    cancelled: 0,
    finalRegular: 0,
  };

  for (const row of rows) {
    const { gameId, subseasonId } = parseUrlIds(row.boxScoreUrl);
    if (!gameId || !subseasonId) {
      console.warn(`Skipping row with unparseable URL: ${row.boxScoreUrl}`);
      continue;
    }

    const externalSeasonId = `dmyha-${subseasonId}`;
    const externalGameId = `dmyha-${gameId}`;
    const visitorName = cleanTeamName(row.visitorTeam);
    const homeName = cleanTeamName(row.homeTeam);

    const isPractice = /^y(es)?$/i.test(row.isPractice);
    const isPostponed = /postponed/i.test(row.scheduledTime);
    const visitorScore = parseScore(row.visitorGoals);
    const homeScore = parseScore(row.homeGoals);
    const hasScore = visitorScore !== null && homeScore !== null;

    const gameType = isPractice ? 'PRACTICE' : 'REGULAR_SEASON';
    let status: 'FINAL' | 'CANCELLED' = 'FINAL';
    let statusNotes: string | null = null;

    if (isPostponed) {
      status = 'CANCELLED';
      statusNotes = 'Postponed (COVID)';
      stats.cancelled++;
    } else if (!hasScore && !isPractice) {
      status = 'CANCELLED';
      statusNotes = 'No score recorded';
      stats.cancelled++;
    } else if (isPractice) {
      status = 'FINAL';
      stats.practices++;
    } else {
      status = 'FINAL';
      stats.finalRegular++;
    }

    const scheduledAt = parseCentralDateTime(row.season, row.date, row.scheduledTime);
    const location = row.location || null;

    if (dryRun) {
      if (!seasonCache.has(externalSeasonId)) {
        seasonCache.set(externalSeasonId, seasonCache.size + 1);
        stats.seasonsCreated++;
      }
      const fakeSeasonId = seasonCache.get(externalSeasonId)!;
      for (const name of [visitorName, homeName]) {
        const key = `${fakeSeasonId}:${name}`;
        if (!teamCache.has(key)) {
          teamCache.set(key, teamCache.size + 1);
          stats.teamsCreated++;
        }
      }
      stats.gamesCreated++;
      continue;
    }

    // 1. Upsert Season
    let seasonId = seasonCache.get(externalSeasonId);
    if (!seasonId) {
      const existingSeason = await db.orm.public.Season.where({
        externalGameSheetId: externalSeasonId,
      }).first();

      if (existingSeason) {
        seasonId = existingSeason.id;
      } else {
        const created = await db.orm.public.Season.create({
          name: `${row.season} CIDL Winter`,
          externalGameSheetId: externalSeasonId,
        });
        seasonId = created.id;
        stats.seasonsCreated++;
      }
      seasonCache.set(externalSeasonId, seasonId);
    }

    // 2. Upsert Visitor & Home Teams (divisionId left null)
    const getOrCreateTeam = async (teamName: string): Promise<number> => {
      const key = `${seasonId}:${teamName}`;
      const cached = teamCache.get(key);
      if (cached) return cached;

      const existing = await db.orm.public.Team.where({
        seasonId: seasonId!,
        name: teamName,
      }).first();

      if (existing) {
        teamCache.set(key, existing.id);
        return existing.id;
      }

      const created = await db.orm.public.Team.create({
        seasonId: seasonId!,
        divisionId: null,
        name: teamName,
      });
      teamCache.set(key, created.id);
      stats.teamsCreated++;
      return created.id;
    };

    const awayTeamId = await getOrCreateTeam(visitorName);
    const homeTeamId = await getOrCreateTeam(homeName);

    // 3. Idempotent Game Insert
    const existingGame = await db.orm.public.Game.where({
      externalGameSheetId: externalGameId,
    }).first();

    if (existingGame) {
      stats.gamesSkippedExisting++;
      continue;
    }

    await db.orm.public.Game.create({
      seasonId,
      externalGameSheetId: externalGameId,
      scheduledAt,
      location,
      gameType,
      status,
      statusNotes,
      awayTeamId,
      homeTeamId,
      awayScore: visitorScore,
      homeScore: homeScore,
    });
    stats.gamesCreated++;
  }

  console.log('\nImport Summary:');
  console.table(stats);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Import failed:', err);
    process.exit(1);
  });
````

## File: src/app/games/[id]/page.tsx
````typescript
// src/app/games/[id]/page.tsx
import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import {
  getGameBoxScore,
  type BoxScoreGoalie,
  type BoxScoreSkater,
} from '@/lib/games';

export default function GameBoxScorePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading box score...</div>
        </main>
      }
    >
      <BoxScoreContent params={params} />
    </Suspense>
  );
}

function formatPeriod(p: number): string {
  if (p === 1) return '1st';
  if (p === 2) return '2nd';
  if (p === 3) return '3rd';
  if (p === 4) return 'OT';
  if (p === 5) return 'SO';
  return `P${p}`;
}

function SkaterTable({
  teamName,
  skaters,
}: {
  teamName: string;
  skaters: BoxScoreSkater[];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
      <div className="border-b border-slate-800 bg-slate-900 px-4 py-3">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
          {teamName} — Skaters
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2.5">#</th>
              <th className="px-3 py-2.5">Player</th>
              <th className="px-2.5 py-2.5 text-right">G</th>
              <th className="px-2.5 py-2.5 text-right">A</th>
              <th className="px-2.5 py-2.5 text-right font-bold text-white">PTS</th>
              <th className="px-3 py-2.5 text-right">PIM</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {skaters.map((s) => (
              <tr key={s.id} className="hover:bg-slate-800/40">
                <td className="px-3 py-2 text-slate-500">{s.jerseyNumber ?? '—'}</td>
                <td className="px-3 py-2 font-medium text-white">
                  <Link
                    className="hover:text-sky-400 transition-colors"
                    href={`/players/${s.personId}`}
                  >
                    {s.name}
                  </Link>
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">{s.goals}</td>
                <td className="px-2.5 py-2 text-right text-slate-300">{s.assists}</td>
                <td className="px-2.5 py-2 text-right font-bold text-sky-400">
                  {s.points}
                </td>
                <td className="px-3 py-2 text-right text-slate-300">{s.pim}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GoalieTable({
  teamName,
  goalies,
}: {
  teamName: string;
  goalies: BoxScoreGoalie[];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
      <div className="border-b border-slate-800 bg-slate-900 px-4 py-3">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-emerald-300">
          {teamName} — Goalies
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2.5">Goalie</th>
              <th className="px-2.5 py-2.5 text-right">DEC</th>
              <th className="px-2.5 py-2.5 text-right">MIN</th>
              <th className="px-2.5 py-2.5 text-right">SA</th>
              <th className="px-2.5 py-2.5 text-right">SV</th>
              <th className="px-2.5 py-2.5 text-right">GA</th>
              <th className="px-3 py-2.5 text-right">SV%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {goalies.map((g) => (
              <tr key={g.id} className="hover:bg-slate-800/40">
                <td className="px-3 py-2 font-medium text-white">
                  <Link
                    className="hover:text-sky-400 transition-colors"
                    href={`/players/${g.personId}`}
                  >
                    {g.name}
                  </Link>
                  {g.isSub && (
                    <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                      Sub
                    </span>
                  )}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.decision ?? '—'}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.minutesPlayed !== null ? g.minutesPlayed.toFixed(0) : '—'}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.shotsAgainst ?? '—'}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.saves ?? '—'}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.goalsAgainst}
                </td>
                <td className="px-3 py-2 text-right font-bold text-emerald-400">
                  {g.svPct !== null ? g.svPct.toFixed(3) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function BoxScoreContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const gameId = Number.parseInt(id, 10);
  if (Number.isNaN(gameId)) notFound();

  const game = await getGameBoxScore(gameId);
  if (!game) notFound();

  const formattedDate = game.scheduledAt
    ? new Date(game.scheduledAt).toLocaleString('en-US', {
        timeZone: 'America/Chicago',
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : 'Date TBD';

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Top Nav + Scoreboard */}
        <header className="space-y-6">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-widest">
            <Link href="/schedule" className="text-sky-400 hover:text-sky-300">
              ← Back to Schedule
            </Link>
            <span className="text-slate-400">
              {game.seasonName} • {game.divisionName}
            </span>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
            <div className="grid grid-cols-3 items-center gap-4 text-center">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Visitor
                </p>
                <h1 className="mt-1 text-xl font-bold text-white sm:text-2xl">
                  <Link href={`/teams/${game.awayTeam.id}`}>
                    {game.awayTeam.name}
                  </Link>
                </h1>
              </div>

              <div>
                <div className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
                  <span>{game.awayTeam.score ?? 0}</span>
                  <span className="mx-3 text-slate-600">-</span>
                  <span>{game.homeTeam.score ?? 0}</span>
                </div>
                <span className="mt-2 inline-block rounded-full bg-slate-800 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
                  {game.status}
                </span>
              </div>

              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Home
                </p>
                <h1 className="mt-1 text-xl font-bold text-white sm:text-2xl">
                  <Link href={`/teams/${game.homeTeam.id}`}>
                    {game.homeTeam.name}
                  </Link>
                </h1>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 border-t border-slate-800 pt-4 text-xs text-slate-400">
              <span>{formattedDate}</span>
              {game.location && <span>{game.location}</span>}
              {game.officials.length > 0 && (
                <span>
                  Officials: {game.officials.map((o) => o.name).join(', ')}
                </span>
              )}
            </div>
          </div>
        </header>

        {/* Scoring Summary */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Scoring Summary</h2>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            {game.goals.length === 0 ? (
              <p className="p-4 text-sm text-slate-400">No goals recorded.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Per</th>
                      <th className="px-3 py-2.5">Time</th>
                      <th className="px-4 py-2.5">Team</th>
                      <th className="px-4 py-2.5">Goal</th>
                      <th className="px-4 py-2.5">Assists</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {game.goals.map((g) => (
                      <tr key={g.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 text-slate-400">
                          {formatPeriod(g.period)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-300">
                          {g.timeInPeriod}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{g.teamName}</td>
                        <td className="px-4 py-2.5 font-medium text-white">
                          {g.scorerName}
                          {g.flags.map((flag) => (
                            <span
                              key={flag}
                              className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300"
                            >
                              {flag}
                            </span>
                          ))}
                        </td>
                        <td className="px-4 py-2.5 text-slate-400">
                          {[g.assist1Name, g.assist2Name]
                            .filter(Boolean)
                            .join(', ') || 'Unassisted'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* Penalty Summary */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Penalty Summary</h2>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            {game.penalties.length === 0 ? (
              <p className="p-4 text-sm text-slate-400">No penalties recorded.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Per</th>
                      <th className="px-3 py-2.5">Time</th>
                      <th className="px-4 py-2.5">Team</th>
                      <th className="px-4 py-2.5">Player</th>
                      <th className="px-4 py-2.5">Infraction</th>
                      <th className="px-4 py-2.5 text-right">Min</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {game.penalties.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 text-slate-400">
                          {formatPeriod(p.period)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-300">
                          {p.timeInPeriod}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{p.teamName}</td>
                        <td className="px-4 py-2.5 font-medium text-white">
                          {p.playerName}
                          {p.servedByName && (
                            <span className="ml-1.5 text-xs text-slate-400">
                              (served by {p.servedByName})
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{p.infraction}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-300">
                          {p.durationMinutes}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* Skater Stats (Side-by-Side on Desktop) */}
        <section className="grid gap-6 lg:grid-cols-2">
          <SkaterTable teamName={game.awayTeam.name} skaters={game.awaySkaters} />
          <SkaterTable teamName={game.homeTeam.name} skaters={game.homeSkaters} />
        </section>

        {/* Goalie Stats (Side-by-Side on Desktop) */}
        <section className="grid gap-6 lg:grid-cols-2">
          <GoalieTable teamName={game.awayTeam.name} goalies={game.awayGoalies} />
          <GoalieTable teamName={game.homeTeam.name} goalies={game.homeGoalies} />
        </section>
      </div>
    </main>
  );
}
````

## File: src/components/HistoricSeasonStandingsTable.tsx
````typescript
'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { SingleSeasonTeamStanding } from '@/lib/historic';

type SortDir = 'asc' | 'desc';
type SortKey =
  | 'teamName'
  | 'seasonLabel'
  | 'gp'
  | 'w'
  | 'l'
  | 't'
  | 'winPct'
  | 'pts'
  | 'ptsPct'
  | 'gf'
  | 'ga'
  | 'gfPerGame'
  | 'gaPerGame'
  | 'diff'
  | 'pim';

function compareDefault(
  a: SingleSeasonTeamStanding,
  b: SingleSeasonTeamStanding
): number {
  return (
    b.pts - a.pts ||
    b.w - a.w ||
    b.gf - a.gf ||
    a.teamName.localeCompare(b.teamName)
  );
}

export default function HistoricSeasonStandingsTable({
  seasonStandings,
}: {
  seasonStandings: SingleSeasonTeamStanding[];
}) {
  const [showCurrentTeams, setShowCurrentTeams] = useState<boolean>(true);
const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({
  key: 'winPct',
  dir: 'desc',
});

  function handleSort(key: SortKey, defaultDir: SortDir = 'desc') {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: defaultDir }
    );
  }

  const displayed = useMemo(() => {
    const filtered = showCurrentTeams
      ? seasonStandings
      : seasonStandings.filter((row) => !row.isCurrentSeason);

    return [...filtered].sort((a, b) => {
      const valA = a[sort.key];
      const valB = b[sort.key];

      let primary = 0;
      if (typeof valA === 'string' && typeof valB === 'string') {
        primary = valA.localeCompare(valB);
      } else {
        primary = Number(valA) - Number(valB);
      }

      if (primary !== 0) return sort.dir === 'asc' ? primary : -primary;
      return compareDefault(a, b);
    });
  }, [seasonStandings, showCurrentTeams, sort]);

  const thClass = (key: SortKey, align: 'left' | 'right' = 'right') =>
    `select-none cursor-pointer transition-colors hover:text-white ${
      align === 'right' ? 'text-right' : 'text-left'
    } ${sort.key === key ? 'text-sky-400' : ''}`;

  const arrow = (key: SortKey) =>
    sort.key === key ? (
      <span className="ml-1 text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>
    ) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-400">
          Showing {displayed.length} team season{displayed.length === 1 ? '' : 's'}
        </p>

        <label className="inline-flex cursor-pointer items-center gap-2.5 select-none rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-sm font-medium text-slate-200 hover:border-slate-700">
          <input
            type="checkbox"
            checked={showCurrentTeams}
            onChange={(e) => setShowCurrentTeams(e.target.checked)}
            className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-sky-500 focus:ring-sky-500"
          />
          <span>Show Current Teams (26-27)</span>
        </label>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">#</th>
                <th
                  className={`px-4 py-3 ${thClass('teamName', 'left')}`}
                  onClick={() => handleSort('teamName', 'asc')}
                >
                  Team{arrow('teamName')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('seasonLabel', 'left')}`}
                  onClick={() => handleSort('seasonLabel', 'desc')}
                >
                  Season{arrow('seasonLabel')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gp')}`}
                  onClick={() => handleSort('gp')}
                >
                  GP{arrow('gp')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('w')}`}
                  onClick={() => handleSort('w')}
                >
                  W{arrow('w')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('l')}`}
                  onClick={() => handleSort('l')}
                >
                  L{arrow('l')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('t')}`}
                  onClick={() => handleSort('t')}
                >
                  T{arrow('t')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('winPct')}`}
                  onClick={() => handleSort('winPct')}
                >
                  WIN%{arrow('winPct')}
                </th>
                <th
                  className={`px-3 py-3 font-bold text-white ${thClass('pts')}`}
                  onClick={() => handleSort('pts')}
                >
                  PTS{arrow('pts')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('ptsPct')}`}
                  onClick={() => handleSort('ptsPct')}
                >
                  PTS%{arrow('ptsPct')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gf')}`}
                  onClick={() => handleSort('gf')}
                >
                  GF{arrow('gf')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('ga')}`}
                  onClick={() => handleSort('ga', 'asc')}
                >
                  GA{arrow('ga')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gfPerGame')}`}
                  onClick={() => handleSort('gfPerGame')}
                >
                  GF/G{arrow('gfPerGame')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gaPerGame')}`}
                  onClick={() => handleSort('gaPerGame', 'asc')}
                >
                  GA/G{arrow('gaPerGame')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('diff')}`}
                  onClick={() => handleSort('diff')}
                >
                  DIFF{arrow('diff')}
                </th>
                <th
                  className={`px-4 py-3 ${thClass('pim')}`}
                  onClick={() => handleSort('pim')}
                >
                  PIM{arrow('pim')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {displayed.map((team, idx) => (
                <tr
                  key={team.teamId}
                  className={`transition-colors ${
                    team.isCurrentSeason
                      ? 'bg-sky-500/10 hover:bg-sky-500/20'
                      : 'hover:bg-slate-800/40'
                  }`}
                >
                  <td
                    className={`px-4 py-2.5 ${
                      team.isCurrentSeason
                        ? 'border-l-2 border-sky-400 text-sky-300 font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    {idx + 1}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-white">
                    <Link
                      href={`/teams/${team.teamId}`}
                      className="hover:text-sky-400 transition-colors"
                    >
                      {team.teamName}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${
                        team.isCurrentSeason
                          ? 'bg-sky-500/20 text-sky-300 ring-1 ring-inset ring-sky-500/40'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {team.seasonLabel}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gp}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.w}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.l}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.t}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.winPct.toFixed(3)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold text-sky-400">
                    {team.pts}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.ptsPct.toFixed(3)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gf}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.ga}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gfPerGame.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gaPerGame.toFixed(2)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-medium ${
                      team.diff > 0
                        ? 'text-emerald-400'
                        : team.diff < 0
                        ? 'text-rose-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {team.diff > 0 ? `+${team.diff}` : team.diff}
                  </td>
                  <td className="px-4 py-2.5 text-right text-slate-300">
                    {team.pim}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
````

## File: src/components/TopNav.tsx
````typescript
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV_ITEMS = [
  { href: '/', label: 'Standings & Leaders', match: (p: string) => p === '/' },
  {
    href: '/schedule',
    label: 'Schedule',
    match: (p: string) => p.startsWith('/schedule') || p.startsWith('/games'),
  },
  {
    href: '/historic',
    label: 'Historic',
    match: (p: string) => p.startsWith('/historic'),
  },
];

export default function TopNav() {
  const pathname = usePathname();

  return (
    <nav className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-8">
        <Link
          href="/"
          className="flex items-center gap-2 text-sm font-bold tracking-tight text-white hover:text-sky-400 transition-colors"
        >
          <span className="inline-block h-2 w-2 rounded-full bg-sky-400" />
          DMAHockey Stats Hub
        </Link>

        <div className="flex items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const isActive = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-slate-800 text-sky-400'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
````

## File: prisma.config.ts
````typescript
import 'dotenv/config';
import { definePrismaConfig } from '@prisma/cli-engine';
import { defineConfig as ormConfig } from '@prisma/orm-postgres/config';

export default definePrismaConfig({
  orm: ormConfig({
    contract: "./src/prisma/contract.prisma",
    db: {
      connection: process.env['DATABASE_URL']!,
    },
  }),
});
````

## File: tsconfig.json
````json
{
  "compilerOptions": {
    "target": "ES2017",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "react-jsx",
    "incremental": true,
    "plugins": [
      {
        "name": "next"
      }
    ],
    "paths": {
      "@/*": ["./src/*"]
    },
    "types": [
      "node"
    ]
  },
  "include": [
    "next-env.d.ts",
    "**/*.ts",
    "**/*.tsx",
    ".next/types/**/*.ts",
    ".next/dev/types/**/*.ts",
    "**/*.mts"
  ],
  "exclude": ["node_modules"]
}
````

## File: docs/todo.md
````markdown
## Stage 1 - Current Season Stat Tracking Website
- [x] Current CIDL Season Historic (current/live)
    - [x] Scrape Schedule
    - [x] Store Schedule in Neon
    - [x] Scrape GameSheets
    - [x] Store People in Neon
    - [x] Store Player Stats in Neon
    - [x] Store Goalie Stats in Neon
    - [x] Store ref/statkeepers in Neon
    - [x] Validate data matches Crossbar to DMAHockey Hub
- [ ] Current CIDL Season Incremental (current/live)
    - [ ] Scrape new Game Data
    - [ ] Verify Crossbar Games match DMAHockey historic
    - [ ] Upload incremental Game Data
    - [ ] Scrape new Game Sheets
    - [ ] Verify Crossbar Player Stats match DMAHockey historic
    - [ ] Upload incremental Player/Goalie/ref/statkeepers Stats
    - [ ] Verify Crossbar Player Aggregations match DMAHockey
- [ ] Current CIDL Season Website UI
    - [x] Build website framework/CSS/Look and feel
    - [ ] Add schedule page
    - [ ] Show upcoming games on website
    - [ ] Show previous week's game results on website
    - [x] Add division standings page
    - [x] Build player stat aggregation page
    - [x] Build goalie stat aggregation page
    - [ ] Build dynamic team pages for rosters/schedule/etc.
      
## Stage 1.5 - Weekly Updates Email
- [ ] CIDL Hockey Reference-type Weekly Email
    - [ ] Finalize default stats to track
    - [ ] Create email template
    - [ ] Website updates blurb for what's new regarding additional stats
    - [ ] Create list of "Stat of the Week" candidates
    - [ ] Create list of "Milestone" candidates
    - [ ] Generate prototype email to share with board/captains for buy-in
    - [ ] Coordinate Person/Player headshots
      
## Stage 2 - Historic Data Load
- [ ] 2025-26 CIDL Season
    - [ ] Acquire Schedule
    - [ ] Acquire Game data
    - [ ] Acquire Player data
    - [ ] Acquire Goalie data
    - [ ] Validate data completeness (full season, playoffs)
    - [ ] Load Schedule
    - [ ] Load Game data
    - [ ] Load Player data
    - [ ] Load Goalie data
    - [ ] Ensure person/player matching
    - [ ] Validate aggregations are accurate
- [ ] 2024-25 CIDL Season
- [ ] 2023-24 CIDL Season
- [ ] 2022-23 CIDL Season
- [ ] 2021-22 CIDL Season
- [ ] 2020-21 CIDL Season
- [ ] 2019-20 CIDL Season
- [ ] 2018-19 CIDL Season
- [ ] 2017-18 CIDL Season
      
## Stage 3 - Show Historic
- [ ] Ensure person/player matching across seasons
- [ ] Photos for person (showing latest if multiple seasons)
- [ ] Build Historic Team Page
    - [ ] First season
    - [ ] All-Time Record
    - [ ] Championships
    - [ ] All-Time Franchise Leaders
    - [ ] Captains
    - [ ] Jerseys/Logos
- [ ] Build Person page that pulls in all data
    - [ ] Career Stats
    - [ ] Stat breakdown by season (team)
    - [ ] Championships
- [ ] Trophy Room by Season and Division
    - [ ] League Champion
    - [ ] Best Regular Season Record
    - [ ] Top n in Goals/Assists/Points
    - [ ] Top n in GAA
````

## File: src/app/historic/page.tsx
````typescript
// src/app/historic/page.tsx
import { Suspense } from 'react';
import { connection } from 'next/server';
import { getAllTimeStandings } from '@/lib/historic';
import HistoricTabs from '@/components/HistoricTabs';

export default function HistoricPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading historic standings...</div>
        </main>
      }
    >
      <HistoricContent />
    </Suspense>
  );
}

async function HistoricContent() {
  await connection();
  const { totalSeasons, totalGames, standings, seasonStandings } =
    await getAllTimeStandings();

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <header className="border-b border-slate-800 pb-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
            CIDL Hockey Stats Hub
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
            Historic League Data
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            All-time and single-season team records across {totalSeasons} seasons
            and {totalGames} completed games (including the current season).
          </p>
        </header>

        <HistoricTabs
          standings={standings}
          seasonStandings={seasonStandings}
        />
      </div>
    </main>
  );
}
````

## File: src/components/HistoricStandingsTable.tsx
````typescript
'use client';

import { useMemo, useState } from 'react';
import type { AllTimeTeamStanding } from '@/lib/historic';

type SortDir = 'asc' | 'desc';
type SortKey =
  | 'teamName'
  | 'seasonsPlayed'
  | 'gp'
  | 'w'
  | 'l'
  | 't'
  | 'winPct'
  | 'pts'
  | 'ptsPct'
  | 'gf'
  | 'ga'
  | 'gfPerGame'
  | 'gaPerGame'
  | 'diff'
  | 'pim';

function compareDefault(a: AllTimeTeamStanding, b: AllTimeTeamStanding): number {
  return (
    b.pts - a.pts ||
    b.w - a.w ||
    b.gf - a.gf ||
    a.teamName.localeCompare(b.teamName)
  );
}

export default function HistoricStandingsTable({
  standings,
}: {
  standings: AllTimeTeamStanding[];
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({
    key: 'pts',
    dir: 'desc',
  });

  function handleSort(key: SortKey, defaultDir: SortDir = 'desc') {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: defaultDir }
    );
  }

  const sorted = useMemo(() => {
    return [...standings].sort((a, b) => {
      const valA = a[sort.key];
      const valB = b[sort.key];

      let primary = 0;
      if (typeof valA === 'string' && typeof valB === 'string') {
        primary = valA.localeCompare(valB);
      } else {
        primary = Number(valA) - Number(valB);
      }

      if (primary !== 0) return sort.dir === 'asc' ? primary : -primary;
      return compareDefault(a, b);
    });
  }, [standings, sort]);

  const thClass = (key: SortKey, align: 'left' | 'right' = 'right') =>
    `select-none cursor-pointer transition-colors hover:text-white ${
      align === 'right' ? 'text-right' : 'text-left'
    } ${sort.key === key ? 'text-sky-400' : ''}`;

  const arrow = (key: SortKey) =>
    sort.key === key ? (
      <span className="ml-1 text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>
    ) : null;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm text-slate-400">
        <span className="inline-block h-3 w-3 rounded-sm border-l-2 border-sky-400 bg-sky-500/20" />
        <span>Highlighted rows indicate active teams (2026-27 season).</span>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">#</th>
                <th
                  className={`px-4 py-3 ${thClass('teamName', 'left')}`}
                  onClick={() => handleSort('teamName', 'asc')}
                >
                  Team{arrow('teamName')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('seasonsPlayed')}`}
                  onClick={() => handleSort('seasonsPlayed')}
                >
                  Seasons{arrow('seasonsPlayed')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gp')}`}
                  onClick={() => handleSort('gp')}
                >
                  GP{arrow('gp')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('w')}`}
                  onClick={() => handleSort('w')}
                >
                  W{arrow('w')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('l')}`}
                  onClick={() => handleSort('l')}
                >
                  L{arrow('l')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('t')}`}
                  onClick={() => handleSort('t')}
                >
                  T{arrow('t')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('winPct')}`}
                  onClick={() => handleSort('winPct')}
                >
                  WIN%{arrow('winPct')}
                </th>
                <th
                  className={`px-3 py-3 font-bold text-white ${thClass('pts')}`}
                  onClick={() => handleSort('pts')}
                >
                  PTS{arrow('pts')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('ptsPct')}`}
                  onClick={() => handleSort('ptsPct')}
                >
                  PTS%{arrow('ptsPct')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gf')}`}
                  onClick={() => handleSort('gf')}
                >
                  GF{arrow('gf')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('ga')}`}
                  onClick={() => handleSort('ga', 'asc')}
                >
                  GA{arrow('ga')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gfPerGame')}`}
                  onClick={() => handleSort('gfPerGame')}
                >
                  GF/G{arrow('gfPerGame')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gaPerGame')}`}
                  onClick={() => handleSort('gaPerGame', 'asc')}
                >
                  GA/G{arrow('gaPerGame')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('diff')}`}
                  onClick={() => handleSort('diff')}
                >
                  DIFF{arrow('diff')}
                </th>
                <th
                  className={`px-4 py-3 ${thClass('pim')}`}
                  onClick={() => handleSort('pim')}
                >
                  PIM{arrow('pim')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sorted.map((team, idx) => (
                <tr
                  key={team.teamName}
                  className={`transition-colors ${
                    team.isActive
                      ? 'bg-sky-500/10 hover:bg-sky-500/20'
                      : 'hover:bg-slate-800/40'
                  }`}
                >
                  <td
                    className={`px-4 py-2.5 ${
                      team.isActive
                        ? 'border-l-2 border-sky-400 font-medium text-sky-300'
                        : 'text-slate-500'
                    }`}
                  >
                    {idx + 1}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-white">
                    {team.teamName}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.seasonsPlayed}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gp}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.w}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.l}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.t}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.winPct.toFixed(3)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold text-sky-400">
                    {team.pts}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.ptsPct.toFixed(3)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gf}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.ga}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gfPerGame.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gaPerGame.toFixed(2)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-medium ${
                      team.diff > 0
                        ? 'text-emerald-400'
                        : team.diff < 0
                        ? 'text-rose-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {team.diff > 0 ? `+${team.diff}` : team.diff}
                  </td>
                  <td className="px-4 py-2.5 text-right text-slate-300">
                    {team.pim}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
````

## File: .gitignore
````
# See https://help.github.com/articles/ignoring-files/ for more about ignoring files.

# dependencies
/node_modules
/.pnp
.pnp.*
.yarn/*
!.yarn/patches
!.yarn/plugins
!.yarn/releases
!.yarn/versions

# testing
/coverage

# next.js
/.next/
/out/

# production
/build

# misc
.DS_Store
*.pem

# debug
npm-debug.log*
yarn-debug.log*
yarn-error.log*
.pnpm-debug.log*

# env files (can opt-in for committing if needed)
.env*

# vercel
.vercel

# typescript
*.tsbuildinfo
next-env.d.ts
node_modules/
dist/
.env*
.playwright-profile/
scripts/scraper/schedule-dry-run.json
repomix-output.xml
````

## File: .github/workflows/scrape-gamesheet.yml
````yaml
name: Scrape GameSheet Stats

on:
  schedule:
    # Runs at 06:00 UTC (12:00 AM CST / 1:00 AM CDT) after Sunday games
    - cron: '0 6 * * MON'
  # Allows manual test runs from the GitHub Actions tab
  workflow_dispatch:

jobs:
  scrape:
    runs-on: ubuntu-latest
    timeout-minutes: 15

    steps:
      - name: Checkout repository
        uses: actions/checkout@v6

      - name: Setup Node.js
        uses: actions/setup-node@v6
        with:
          node-version: 'lts/*'
          cache: 'npm'

      - name: Install dependencies
        run: npm ci

      - name: Install Playwright Chromium and OS dependencies
        run: npx playwright install --with-deps chromium

      - name: Scrape schedule and box scores into Neon
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
        run: |
          xvfb-run --auto-servernum npm run scrape:schedule
          xvfb-run --auto-servernum npm run scrape:boxscore
````

## File: src/app/layout.tsx
````typescript
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import TopNav from '@/components/TopNav';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'Des Moines Adult Hockey Stats Hub',
  description: 'Standings, schedule, box scores, and player leaderboards for the CIDL league.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-screen bg-slate-950 text-slate-100 antialiased`}
      >
        <Suspense
          fallback={
            <nav className="sticky top-0 z-40 h-14 border-b border-slate-800 bg-slate-950/90 backdrop-blur" />
          }
        >
          <TopNav />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
````

## File: src/app/page.tsx
````typescript
// src/app/page.tsx
import { Suspense } from 'react';
import { connection } from 'next/server';
import { getLeagueDashboardData } from '@/lib/stats';
import LeagueDashboard from '@/components/LeagueDashboard';

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">
            Loading CIDL standings and leaderboards...
          </div>
        </main>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  await connection();
  const data = await getLeagueDashboardData();
  return <LeagueDashboard {...data} />;
}
````

## File: src/lib/historic.ts
````typescript
// src/lib/historic.ts
import { db } from '@/prisma/db';

const ACTIVE_SEASON_EXTERNAL_ID = '15916';

export interface AllTimeTeamStanding {
  teamName: string;
  isActive: boolean;
  seasonsPlayed: number;    
  gp: number;
  w: number;
  l: number;
  t: number;
  winPct: number;
  pts: number;
  ptsPct: number;
  gf: number;
  ga: number;
  gfPerGame: number;
  gaPerGame: number;
  diff: number;
  pim: number;
}

export interface SingleSeasonTeamStanding {
  teamId: number;
  teamName: string;
  seasonLabel: string; // e.g. "26-27", "19-20"
  seasonName: string;
  isCurrentSeason: boolean;
  gp: number;
  w: number;
  l: number;
  t: number;
  winPct: number;
  pts: number;
  ptsPct: number;
  gf: number;
  ga: number;
  gfPerGame: number;
  gaPerGame: number;
  diff: number;
  pim: number;
}

export interface HistoricData {
  totalSeasons: number;
  totalGames: number;
  standings: AllTimeTeamStanding[];
  seasonStandings: SingleSeasonTeamStanding[];
}

function normalizeKey(name: string): string {
  return name.trim().toLowerCase();
}

function formatShortSeason(seasonName: string): string {
  // Turns "2026-27 CIDL Winter" or "2019-20 CIDL Winter" into "26-27" / "19-20"
  const match = seasonName.match(/\b\d{2}(\d{2}-\d{2})\b/);
  return match ? match[1] : seasonName;
}

export async function getAllTimeStandings(): Promise<HistoricData> {
  const [seasons, teams, allFinalGames, allSkaterStats] = await Promise.all([
    db.orm.public.Season.all(),
    db.orm.public.Team.all(),
    db.orm.public.Game.where({ status: 'FINAL' }).all(),
    db.orm.public.GameSkaterStat.all(),
  ]);

  // Exclude practice games from all-time and single-season records
  const finalGames = allFinalGames.filter((g) => g.gameType !== 'PRACTICE');
  const finalGameIds = new Set(finalGames.map((g) => g.id));

  const seasonById = new Map(seasons.map((s) => [s.id, s]));
  const teamById = new Map(teams.map((t) => [t.id, t]));

  // 1. Initialize All-Time accumulator (keyed by normalized team name)
  const allTimeMap = new Map<
    string,
    AllTimeTeamStanding & { seasonIds: Set<number> }
  >();

  // 2. Initialize Single-Season accumulator (keyed by Team.id)
  const singleSeasonMap = new Map<number, SingleSeasonTeamStanding>();

  for (const t of teams) {
    const cleanName = t.name.trim();
    const key = normalizeKey(cleanName);
    const season = seasonById.get(t.seasonId);
    const seasonName = season?.name ?? 'Unknown';
    const isCurrentSeason =
      season?.externalGameSheetId === ACTIVE_SEASON_EXTERNAL_ID ||
      seasonName.startsWith('2026-27');

    let allTimeEntry = allTimeMap.get(key);
    if (!allTimeEntry) {
      allTimeEntry = {
        teamName: cleanName,
        isActive: false,
        seasonsPlayed: 0,
        gp: 0,
        w: 0,
        l: 0,
        t: 0,
        winPct: 0,
        pts: 0,
        ptsPct: 0,
        gf: 0,
        ga: 0,
        gfPerGame: 0,
        gaPerGame: 0,
        diff: 0,
        pim: 0,
        seasonIds: new Set<number>(),
      };
      allTimeMap.set(key, allTimeEntry);
    }
    
    allTimeEntry.seasonIds.add(t.seasonId);
    if (isCurrentSeason) {
      allTimeEntry.isActive = true;
    }

    singleSeasonMap.set(t.id, {
      teamId: t.id,
      teamName: cleanName,
      seasonLabel: formatShortSeason(seasonName),
      seasonName,
      isCurrentSeason,
      gp: 0,
      w: 0,
      l: 0,
      t: 0,
      winPct: 0,
      pts: 0,
      ptsPct: 0,
      gf: 0,
      ga: 0,
      gfPerGame: 0,
      gaPerGame: 0,
      diff: 0,
      pim: 0,
    });
  }

  // 3. Aggregate game results into both maps
  for (const g of finalGames) {
    if (!g.homeTeamId || !g.awayTeamId) continue;
    const homeTeam = teamById.get(g.homeTeamId);
    const awayTeam = teamById.get(g.awayTeamId);
    if (!homeTeam || !awayTeam) continue;

    const hs = g.homeScore ?? 0;
    const as = g.awayScore ?? 0;

    const applyGame = (
      home: { gp: number; w: number; l: number; t: number; pts: number; gf: number; ga: number } | undefined,
      away: { gp: number; w: number; l: number; t: number; pts: number; gf: number; ga: number } | undefined
    ) => {
      if (!home || !away) return;
      home.gp++;
      away.gp++;
      home.gf += hs;
      home.ga += as;
      away.gf += as;
      away.ga += hs;

      if (hs > as) {
        home.w++;
        home.pts += 2;
        away.l++;
      } else if (as > hs) {
        away.w++;
        away.pts += 2;
        home.l++;
      } else {
        home.t++;
        away.t++;
        home.pts += 1;
        away.pts += 1;
      }
    };

    applyGame(
      allTimeMap.get(normalizeKey(homeTeam.name)),
      allTimeMap.get(normalizeKey(awayTeam.name))
    );
    applyGame(
      singleSeasonMap.get(homeTeam.id),
      singleSeasonMap.get(awayTeam.id)
    );
  }

  // 4. Aggregate cumulative PIM into both maps
  for (const s of allSkaterStats) {
    if (!finalGameIds.has(s.gameId)) continue;
    const team = teamById.get(s.teamId);
    if (!team) continue;

    const allTimeEntry = allTimeMap.get(normalizeKey(team.name));
    if (allTimeEntry) allTimeEntry.pim += s.pim;

    const singleEntry = singleSeasonMap.get(team.id);
    if (singleEntry) singleEntry.pim += s.pim;
  }

  // 5. Finalize All-Time Standings: PTS (desc) -> W (desc) -> GF (desc)
  const standings: AllTimeTeamStanding[] = Array.from(allTimeMap.values())
    .filter((row) => row.gp > 0)
    .map(({ seasonIds, ...row }) => ({
      ...row,
      seasonsPlayed: seasonIds.size,
      diff: row.gf - row.ga,
      winPct: row.gp > 0 ? row.w / row.gp : 0,
      ptsPct: row.gp > 0 ? row.pts / (row.gp * 2) : 0,
      gfPerGame: row.gp > 0 ? row.gf / row.gp : 0,
      gaPerGame: row.gp > 0 ? row.ga / row.gp : 0,
    }))
    .sort(
      (a, b) =>
        b.pts - a.pts ||
        b.w - a.w ||
        b.gf - a.gf ||
        a.teamName.localeCompare(b.teamName)
    );

  // 6. Finalize Single-Season Standings: PTS (desc) -> W (desc) -> GF (desc)
  const seasonStandings: SingleSeasonTeamStanding[] = Array.from(
    singleSeasonMap.values()
  )
    .filter((row) => row.gp > 0)
    .map((row) => ({
      ...row,
      diff: row.gf - row.ga,
      winPct: row.gp > 0 ? row.w / row.gp : 0,
      ptsPct: row.gp > 0 ? row.pts / (row.gp * 2) : 0,
      gfPerGame: row.gp > 0 ? row.gf / row.gp : 0,
      gaPerGame: row.gp > 0 ? row.ga / row.gp : 0,
    }))
    .sort(
      (a, b) =>
        b.pts - a.pts ||
        b.w - a.w ||
        b.gf - a.gf ||
        a.teamName.localeCompare(b.teamName)
    );

  return {
    totalSeasons: seasons.length,
    totalGames: finalGames.length,
    standings,
    seasonStandings,
  };
}
````

## File: src/lib/stats.ts
````typescript
// src/lib/stats.ts
import { db } from '@/prisma/db';

const ACTIVE_SEASON_EXTERNAL_ID = '15916';
const REGULATION_MINUTES = 54; // 3 x 18-minute periods

export interface TeamStanding {
  teamId: number;
  teamName: string;
  divisionName: string;
  gp: number;
  w: number;
  l: number;
  t: number;
  pts: number;
  gf: number;
  ga: number;
  diff: number;
}

export interface SkaterLeader {
  personId: number;
  name: string;
  teamName: string;
  divisionName: string;
  gp: number;
  g: number;
  a: number;
  pts: number;
  pim: number;
  ppg: number;
  gwg: number;
}

export interface GoalieLeader {
  personId: number;
  name: string;
  teamName: string;
  divisionName: string;
  gp: number;
  w: number;
  l: number;
  t: number;
  sa: number;
  sv: number;
  ga: number;
  svPct: number | null;
  gaa: number | null;
}

export async function getLeagueDashboardData() {
  // 1. Load active season (fallback to first season if 15916 isn't found)
  const season =
    (await db.orm.public.Season.where({
      externalGameSheetId: ACTIVE_SEASON_EXTERNAL_ID,
    }).first()) ?? (await db.orm.public.Season.all())[0];

  if (!season) {
    return {
      seasonName: 'No Season Found',
      standingsByDivision: {} as Record<string, TeamStanding[]>,
      skaterLeaders: [] as SkaterLeader[],
      goalieLeaders: [] as GoalieLeader[],
      finalGamesCount: 0,
    };
  }

  // 2. Fetch season entities in parallel
  const [divisions, teams, finalGames, people] = await Promise.all([
    db.orm.public.Division.where({ seasonId: season.id }).all(),
    db.orm.public.Team.where({ seasonId: season.id }).all(),
    db.orm.public.Game.where({ seasonId: season.id, status: 'FINAL' }).all(),
    db.orm.public.Person.all(),
  ]);

  const divisionById = new Map(divisions.map((d) => [d.id, d.name]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const personById = new Map(
    people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()])
  );

  // 3. Compute Team Standings (2 pts Win, 1 pt Tie, 0 pts Loss)
  const standingMap = new Map<number, TeamStanding>();
  for (const t of teams) {
    const divisionName = t.divisionId
      ? divisionById.get(t.divisionId) ?? 'Unassigned'
      : 'Unassigned';

    standingMap.set(t.id, {
      teamId: t.id,
      teamName: t.name,
      divisionName,
      gp: 0,
      w: 0,
      l: 0,
      t: 0,
      pts: 0,
      gf: 0,
      ga: 0,
      diff: 0,
    });
  }

  for (const g of finalGames) {
    if (!g.homeTeamId || !g.awayTeamId) continue;
    const home = standingMap.get(g.homeTeamId);
    const away = standingMap.get(g.awayTeamId);
    if (!home || !away) continue;

    const hs = g.homeScore ?? 0;
    const as = g.awayScore ?? 0;

    home.gp++;
    away.gp++;
    home.gf += hs;
    home.ga += as;
    away.gf += as;
    away.ga += hs;

    if (hs > as) {
      home.w++;
      home.pts += 2;
      away.l++;
    } else if (as > hs) {
      away.w++;
      away.pts += 2;
      home.l++;
    } else {
      home.t++;
      away.t++;
      home.pts += 1;
      away.pts += 1;
    }
  }

  const standingsByDivision: Record<string, TeamStanding[]> = {};
  for (const row of standingMap.values()) {
    row.diff = row.gf - row.ga;
    if (!standingsByDivision[row.divisionName]) {
      standingsByDivision[row.divisionName] = [];
    }
    standingsByDivision[row.divisionName].push(row);
  }

  for (const div of Object.keys(standingsByDivision)) {
    standingsByDivision[div].sort(
      (a, b) => b.pts - a.pts || b.w - a.w || b.diff - a.diff || b.gf - a.gf
    );
  }

  // 4. Load box score stats for all FINAL games in this season
  const finalGameIds = new Set(finalGames.map((g) => g.id));
  const [allSkaterStats, allGoalieStats] = await Promise.all([
    db.orm.public.GameSkaterStat.all(),
    db.orm.public.GameGoalieStat.all(),
  ]);

  // 5. Aggregate Skater Leaderboards
  const skaterMap = new Map<string, SkaterLeader>();
  for (const s of allSkaterStats) {
    if (!finalGameIds.has(s.gameId)) continue;
    const team = teamById.get(s.teamId);
    const key = `${s.personId}-${s.teamId}`;

    let entry = skaterMap.get(key);
    if (!entry) {
      entry = {
        personId: s.personId,
        name: personById.get(s.personId) ?? `Player #${s.personId}`,
        teamName: team?.name ?? 'Unknown',
        divisionName: team?.divisionId
          ? divisionById.get(team.divisionId) ?? '—'
          : '—',
        gp: 0,
        g: 0,
        a: 0,
        pts: 0,
        pim: 0,
        ppg: 0,
        gwg: 0,
      };
      skaterMap.set(key, entry);
    }

    entry.gp++;
    entry.g += s.goals;
    entry.a += s.assists;
    entry.pts += s.points;
    entry.pim += s.pim;
    entry.ppg += s.ppGoals;
    entry.gwg += s.gwg;
  }

const skaterLeaders = Array.from(skaterMap.values()).sort(
    (a, b) => b.pts - a.pts || b.g - a.g || a.gp - b.gp
  );

  // 6. Aggregate Goalie Leaderboards
  const goalieMap = new Map<
    string,
    GoalieLeader & { totalMinutes: number }
  >();

  for (const g of allGoalieStats) {
    if (!finalGameIds.has(g.gameId)) continue;
    const team = teamById.get(g.teamId);
    const key = `${g.personId}-${g.teamId}`;

    let entry = goalieMap.get(key);
    if (!entry) {
      entry = {
        personId: g.personId,
        name: personById.get(g.personId) ?? `Goalie #${g.personId}`,
        teamName: team?.name ?? 'Unknown',
        divisionName: team?.divisionId
          ? divisionById.get(team.divisionId) ?? '—'
          : '—',
        gp: 0,
        w: 0,
        l: 0,
        t: 0,
        sa: 0,
        sv: 0,
        ga: 0,
        svPct: null,
        gaa: null,
        totalMinutes: 0,
      };
      goalieMap.set(key, entry);
    }

    entry.gp++;
    if (g.decision === 'WIN') entry.w++;
    else if (g.decision === 'LOSS' || g.decision === 'OTL' || g.decision === 'SOL') entry.l++;
    else if (g.decision === 'TIE') entry.t++;

    entry.sa += g.shotsAgainst ?? 0;
    entry.sv += g.saves ?? 0;
    entry.ga += g.goalsAgainst;
    entry.totalMinutes += Number(g.minutesPlayed ?? 0);
  }

  const goalieLeaders: GoalieLeader[] = Array.from(goalieMap.values())
    .map(({ totalMinutes, ...rest }) => ({
      ...rest,
      svPct: rest.sa > 0 ? rest.sv / rest.sa : null,
      gaa:
        totalMinutes > 0
          ? (rest.ga * REGULATION_MINUTES) / totalMinutes
          : null,
    }))
    .sort((a, b) => {
      const gaaCmp =
        (a.gaa ?? Number.POSITIVE_INFINITY) -
        (b.gaa ?? Number.POSITIVE_INFINITY);
      if (gaaCmp !== 0) return gaaCmp;

      return (b.svPct ?? -1) - (a.svPct ?? -1);
    });

  return {
    seasonName: season.name,
    standingsByDivision,
    skaterLeaders,
    goalieLeaders,
    finalGamesCount: finalGames.length,
  };
}
````

## File: README.md
````markdown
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
````

## File: src/components/LeagueDashboard.tsx
````typescript
'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type {
  GoalieLeader,
  SkaterLeader,
  TeamStanding,
} from '@/lib/stats';

interface LeagueDashboardProps {
  seasonName: string;
  standingsByDivision: Record<string, TeamStanding[]>;
  skaterLeaders: SkaterLeader[];
  goalieLeaders: GoalieLeader[];
  finalGamesCount: number;
}

type SortDir = 'asc' | 'desc';

interface SortState<K extends string> {
  key: K;
  dir: SortDir;
}

type StandingSortKey = 'teamName' | 'gp' | 'w' | 'l' | 't' | 'pts' | 'gf' | 'ga' | 'diff';
type SkaterSortKey = 'name' | 'teamName' | 'divisionName' | 'gp' | 'g' | 'a' | 'pts' | 'ppg' | 'gwg' | 'pim';
type GoalieSortKey = 'name' | 'teamName' | 'divisionName' | 'gp' | 'w' | 'sa' | 'sv' | 'ga' | 'svPct' | 'gaa';

function compareValues(
  a: string | number | null,
  b: string | number | null,
  dir: SortDir
): number {
  // Always push null values (e.g. missing SV% or GAA) to the bottom
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;

  if (typeof a === 'string' && typeof b === 'string') {
    const cmp = a.localeCompare(b);
    return dir === 'asc' ? cmp : -cmp;
  }

  const cmp = Number(a) - Number(b);
  return dir === 'asc' ? cmp : -cmp;
}

function SortHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  align = 'right',
  defaultDir = 'desc',
  className = '',
}: {
  label: string;
  sortKey: K;
  sort: SortState<K>;
  onSort: (key: K, defaultDir: SortDir) => void;
  align?: 'left' | 'right';
  defaultDir?: SortDir;
  className?: string;
}) {
  const isActive = sort.key === sortKey;
  return (
    <th
      className={`select-none cursor-pointer transition-colors hover:text-white ${
        align === 'right' ? 'text-right' : 'text-left'
      } ${isActive ? 'text-sky-400' : ''} ${className}`}
      onClick={() => onSort(sortKey, defaultDir)}
    >
      <span className="inline-flex items-center gap-1">
        {align === 'right' && isActive && (
          <span className="text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>
        )}
        {label}
        {align === 'left' && isActive && (
          <span className="text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>
        )}
      </span>
    </th>
  );
}

function takeTopWithTies<T>(
  items: T[],
  limit: number,
  compare: (a: T, b: T) => number
): T[] {
  const sorted = [...items].sort(compare);
  if (sorted.length <= limit) return sorted;

  const cutoffItem = sorted[limit - 1];
  const result = sorted.slice(0, limit);

  // Include anyone immediately after the cutoff who is completely tied on all criteria
  for (let i = limit; i < sorted.length; i++) {
    if (compare(sorted[i], cutoffItem) === 0) {
      result.push(sorted[i]);
    } else {
      break;
    }
  }

  return result;
}

// Skaters: Points (desc) -> Goals (desc) -> Assists (desc)
function compareSkaters(a: SkaterLeader, b: SkaterLeader): number {
  return b.pts - a.pts || b.g - a.g || b.a - a.a;
}

// Goalies: GAA (asc, nulls last) -> SV% (desc, nulls last)
function compareGoalies(a: GoalieLeader, b: GoalieLeader): number {
  const gaaA = a.gaa ?? Number.POSITIVE_INFINITY;
  const gaaB = b.gaa ?? Number.POSITIVE_INFINITY;
  if (gaaA !== gaaB) return gaaA - gaaB;

  const svA = a.svPct ?? -1;
  const svB = b.svPct ?? -1;
  return svB - svA;
}

export default function LeagueDashboard({
  seasonName,
  standingsByDivision,
  skaterLeaders,
  goalieLeaders,
  finalGamesCount,
}: LeagueDashboardProps) {
  const divisionNames = useMemo(
    () => Object.keys(standingsByDivision).sort(),
    [standingsByDivision]
  );

  const [selectedDivision, setSelectedDivision] = useState<string>('All');
  const [showAllSkaters, setShowAllSkaters] = useState<boolean>(false);
  const [showAllGoalies, setShowAllGoalies] = useState<boolean>(false);

  const [standingSort, setStandingSort] = useState<SortState<StandingSortKey>>({
    key: 'pts',
    dir: 'desc',
  });
  const [skaterSort, setSkaterSort] = useState<SortState<SkaterSortKey>>({
    key: 'pts',
    dir: 'desc',
  });
  const [goalieSort, setGoalieSort] = useState<SortState<GoalieSortKey>>({
    key: 'gaa',
    dir: 'asc',
  });

  function toggleSort<K extends string>(
    setter: React.Dispatch<React.SetStateAction<SortState<K>>>,
    key: K,
    defaultDir: SortDir
  ) {
    setter((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: defaultDir }
    );
  }

  const visibleDivisions = useMemo(
    () =>
      selectedDivision === 'All'
        ? divisionNames
        : divisionNames.filter((d) => d === selectedDivision),
    [divisionNames, selectedDivision]
  );

  const sortedStandingsByDivision = useMemo(() => {
    const result: Record<string, TeamStanding[]> = {};
    for (const div of visibleDivisions) {
      result[div] = [...(standingsByDivision[div] ?? [])].sort((a, b) => {
        const primary = compareValues(a[standingSort.key], b[standingSort.key], standingSort.dir);
        if (primary !== 0) return primary;
        return b.pts - a.pts || b.w - a.w || b.diff - a.diff;
      });
    }
    return result;
  }, [visibleDivisions, standingsByDivision, standingSort]);

  const divisionSkaters = useMemo(
    () =>
      selectedDivision === 'All'
        ? skaterLeaders
        : skaterLeaders.filter((p) => p.divisionName === selectedDivision),
    [skaterLeaders, selectedDivision]
  );

  const topSkaters = useMemo(
    () => takeTopWithTies(divisionSkaters, 10, compareSkaters),
    [divisionSkaters]
  );

  const displayedSkaters = useMemo(() => {
    const base = showAllSkaters ? divisionSkaters : topSkaters;
    return [...base].sort((a, b) => {
      const primary = compareValues(a[skaterSort.key], b[skaterSort.key], skaterSort.dir);
      if (primary !== 0) return primary;
      return compareSkaters(a, b);
    });
  }, [showAllSkaters, divisionSkaters, topSkaters, skaterSort]);

  const divisionGoalies = useMemo(
    () =>
      selectedDivision === 'All'
        ? goalieLeaders
        : goalieLeaders.filter((g) => g.divisionName === selectedDivision),
    [goalieLeaders, selectedDivision]
  );

  const topGoalies = useMemo(
    () => takeTopWithTies(divisionGoalies, 5, compareGoalies),
    [divisionGoalies]
  );

  const displayedGoalies = useMemo(() => {
    const base = showAllGoalies ? divisionGoalies : topGoalies;
    return [...base].sort((a, b) => {
      const primary = compareValues(a[goalieSort.key], b[goalieSort.key], goalieSort.dir);
      if (primary !== 0) return primary;
      return compareGoalies(a, b);
    });
  }, [showAllGoalies, divisionGoalies, topGoalies, goalieSort]);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Header + Division Filter Tabs */}
        <header className="flex flex-col gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              CIDL Hockey Stats Hub
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
              {seasonName}
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              Standings and leaderboards calculated from {finalGamesCount} completed
              game{finalGamesCount === 1 ? '' : 's'} in Neon.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {['All', ...divisionNames].map((div) => {
              const active = selectedDivision === div;
              return (
                <button
                  key={div}
                  type="button"
                  onClick={() => setSelectedDivision(div)}
                  className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-sky-500 text-slate-950'
                      : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  {div}
                </button>
              );
            })}
          </div>
        </header>

        {/* Division Standings */}
        <section className="space-y-6">
          <h2 className="text-xl font-semibold text-white">League Standings</h2>
          <div className="grid gap-6 lg:grid-cols-1">
            {visibleDivisions.map((division) => (
              <div
                key={division}
                className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60"
              >
                <div className="border-b border-slate-800 bg-slate-900 px-4 py-3">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
                    {division}
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                      <tr>
                        <SortHeader
                          label="Team"
                          sortKey="teamName"
                          sort={standingSort}
                          onSort={(k, d) => toggleSort(setStandingSort, k, d)}
                          align="left"
                          defaultDir="asc"
                          className="px-4 py-3"
                        />
                        <SortHeader label="GP" sortKey="gp" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="W" sortKey="w" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="L" sortKey="l" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="T" sortKey="t" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="PTS" sortKey="pts" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3 font-bold text-white" />
                        <SortHeader label="GF" sortKey="gf" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="GA" sortKey="ga" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} defaultDir="asc" className="px-3 py-3" />
                        <SortHeader label="DIFF" sortKey="diff" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {sortedStandingsByDivision[division].map((team) => (
                        <tr
                          key={team.teamId}
                          className="hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="px-4 py-3 font-medium text-white">
                            <Link
                              className="hover:text-sky-400 transition-colors"
                              href={`/teams/${team.teamId}`}
                            >
                              {team.teamName}
                            </Link>
                          </td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.gp}</td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.w}</td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.l}</td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.t}</td>
                          <td className="px-3 py-3 text-right font-bold text-sky-400">
                            {team.pts}
                          </td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.gf}</td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.ga}</td>
                          <td
                            className={`px-4 py-3 text-right font-medium ${
                              team.diff > 0
                                ? 'text-emerald-400'
                                : team.diff < 0
                                ? 'text-rose-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {team.diff > 0 ? `+${team.diff}` : team.diff}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Skater Leaders */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold text-white">
              Skater Leaders{' '}
              <span className="text-sm font-normal text-slate-400">
                ({displayedSkaters.length} of {divisionSkaters.length})
              </span>
            </h2>
            {topSkaters.length < divisionSkaters.length && (
              <button
                type="button"
                onClick={() => setShowAllSkaters((prev) => !prev)}
                className="text-sm font-medium text-sky-400 hover:text-sky-300"
              >
                {showAllSkaters ? 'Show Top 10' : `Show All ${divisionSkaters.length}`}
              </button>
            )}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <SortHeader label="Player" sortKey="name" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} align="left" defaultDir="asc" className="px-4 py-3" />
                    <SortHeader label="Team" sortKey="teamName" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} align="left" defaultDir="asc" className="px-4 py-3" />
                    <SortHeader label="Div" sortKey="divisionName" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} align="left" defaultDir="asc" className="px-3 py-3" />
                    <SortHeader label="GP" sortKey="gp" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="G" sortKey="g" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="A" sortKey="a" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="PTS" sortKey="pts" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3 font-bold text-white" />
                    <SortHeader label="PPG" sortKey="ppg" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="GWG" sortKey="gwg" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="PIM" sortKey="pim" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {displayedSkaters.map((p, idx) => (
                    <tr
                      key={`${p.personId}-${p.teamName}`}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-2.5 text-slate-500">{idx + 1}</td>
                      <td className="px-4 py-2.5 font-medium text-white">
                        <Link
                          className="hover:text-sky-400 transition-colors"
                          href={`/players/${p.personId}`}
                        >
                          {p.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{p.teamName}</td>
                      <td className="px-3 py-2.5 text-slate-400">{p.divisionName}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.gp}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.g}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.a}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-sky-400">
                        {p.pts}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.ppg}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.gwg}</td>
                      <td className="px-4 py-2.5 text-right text-slate-300">{p.pim}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Goalie Leaders */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold text-white">
              Goalie Leaders{' '}
              <span className="text-sm font-normal text-slate-400">
                ({displayedGoalies.length} of {divisionGoalies.length})
              </span>
            </h2>
            {topGoalies.length < divisionGoalies.length && (
              <button
                type="button"
                onClick={() => setShowAllGoalies((prev) => !prev)}
                className="text-sm font-medium text-sky-400 hover:text-sky-300"
              >
                {showAllGoalies ? 'Show Top 5' : `Show All ${divisionGoalies.length}`}
              </button>
            )}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                  <tr>
                    <SortHeader label="Goalie" sortKey="name" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} align="left" defaultDir="asc" className="px-4 py-3" />
                    <SortHeader label="Team" sortKey="teamName" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} align="left" defaultDir="asc" className="px-4 py-3" />
                    <SortHeader label="Div" sortKey="divisionName" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} align="left" defaultDir="asc" className="px-3 py-3" />
                    <SortHeader label="GP" sortKey="gp" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="W-L-T" sortKey="w" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="SA" sortKey="sa" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="SV" sortKey="sv" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="GA" sortKey="ga" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} defaultDir="asc" className="px-3 py-3" />
                    <SortHeader label="SV%" sortKey="svPct" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3 font-bold text-white" />
                    <SortHeader label="GAA" sortKey="gaa" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} defaultDir="asc" className="px-4 py-3 font-bold text-white" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {displayedGoalies.map((g) => (
                    <tr
                      key={`${g.personId}-${g.teamName}`}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-2.5 font-medium text-white">
                        <Link
                          className="hover:text-sky-400 transition-colors"
                          href={`/players/${g.personId}`}
                        >
                          {g.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{g.teamName}</td>
                      <td className="px-3 py-2.5 text-slate-400">{g.divisionName}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{g.gp}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">
                        {g.w}-{g.l}-{g.t}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{g.sa}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{g.sv}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{g.ga}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-emerald-400">
                        {g.svPct !== null ? g.svPct.toFixed(3) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-sky-400">
                        {g.gaa !== null ? g.gaa.toFixed(2) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
````

## File: package.json
````json
{
  "name": "hockey-stats-hub",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint",
    "scrape:schedule": "tsx scripts/scraper/scrape-schedule.ts",
    "scrape:schedule:dry": "tsx scripts/scraper/scrape-schedule.ts --dry-run",
    "scrape:boxscore": "tsx scripts/scraper/scrape-boxscore.ts",
    "scrape:boxscore:dry": "tsx scripts/scraper/scrape-boxscore.ts --dry-run",
    "postinstall": "prisma skills sync || exit 0",
    "contract:emit": "prisma contract emit",
    "import:historic-schedule": "tsx scripts/importers/import-historic-schedule.ts"
  },
  "dependencies": {
    "@prisma/orm-postgres": "^8.0.0-rc.25",
    "dotenv": "^18.0.10",
    "next": "16.4.6",
    "pg": "^8.23.1",
    "react": "19.3.0",
    "react-dom": "19.3.0",
    "xlsx": "^0.18.5"
  },
  "devDependencies": {
    "@prisma/cli-engine": "^0.10.4",
    "@tailwindcss/turbopack": "4.3.3",
    "@types/node": "^20.19.43",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "csv-parse": "^7.0.3",
    "eslint": "^9",
    "eslint-config-next": "16.4.6",
    "playwright": "^1.65.1",
    "prisma": "^8.0.0-rc.36",
    "tailwindcss": "4.3.3",
    "tsx": "^4.23.15",
    "typescript": "^5"
  },
  "allowScripts": {
    "esbuild@0.28.2": true
  }
}
````
