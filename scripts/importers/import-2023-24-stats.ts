// scripts/importers/import-2023-24-stats.ts
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { db } from '../../src/prisma/db';

const SEASON_NAME = '2023-24 CIDL Winter';
const SOURCE_FILE = '2023-24-Player-Stats.xlsx';

interface SkaterRow {
  Division?: string;
  Team?: string;
  Jersey?: number | string;
  First?: string;
  Last?: string;
  Role?: string;
  GP?: number | string;
  G?: number | string;
  A?: number | string;
  PTS?: number | string;
  PPG?: number | string;
  PPA?: number | string;
  SHG?: number | string;
  SHA?: number | string;
  PEN?: number | string;
  PIM?: number | string;
  GWG?: number | string;
}

function str(val: unknown): string {
  return val === undefined || val === null ? '' : String(val).trim();
}

function intOrNull(val: unknown): number | null {
  const s = str(val);
  if (!/^-?\d+$/.test(s)) return null;
  return Number.parseInt(s, 10);
}

function cleanTeamName(raw: string): string {
  return raw.replace(/^the\s+/i, '').trim();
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
      : path.resolve(process.cwd(), 'data', '2023-24_CIDL_Player_Stats_cleaned.xlsx');

  if (!fs.existsSync(xlsxPath)) {
    throw new Error(`Workbook not found: ${xlsxPath}`);
  }

  console.log(`Reading workbook: ${xlsxPath}`);
  if (dryRun) console.log('--- DRY RUN MODE (no database writes) ---');
  if (force) console.log('--- FORCE MODE (will replace existing 2023-24 HistoricSeasonStat rows) ---');

  const wb = XLSX.readFile(xlsxPath);
  const ws = wb.Sheets['All_Skaters'];
  if (!ws) throw new Error('Missing required sheet: "All_Skaters"');
  const rows = XLSX.utils.sheet_to_json<SkaterRow>(ws, { defval: '' });

  console.log(`Loaded ${rows.length} skater rows from All_Skaters`);

  const stats = {
    divisionsCreated: 0,
    teamsMatched: 0,
    teamsCreated: 0,
    peopleMatchedExisting: 0,
    peopleCreated: 0,
    rostersCreated: 0,
    historicStatsCreated: 0,
    historicStatsUpdated: 0,
  };

  // Preload existing People for cross-season matching
  const existingPeople = await db.orm.public.Person.all();
  const personByNameKey = new Map<string, number>();
  for (const p of existingPeople) {
    personByNameKey.set(normalizePersonKey(p.firstName, p.lastName), p.id);
  }

  // 1. Find or create Season
  let seasonId = -1;
  if (!dryRun) {
    let season = await db.orm.public.Season.where({ name: SEASON_NAME }).first();
    if (!season) {
      season = await db.orm.public.Season.create({
        name: SEASON_NAME,
        externalGameSheetId: 'cidl-2023-24',
        startDate: new Date('2023-11-01T00:00:00-05:00'),
        endDate: new Date('2024-03-31T23:59:59-05:00'),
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

  // 2. Divisions (D1, D2, D3)
  const divisionIdByName = new Map<string, number>();
  for (const divName of ['D1', 'D2', 'D3']) {
    if (dryRun) {
      divisionIdByName.set(divName, divisionIdByName.size + 1);
      stats.divisionsCreated++;
      continue;
    }
    let div = await db.orm.public.Division.where({ seasonId, name: divName }).first();
    if (!div) {
      div = await db.orm.public.Division.create({
        seasonId,
        name: divName,
        externalGameSheetId: `cidl-2023-24-${divName.toLowerCase()}`,
      });
      stats.divisionsCreated++;
    }
    divisionIdByName.set(divName, div.id);
  }

  // 3. Teams (match existing 2023-24 teams and backfill divisionId)
  const teamIdByName = new Map<string, number>();
  async function getOrCreateTeam(rawName: string, divName: string): Promise<number> {
    const name = cleanTeamName(rawName);
    const cached = teamIdByName.get(name);
    if (cached) return cached;

    const divisionId = divisionIdByName.get(divName) ?? null;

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
    } else {
      stats.teamsMatched++;
      if (divisionId && team.divisionId !== divisionId) {
        await db.orm.public.Team.where({ id: team.id }).update({ divisionId });
      }
    }
    teamIdByName.set(name, team.id);
    return team.id;
  }

  // 4. People, RosterEntries, and HistoricSeasonStats
  let nextFakePersonId = 1_000_000;

  for (const row of rows) {
    const divName = str(row.Division);
    const teamName = cleanTeamName(str(row.Team));
    const first = str(row.First);
    const last = str(row.Last);
    if (!teamName || !first || !last) continue;

    const jersey = str(row.Jersey) || null;
    const isGoalie = str(row.Role).toUpperCase() === 'GOALIE';
    const teamId = await getOrCreateTeam(teamName, divName);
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

    const gp = intOrNull(row.GP) ?? 0;
    const goals = intOrNull(row.G) ?? 0;
    const assists = intOrNull(row.A) ?? 0;
    const points = intOrNull(row.PTS) ?? goals + assists;
    const pim = intOrNull(row.PIM) ?? 0;
    const ppGoals = intOrNull(row.PPG);
    const shGoals = intOrNull(row.SHG);
    const gwg = intOrNull(row.GWG);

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
        role: isGoalie ? 'GOALIE' : 'SKATER',
        status: 'ACTIVE',
        jerseyNumber: jersey,
      });
      stats.rostersCreated++;
    }

    const existingStat = await db.orm.public.HistoricSeasonStat.where({
      seasonId,
      teamId,
      personId,
    }).first();

    const divisionId = divisionIdByName.get(divName) ?? null;

    const statPayload = {
      divisionId,
      isGoalie,
      gamesPlayed: gp,
      goals,
      assists,
      points,
      pim,
      sourceFile: SOURCE_FILE,
    };

    if (!existingStat) {
      await db.orm.public.HistoricSeasonStat.create({
        seasonId,
        teamId,
        personId,
        ...statPayload,
      });
      stats.historicStatsCreated++;
    } else {
      await db.orm.public.HistoricSeasonStat.where({ id: existingStat.id }).update(statPayload);
      stats.historicStatsUpdated++;
    }
  }

  console.log('\n2023-24 CIDL Skater Stats Import Summary:');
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