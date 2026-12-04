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