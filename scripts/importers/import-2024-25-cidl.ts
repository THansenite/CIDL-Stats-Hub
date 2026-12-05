// scripts/importers/import-2024-25-cidl.ts
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { db } from '../../src/prisma/db';

const SEASON_NAME = '2024-25 CIDL Winter';
const SEASON_EXTERNAL_ID = 'cidl-2024-25';

const TEAM_DIVISIONS: Record<string, string> = {
  Bathogs: 'D1',
  Train: 'D1',
  Bucks: 'D1',
  Bandits: 'D1',
  Mules: 'D2',
  Crows: 'D2',
  Tappers: 'D2',
  Tarantulas: 'D2',
  Ramblers: 'D3',
  Reapers: 'D3',
  Squirrels: 'D3',
  'Ice Warriors': 'D3',
};

// --- Sheet Row Types ---

interface StandingsRow {
  GameId?: number | string;
  TimeSlot?: number | string;
  Date?: string;
  Time?: string;
  Home?: string;
  H_Score?: number | string;
  A_Score?: number | string;
  Away?: string;
  Notes?: string;
}

interface PlayerRow {
  Team?: string;
  PlayerID?: number | string;
  Old_Number?: number | string;
  New_Number?: number | string;
  First?: string;
  Last?: string;
  Is_Rostered_Goalie?: boolean | string;
  Notes?: string;
}

interface GameStatsRow {
  TimeSlot?: number | string;
  Period?: number | string;
  GameTime?: string;
  Team?: string;
  Goal_PlayerID?: number | string;
  Assist1_PlayerID?: number | string;
  Assist2_PlayerID?: number | string;
  Notes?: string;
}

interface PenaltyRow {
  TimeSlot?: number | string;
  Period?: number | string;
  GameTime?: string;
  Team?: string;
  PlayerID?: number | string;
  Penalty_Desc?: string;
  Duration?: number | string;
}

interface GoalieRow {
  Date?: string;
  Time?: string;
  TimeSlot?: number | string;
  Team?: string;
  Goalie_Name?: string;
  PlayerID?: number | string;
  Is_Sub?: boolean | string;
  Goals_Against?: number | string;
  SA?: number | string;
  Minutes?: number | string;
}

// --- Helpers ---

function str(val: unknown): string {
  return val === undefined || val === null ? '' : String(val).trim();
}

function intOrNull(val: unknown): number | null {
  const s = str(val);
  if (!/^-?\d+$/.test(s)) return null;
  return Number.parseInt(s, 10);
}

function floatOrNull(val: unknown): number | null {
  const s = str(val);
  if (!s) return null;
  const n = Number.parseFloat(s);
  return Number.isNaN(n) ? null : n;
}

function toBool(val: unknown): boolean {
  if (typeof val === 'boolean') return val;
  return /^true|yes|1$/i.test(str(val));
}

function cleanTeamName(raw: string): string {
  return raw.replace(/^the\s+/i, '').trim();
}

function normalizePersonKey(first: string, last: string): string {
  return `${first.trim().toLowerCase()}|${last.trim().toLowerCase()}`;
}

function parseCentralDateTime(dateStr: string, timeStr: string): Date | null {
  const dm = dateStr.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!dm) return null;
  const month = Number.parseInt(dm[1], 10);
  const day = Number.parseInt(dm[2], 10);
  const year = Number.parseInt(dm[3], 10);

  let hour = 12;
  let minute = 0;
  const tm = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (tm) {
    hour = Number.parseInt(tm[1], 10);
    minute = Number.parseInt(tm[2], 10);
  }

  // 2024-25 season: CST (-06:00) through Mar 8, 2025; CDT (-05:00) starting Mar 9, 2025
  const isCdt = year === 2025 && (month > 3 || (month === 3 && day >= 9));
  const offset = isCdt ? '-05:00' : '-06:00';

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const min = String(minute).padStart(2, '0');

  const d = new Date(`${year}-${mm}-${dd}T${hh}:${min}:00${offset}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parsePenaltyClass(
  desc: string,
  duration: number
): 'MINOR' | 'MAJOR' | 'MISCONDUCT' | 'GAME_MISCONDUCT' | 'MATCH' | 'PENALTY_SHOT' {
  const s = desc.toLowerCase();
  if (s.includes('game') && s.includes('misconduct')) return 'GAME_MISCONDUCT';
  if (s.includes('misconduct') || duration === 10) return 'MISCONDUCT';
  if (s.includes('match')) return 'MATCH';
  if (s.includes('penalty shot')) return 'PENALTY_SHOT';
  if (s.includes('major') || duration === 5) return 'MAJOR';
  return 'MINOR';
}

function readSheet<T>(wb: XLSX.WorkBook, name: string): T[] {
  const ws = wb.Sheets[name];
  if (!ws) throw new Error(`Missing required sheet: "${name}"`);
  return XLSX.utils.sheet_to_json<T>(ws, { defval: '' });
}

// --- Main Importer ---

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const fileIdx = args.indexOf('--file');
  const xlsxPath =
    fileIdx !== -1 && args[fileIdx + 1]
      ? path.resolve(process.cwd(), args[fileIdx + 1])
      : path.resolve(process.cwd(), 'data', '2024-25_CIDL_populated.xlsx');

  if (!fs.existsSync(xlsxPath)) {
    throw new Error(`Workbook not found: ${xlsxPath}`);
  }

  console.log(`Reading workbook: ${xlsxPath}`);
  if (dryRun) console.log('--- DRY RUN MODE (no database writes) ---');
  if (force) console.log('--- FORCE MODE (will refresh events/stats for 2024-25 games) ---');

  const wb = XLSX.readFile(xlsxPath);
  const standingsRows = readSheet<StandingsRow>(wb, 'Standings');
  const playerRows = readSheet<PlayerRow>(wb, 'PlayerTable');
  const goalRows = readSheet<GameStatsRow>(wb, 'GameStats');
  const penaltyRows = readSheet<PenaltyRow>(wb, 'Penalty');
  const goalieRows = readSheet<GoalieRow>(wb, 'Goalies');

  console.log(
    `Loaded rows -> Standings: ${standingsRows.length}, Players: ${playerRows.length}, ` +
      `Goals: ${goalRows.length}, Penalties: ${penaltyRows.length}, Goalies: ${goalieRows.length}`
  );

  const stats = {
    divisionsCreated: 0,
    teamsCreated: 0,
    peopleMatchedExisting: 0,
    peopleCreated: 0,
    rostersCreated: 0,
    gamesCreated: 0,
    gamesUpdated: 0,
    goalsCreated: 0,
    penaltiesCreated: 0,
    penaltiesSkippedBadTimeSlot: 0,
    skaterStatsCreated: 0,
    goalieStatsCreated: 0,
    goalieStatsSkippedUnmatched: 0,
  };

  // Preload existing People so 2024-25 players match existing 2026-27 Person records
  const existingPeople = await db.orm.public.Person.all();
  const personByNameKey = new Map<string, number>();
  const personByExtId = new Map<string, number>();
  for (const p of existingPeople) {
    personByNameKey.set(normalizePersonKey(p.firstName, p.lastName), p.id);
    if (p.externalGameSheetId) {
      personByExtId.set(p.externalGameSheetId, p.id);
    }
  }

  // 1. Season
  let seasonId = -1;
  if (!dryRun) {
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
        startDate: new Date('2024-11-17T00:00:00-06:00'),
        endDate: new Date('2025-03-16T23:59:59-05:00'),
      });
      console.log(`Created Season: ${season.name} (id=${season.id})`);
    }
    seasonId = season.id;
  }

  // 2. Divisions (D1, D2, D3)
  const divisionIdByName = new Map<string, number>();
  for (const divName of ['D1', 'D2', 'D3']) {
    if (dryRun) {
      divisionIdByName.set(divName, divisionIdByName.size + 1);
      stats.divisionsCreated++;
      continue;
    }
    let div = await db.orm.public.Division.where({
      seasonId,
      name: divName,
    }).first();
    if (!div) {
      div = await db.orm.public.Division.create({
        seasonId,
        name: divName,
        externalGameSheetId: `${SEASON_EXTERNAL_ID}-${divName.toLowerCase()}`,
      });
      stats.divisionsCreated++;
    }
    divisionIdByName.set(divName, div.id);
  }

  // 3. Teams
  const teamIdByName = new Map<string, number>();
  async function getOrCreateTeam(rawName: string): Promise<number> {
    const name = cleanTeamName(rawName);
    const cached = teamIdByName.get(name);
    if (cached) return cached;

    const divName = TEAM_DIVISIONS[name];
    const divisionId = divName ? divisionIdByName.get(divName) ?? null : null;

    if (dryRun) {
      const fakeId = teamIdByName.size + 1;
      teamIdByName.set(name, fakeId);
      stats.teamsCreated++;
      return fakeId;
    }

    let team = await db.orm.public.Team.where({ seasonId, name }).first();
    if (!team) {
      team = await db.orm.public.Team.create({
        seasonId,
        divisionId,
        name,
      });
      stats.teamsCreated++;
    } else if (divisionId && team.divisionId !== divisionId) {
      await db.orm.public.Team.where({ id: team.id }).update({ divisionId });
    }
    teamIdByName.set(name, team.id);
    return team.id;
  }

  // 4. People & RosterEntries
  const personIdBySheetId = new Map<string, number>();
  const jerseyByPersonId = new Map<number, string | null>();
  let nextFakePersonId = 1_000_000;

  for (const row of playerRows) {
    const teamName = cleanTeamName(str(row.Team));
    const first = str(row.First);
    const last = str(row.Last);
    if (!teamName || !first || !last) continue;

    const sheetPid = str(row.PlayerID);
    const extPid = sheetPid ? `${SEASON_EXTERNAL_ID}-p-${sheetPid}` : null;
    const nameKey = normalizePersonKey(first, last);
    const jersey = str(row.New_Number) || str(row.Old_Number) || null;
    const isGoalie = toBool(row.Is_Rostered_Goalie);
    const notes = str(row.Notes) || null;

    const teamId = await getOrCreateTeam(teamName);

    let dbPersonId =
      (extPid ? personByExtId.get(extPid) : undefined) ?? personByNameKey.get(nameKey);

    if (dbPersonId) {
      stats.peopleMatchedExisting++;
    } else if (dryRun) {
      dbPersonId = nextFakePersonId++;
      personByNameKey.set(nameKey, dbPersonId);
      stats.peopleCreated++;
    } else {
      const created = await db.orm.public.Person.create({
        firstName: first,
        lastName: last,
        externalGameSheetId: extPid,
      });
      dbPersonId = created.id;
      personByNameKey.set(nameKey, dbPersonId);
      if (extPid) personByExtId.set(extPid, dbPersonId);
      stats.peopleCreated++;
    }

    if (sheetPid) personIdBySheetId.set(sheetPid, dbPersonId);
    jerseyByPersonId.set(dbPersonId, jersey);

    if (dryRun) {
      stats.rostersCreated++;
      continue;
    }

    const existingRoster = await db.orm.public.RosterEntry.where({
      seasonId,
      teamId,
      personId: dbPersonId,
    }).first();

    if (!existingRoster) {
      await db.orm.public.RosterEntry.create({
        seasonId,
        teamId,
        personId: dbPersonId,
        role: isGoalie ? 'GOALIE' : 'SKATER',
        status: 'ACTIVE',
        jerseyNumber: jersey,
        notes,
      });
      stats.rostersCreated++;
    }
  }

  // 5. Games (from Standings)
  interface GameInfo {
    dbGameId: number;
    homeTeamId: number;
    awayTeamId: number;
    homeScore: number | null;
    awayScore: number | null;
  }
  const gameByTimeSlot = new Map<string, GameInfo>();

  for (const row of standingsRows) {
    const timeSlot = str(row.TimeSlot);
    const homeName = cleanTeamName(str(row.Home));
    const awayName = cleanTeamName(str(row.Away));
    if (!timeSlot || !homeName || !awayName) continue;

    const homeTeamId = await getOrCreateTeam(homeName);
    const awayTeamId = await getOrCreateTeam(awayName);
    const divName = TEAM_DIVISIONS[homeName] ?? TEAM_DIVISIONS[awayName];
    const divisionId = divName ? divisionIdByName.get(divName) ?? null : null;
    const homeScore = intOrNull(row.H_Score);
    const awayScore = intOrNull(row.A_Score);
    const scheduledAt = parseCentralDateTime(str(row.Date), str(row.Time));
    const statusNotes = str(row.Notes) || null;
    const externalGameId = `${SEASON_EXTERNAL_ID}-g-${timeSlot}`;

    if (dryRun) {
      gameByTimeSlot.set(timeSlot, {
        dbGameId: gameByTimeSlot.size + 1,
        homeTeamId,
        awayTeamId,
        homeScore,
        awayScore,
      });
      stats.gamesCreated++;
      continue;
    }

    const existing = await db.orm.public.Game.where({
      externalGameSheetId: externalGameId,
    }).first();

    const payload = {
      seasonId,
      divisionId,
      homeTeamId,
      awayTeamId,
      gameType: 'REGULAR_SEASON' as const,
      status: 'FINAL' as const,
      statusNotes,
      scheduledAt,
      homeScore,
      awayScore,
    };

    let dbGameId: number;
    if (!existing) {
      const created = await db.orm.public.Game.create({
        ...payload,
        externalGameSheetId: externalGameId,
      });
      dbGameId = created.id;
      stats.gamesCreated++;
    } else {
      await db.orm.public.Game.where({ id: existing.id }).update(payload);
      dbGameId = existing.id;
      stats.gamesUpdated++;
    }

    gameByTimeSlot.set(timeSlot, {
      dbGameId,
      homeTeamId,
      awayTeamId,
      homeScore,
      awayScore,
    });
  }

  // Clear existing events/stats for 2024-25 games if --force is enabled
  if (!dryRun && force) {
    console.log('Clearing existing 2024-25 events & box score rows for clean refresh...');
    for (const g of gameByTimeSlot.values()) {
      const [oldGoals, oldPens, oldSkaters, oldGoalies] = await Promise.all([
        db.orm.public.GoalEvent.where({ gameId: g.dbGameId }).all(),
        db.orm.public.PenaltyEvent.where({ gameId: g.dbGameId }).all(),
        db.orm.public.GameSkaterStat.where({ gameId: g.dbGameId }).all(),
        db.orm.public.GameGoalieStat.where({ gameId: g.dbGameId }).all(),
      ]);
      for (const r of oldGoals) await db.orm.public.GoalEvent.where({ id: r.id }).delete();
      for (const r of oldPens) await db.orm.public.PenaltyEvent.where({ id: r.id }).delete();
      for (const r of oldSkaters) await db.orm.public.GameSkaterStat.where({ id: r.id }).delete();
      for (const r of oldGoalies) await db.orm.public.GameGoalieStat.where({ id: r.id }).delete();
    }
  }

  // Track which games already have events so re-runs without --force don't duplicate
  const gamesWithExistingData = new Set<number>();
  if (!dryRun && !force) {
    for (const g of gameByTimeSlot.values()) {
      const hasAny =
        (await db.orm.public.GoalEvent.where({ gameId: g.dbGameId }).first()) ??
        (await db.orm.public.GameGoalieStat.where({ gameId: g.dbGameId }).first());
      if (hasAny) gamesWithExistingData.add(g.dbGameId);
    }
  }

  // Accumulator for GameSkaterStat per (gameId, teamId, personId)
  interface SkaterAcc {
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
  }
  const skaterAccMap = new Map<string, SkaterAcc>();

  function getSkaterAcc(gameId: number, teamId: number, personId: number): SkaterAcc {
    const key = `${gameId}-${teamId}-${personId}`;
    let acc = skaterAccMap.get(key);
    if (!acc) {
      acc = {
        gameId,
        teamId,
        personId,
        jerseyNumber: jerseyByPersonId.get(personId) ?? null,
        goals: 0,
        assists: 0,
        points: 0,
        pim: 0,
        ppGoals: 0,
        shGoals: 0,
        gwg: 0,
      };
      skaterAccMap.set(key, acc);
    }
    return acc;
  }

  // 6. GoalEvents (from GameStats)
  for (const row of goalRows) {
    const timeSlot = str(row.TimeSlot);
    const game = gameByTimeSlot.get(timeSlot);
    const teamId = teamIdByName.get(cleanTeamName(str(row.Team)));
    if (!game || !teamId) continue;
    if (gamesWithExistingData.has(game.dbGameId)) continue;

    const period = intOrNull(row.Period) ?? 1;
    const timeInPeriod = str(row.GameTime) || '00:00';
    const scorerId = personIdBySheetId.get(str(row.Goal_PlayerID)) ?? null;
    const assist1Id = personIdBySheetId.get(str(row.Assist1_PlayerID)) ?? null;
    const assist2Id = personIdBySheetId.get(str(row.Assist2_PlayerID)) ?? null;

    const noteLower = str(row.Notes).toLowerCase();
    const isPowerPlay = /\bpp\b|power\s*play/.test(noteLower);
    const isShortHanded = /\bsh\b|short\s*handed/.test(noteLower);
    const isEmptyNet = /\ben\b|empty\s*net/.test(noteLower);
    const isPenaltyShot = /\bps\b|penalty\s*shot/.test(noteLower);
    const isShootout = /\bso\b|shootout/.test(noteLower);

    if (!dryRun) {
      await db.orm.public.GoalEvent.create({
        gameId: game.dbGameId,
        teamId,
        period,
        timeInPeriod,
        scorerId,
        assist1Id,
        assist2Id,
        isPowerPlay,
        isShortHanded,
        isEmptyNet,
        isGameWinner: false,
        isPenaltyShot,
        isShootout,
      });
    }
    stats.goalsCreated++;

    if (scorerId) {
      const acc = getSkaterAcc(game.dbGameId, teamId, scorerId);
      acc.goals++;
      acc.points++;
      if (isPowerPlay) acc.ppGoals++;
      if (isShortHanded) acc.shGoals++;
    }
    if (assist1Id) {
      const acc = getSkaterAcc(game.dbGameId, teamId, assist1Id);
      acc.assists++;
      acc.points++;
    }
    if (assist2Id) {
      const acc = getSkaterAcc(game.dbGameId, teamId, assist2Id);
      acc.assists++;
      acc.points++;
    }
  }

  // 7. PenaltyEvents (from Penalty)
  for (const row of penaltyRows) {
    const timeSlot = str(row.TimeSlot);
    const game = gameByTimeSlot.get(timeSlot);
    const teamId = teamIdByName.get(cleanTeamName(str(row.Team)));
    if (!game || !teamId) {
      stats.penaltiesSkippedBadTimeSlot++;
      continue;
    }
    if (gamesWithExistingData.has(game.dbGameId)) continue;

    const period = intOrNull(row.Period) ?? 1;
    const timeInPeriod = str(row.GameTime) || '00:00';
    const playerId = personIdBySheetId.get(str(row.PlayerID)) ?? null;
    const infraction = str(row.Penalty_Desc) || 'Unknown';
    const durationMinutes = floatOrNull(row.Duration) ?? 2;
    const penaltyClass = parsePenaltyClass(infraction, durationMinutes);

    if (!dryRun) {
      await db.orm.public.PenaltyEvent.create({
        gameId: game.dbGameId,
        teamId,
        period,
        timeInPeriod,
        playerId,
        servedById: null,
        infraction,
        penaltyClass,
        durationMinutes,
      });
    }
    stats.penaltiesCreated++;

    if (playerId) {
      const acc = getSkaterAcc(game.dbGameId, teamId, playerId);
      acc.pim += durationMinutes;
    }
  }

  // 8. Write aggregated GameSkaterStats
  for (const acc of skaterAccMap.values()) {
    if (!dryRun) {
      await db.orm.public.GameSkaterStat.create({
        ...acc,
        shots: null,
      });
    }
    stats.skaterStatsCreated++;
  }

  // 9. GameGoalieStats (from Goalies)
  for (const row of goalieRows) {
    const timeSlot = str(row.TimeSlot);
    const game = gameByTimeSlot.get(timeSlot);
    const teamId = teamIdByName.get(cleanTeamName(str(row.Team)));
    const personId = personIdBySheetId.get(str(row.PlayerID));

    if (!game || !teamId || !personId) {
      stats.goalieStatsSkippedUnmatched++;
      continue;
    }
    if (gamesWithExistingData.has(game.dbGameId)) continue;

    const goalsAgainst = intOrNull(row.Goals_Against) ?? 0;
    const shotsAgainst = intOrNull(row.SA);
    const saves = shotsAgainst !== null ? Math.max(0, shotsAgainst - goalsAgainst) : null;
    const minutesPlayed = floatOrNull(row.Minutes);
    const isSub = toBool(row.Is_Sub);

    let decision: 'WIN' | 'LOSS' | 'TIE' | null = null;
    if (game.homeScore !== null && game.awayScore !== null) {
      const isHome = teamId === game.homeTeamId;
      const teamScore = isHome ? game.homeScore : game.awayScore;
      const oppScore = isHome ? game.awayScore : game.homeScore;
      if (teamScore > oppScore) decision = 'WIN';
      else if (teamScore < oppScore) decision = 'LOSS';
      else decision = 'TIE';
    }

    if (!dryRun) {
      await db.orm.public.GameGoalieStat.create({
        gameId: game.dbGameId,
        teamId,
        personId,
        isSub,
        shotsAgainst,
        saves,
        goalsAgainst,
        minutesPlayed,
        decision,
      });
    }
    stats.goalieStatsCreated++;
  }

  console.log('\n2024-25 CIDL Import Summary:');
  console.table(stats);
}

main()
  .catch((err) => {
    console.error('Import failed:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    process.exit();
  });