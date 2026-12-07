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
      if (!g.affiliated) {
        await ensureRosterEntry(teamId, personId, 'GOALIE', g.number);
      }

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

let allFinalGames;
  if (singleGameId) {
    allFinalGames = await db.orm.public.Game.where({
      externalGameSheetId: singleGameId,
    }).all();
  } else {
    const activeSeason = await db.orm.public.Season.where({
      externalGameSheetId: SEASON_EXTERNAL_ID,
    }).first();

    if (!activeSeason) {
      throw new Error(`Active season ${SEASON_EXTERNAL_ID} not found in Neon.`);
    }

    allFinalGames = await db.orm.public.Game.where({
      seasonId: activeSeason.id,
      status: 'FINAL',
    }).all();
  }

  allFinalGames.sort(
    (a, b) =>
      (a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0) -
      (b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0)
  );

  const gamesToScrape = [];
  for (const g of allFinalGames) {
    if (!g.externalGameSheetId || !/^\d+$/.test(g.externalGameSheetId)) continue;
    if (!g.homeTeamId || !g.awayTeamId) continue;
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