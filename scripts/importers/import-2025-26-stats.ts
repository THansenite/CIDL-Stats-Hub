// scripts/importers/import-2025-26-stats.ts
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { db } from '../../src/prisma/db';

const SEASON_NAME = '2025-26 CIDL Winter';
const SEASON_EXTERNAL_ID = 'cidl-2025-26';
const SOURCE_FILE = '2025-26-Player-Stats.xlsx';

interface SkaterRow {
  Team?: string;
  Jersey?: number | string;
  First?: string;
  Last?: string;
  GP?: number | string;
  G?: number | string;
  A?: number | string;
  PTS?: number | string;
  PIM?: number | string;
  PPG?: number | string;
  PPA?: number | string;
  SHG?: number | string;
  SHA?: number | string;
  GWG?: number | string;
}

function str(val: unknown): string {
  return val === undefined || val === null ? '' : String(val).trim();
}

function intOrZero(val: unknown): number {
  const s = str(val);
  if (!/^-?\d+$/.test(s)) return 0;
  return Number.parseInt(s, 10);
}

function normalizePersonKey(first: string, last: string): string {
  return `${first.trim().toLowerCase()}|${last.trim().toLowerCase()}`;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const fileIdx = args.indexOf('--file');
  const xlsxPath =
    fileIdx !== -1 && args[fileIdx + 1]
      ? path.resolve(process.cwd(), args[fileIdx + 1])
      : path.resolve(process.cwd(), 'data', '2025-26_CIDL_Player_Stats_cleaned.xlsx');

  if (!fs.existsSync(xlsxPath)) {
    throw new Error(`Workbook not found: ${xlsxPath}`);
  }

  console.log(`Reading workbook: ${xlsxPath}`);
  if (dryRun) console.log('--- DRY RUN MODE (no database writes) ---');
  if (force) console.log('--- FORCE MODE (will replace existing 2025-26 HistoricSeasonStat rows) ---');

  const wb = XLSX.readFile(xlsxPath);
  const ws = wb.Sheets['Skaters_2025_26'];
  if (!ws) throw new Error('Missing required sheet: "Skaters_2025_26"');
  const rows = XLSX.utils.sheet_to_json<SkaterRow>(ws, { defval: '' });

  console.log(`Loaded ${rows.length} skater rows from Skaters_2025_26`);

  const stats = {
    teamsMatched: 0,
    teamsCreated: 0,
    peopleMatchedExisting: 0,
    peopleCreated: 0,
    rostersCreated: 0,
    historicStatsCreated: 0,
    historicStatsUpdated: 0,
  };

  // Preload existing Neon People for cross-season matching
  const existingPeople = await db.orm.public.Person.all();
  const personByNameKey = new Map<string, number>();
  for (const p of existingPeople) {
    personByNameKey.set(normalizePersonKey(p.firstName, p.lastName), p.id);
  }

  // 1. Season
  let seasonId = -1;
  if (!dryRun) {
    let season = await db.orm.public.Season.where({ name: SEASON_NAME }).first();
    if (!season) {
      season = await db.orm.public.Season.create({
        name: SEASON_NAME,
        externalGameSheetId: SEASON_EXTERNAL_ID,
        startDate: new Date('2025-10-01T00:00:00-05:00'),
        endDate: new Date('2026-03-31T23:59:59-05:00'),
      });
      console.log(`Created Season: ${season.name} (id=${season.id})`);
    } else {
      console.log(`Matched existing Season: ${season.name} (id=${season.id})`);
    }
    seasonId = season.id;

    if (force) {
      const existingStats = await db.orm.public.HistoricSeasonStat.where({
        seasonId,
        sourceFile: SOURCE_FILE,
      }).all();
      for (const s of existingStats) {
        await db.orm.public.HistoricSeasonStat.where({ id: s.id }).delete();
      }
      console.log(`Cleared ${existingStats.length} prior HistoricSeasonStat rows`);
    }
  }

  // 2. Teams
  const teamIdByName = new Map<string, number>();
  async function getOrCreateTeam(name: string): Promise<number> {
    const cached = teamIdByName.get(name);
    if (cached) return cached;

    if (dryRun) {
      const fakeId = teamIdByName.size + 1;
      teamIdByName.set(name, fakeId);
      stats.teamsCreated++;
      return fakeId;
    }

    let team = await db.orm.public.Team.where({ seasonId, name }).first();
    if (!team) {
      team = await db.orm.public.Team.create({ seasonId, name });
      stats.teamsCreated++;
    } else {
      stats.teamsMatched++;
    }
    teamIdByName.set(name, team.id);
    return team.id;
  }

  // 3. People, RosterEntries, and HistoricSeasonStats
  let nextFakePersonId = 1_000_000;

  for (const row of rows) {
    const teamName = str(row.Team);
    const first = str(row.First);
    const last = str(row.Last);
    if (!teamName || !first || !last) continue;

    const jersey = str(row.Jersey) || null;
    const teamId = await getOrCreateTeam(teamName);
    const nameKey = normalizePersonKey(first, last);

    let personId = personByNameKey.get(nameKey);
    if (personId) {
      stats.peopleMatchedExisting++;
    } else if (dryRun) {
      personId = nextFakePersonId++;
      personByNameKey.set(nameKey, personId);
      stats.peopleCreated++;
    } else {
      const created = await db.orm.public.Person.create({
        firstName: first,
        lastName: last,
      });
      personId = created.id;
      personByNameKey.set(nameKey, personId);
      stats.peopleCreated++;
    }

    const gp = intOrZero(row.GP);
    const goals = intOrZero(row.G);
    const assists = intOrZero(row.A);
    const points = intOrZero(row.PTS);
    const pim = intOrZero(row.PIM);
    const ppGoals = intOrZero(row.PPG);
    const shGoals = intOrZero(row.SHG);
    const gwg = intOrZero(row.GWG);

    if (dryRun) {
      stats.rostersCreated++;
      stats.historicStatsCreated++;
      continue;
    }

    const existingRoster = await db.orm.public.RosterEntry.where({
      seasonId,
      teamId,
      personId,
    }).first();

    if (!existingRoster) {
      await db.orm.public.RosterEntry.create({
        seasonId,
        teamId,
        personId,
        role: 'SKATER',
        status: 'ACTIVE',
        jerseyNumber: jersey,
      });
      stats.rostersCreated++;
    }

    const existingStat = await db.orm.public.HistoricSeasonStat.where({
      seasonId,
      teamId,
      personId,
      isGoalie: false,
    }).first();

    const payload = {
      gamesPlayed: gp,
      goals,
      assists,
      points,
      pim,
      ppGoals,
      shGoals,
      gwg,
      sourceFile: SOURCE_FILE,
    };

    if (!existingStat) {
      await db.orm.public.HistoricSeasonStat.create({
        seasonId,
        teamId,
        personId,
        isGoalie: false,
        ...payload,
      });
      stats.historicStatsCreated++;
    } else {
      await db.orm.public.HistoricSeasonStat.where({ id: existingStat.id }).update(payload);
      stats.historicStatsUpdated++;
    }
  }

  console.log('\n2025-26 CIDL Skater Stats Import Summary:');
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