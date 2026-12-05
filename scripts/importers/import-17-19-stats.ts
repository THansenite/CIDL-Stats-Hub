// scripts/importers/import-17-19-stats.ts
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { db } from '../../src/prisma/db';

const SOURCE_FILE = 'Historic_CIDLStats.xlsx';

const TEAM_MAP: Record<string, string> = {
  Bandit: 'Bandits',
  Bandts: 'Bandits',
  Bendrs: 'Benders',
  Blues: 'Blues',
  Gldfsh: 'Goldfish',
  Goose: 'Wild Goose',
  Iowin: 'Iowinds',
  Jestrs: 'Jesters',
  Kghts: 'Knights',
  Moose: 'Moose',
  Sqrls: 'Squirrels',
  Stmpde: 'Stampede',
  Voodoo: 'Voodoo',
  Wandrs: 'Wanderers',
  Wlvrns: 'Wolverines',
};

// Exact typo & canonical name overrides (lowercase "first|last" -> [First, Last])
const NAME_OVERRIDES: Record<string, [string, string]> = {
  'tony|hanson': ['Tony', 'Hansen'],
  'craig|fracken': ['Craig', 'Fraaken'],
  'zach|bichetto': ['Zach', 'Brichetto'],
  'zack|brichetto': ['Zach', 'Brichetto'],
  'zachary|brichetto': ['Zach', 'Brichetto'],
  'rich|pentico': ['Rich', 'Pentico'],
  'richard|pentico': ['Rich', 'Pentico'],
  'nick|foster': ['Nick', 'Foster'],
  'nicholas|foster': ['Nick', 'Foster'],
};

// Nickname groups used to match against existing Neon Person records with the same last name
const NICKNAME_GROUPS: string[][] = [
  ['chris', 'christopher'],
  ['jeff', 'jeffrey'],
  ['nick', 'nicholas'],
  ['rich', 'richard', 'rick'],
  ['steve', 'stephen', 'steven'],
  ['tim', 'timothy'],
  ['zach', 'zack', 'zachary'],
  ['mike', 'michael'],
  ['dave', 'david'],
  ['dan', 'daniel', 'danny'],
  ['matt', 'matthew'],
  ['rob', 'robert', 'bob'],
  ['tom', 'thomas', 'tommy'],
  ['joe', 'joseph'],
  ['jim', 'james'],
  ['jake', 'jacob'],
  ['ben', 'benjamin'],
  ['alex', 'alexander'],
  ['sam', 'samuel', 'samantha'],
  ['tony', 'anthony'],
  ['doug', 'douglas'],
  ['brad', 'bradley'],
  ['greg', 'gregory'],
  ['jon', 'jonathan'],
  ['josh', 'joshua'],
  ['nate', 'nathan'],
  ['luke', 'lucas'],
];

const NICKNAME_LOOKUP = new Map<string, Set<string>>();
for (const group of NICKNAME_GROUPS) {
  const set = new Set(group);
  for (const name of group) {
    NICKNAME_LOOKUP.set(name, set);
  }
}

// --- Helpers ---

function str(val: unknown): string {
  return val === undefined || val === null ? '' : String(val).trim();
}

function intOrZero(val: unknown): number {
  const s = str(val);
  if (!/^-?\d+$/.test(s)) return 0;
  return Number.parseInt(s, 10);
}

function titleCase(s: string): string {
  if (!s) return s;
  if (s === s.toLowerCase()) {
    return s.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return s;
}

function normalizeTeam(raw: string): string {
  const cleaned = raw.replace(/^the\s+/i, '').trim();
  return TEAM_MAP[cleaned] ?? cleaned;
}

function canonicalName(rawFirst: string, rawLast: string): [string, string] {
  const f = titleCase(rawFirst.trim());
  const l = titleCase(rawLast.trim());
  const key = `${f.toLowerCase()}|${l.toLowerCase()}`;
  return NAME_OVERRIDES[key] ?? [f, l];
}

/**
 * Parses goalie minutes strings like "1412:00:00", "1338:59:00", "58:00:00", or "0:00".
 * In these sheets, MM:SS was stored as HH:MM:SS in Excel, so the leading number is total minutes.
 */
function parseGoalieMinutes(raw: string): number {
  const s = raw.trim();
  if (!s) return 0;
  const parts = s.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length >= 2) {
    // e.g. "1338:59:00" -> 1338 mins + 59/60 mins
    return parts[0] + parts[1] / 60;
  }
  return parts[0];
}

function readRawRows(wb: XLSX.WorkBook, sheetName: string): string[][] {
  const ws = wb.Sheets[sheetName];
  if (!ws) throw new Error(`Missing sheet "${sheetName}" in workbook`);
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: false,
    defval: '',
  });
  return rows.slice(1).map((r) => r.map(str));
}

// --- Main Importer ---

interface SeasonConfig {
  seasonName: string;
  externalId: string;
  startDate: Date;
  endDate: Date;
  skaterSheet: string;
  goalieSheet: string;
}

const SEASONS: SeasonConfig[] = [
  {
    seasonName: '2017-18 CIDL Winter',
    externalId: 'cidl-2017-18',
    startDate: new Date('2017-10-01T00:00:00-05:00'),
    endDate: new Date('2018-03-31T23:59:59-05:00'),
    skaterSheet: '2017-18',
    goalieSheet: '2017-18_Goalies',
  },
  {
    seasonName: '2018-19 CIDL Winter',
    externalId: 'cidl-2018-19',
    startDate: new Date('2018-10-01T00:00:00-05:00'),
    endDate: new Date('2019-03-31T23:59:59-05:00'),
    skaterSheet: '2018-19',
    goalieSheet: '2018-19_Goalies',
  },
];

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const fileIdx = args.indexOf('--file');
  const xlsxPath =
    fileIdx !== -1 && args[fileIdx + 1]
      ? path.resolve(process.cwd(), args[fileIdx + 1])
      : path.resolve(process.cwd(), 'data', SOURCE_FILE);

  if (!fs.existsSync(xlsxPath)) {
    throw new Error(`Workbook not found: ${xlsxPath}`);
  }

  console.log(`Reading workbook: ${xlsxPath}`);
  if (dryRun) console.log('--- DRY RUN MODE (no database writes) ---');
  if (force) console.log('--- FORCE MODE (will replace existing 17-18 & 18-19 HistoricSeasonStat rows) ---');

  const wb = XLSX.readFile(xlsxPath);

  // Preload existing Neon People for exact + nickname matching
  const existingPeople = await db.orm.public.Person.all();
  const personByExactKey = new Map<string, { id: number; firstName: string; lastName: string }>();
  const peopleByLast = new Map<string, Array<{ id: number; firstName: string; lastName: string }>>();

  function indexPerson(p: { id: number; firstName: string; lastName: string }) {
    const exactKey = `${p.firstName.toLowerCase()}|${p.lastName.toLowerCase()}`;
    personByExactKey.set(exactKey, p);
    const lKey = p.lastName.toLowerCase();
    const list = peopleByLast.get(lKey) ?? [];
    list.push(p);
    peopleByLast.set(lKey, list);
  }
  for (const p of existingPeople) indexPerson(p);

  const stats = {
    teamsMatched: 0,
    teamsCreated: 0,
    peopleMatchedExact: 0,
    peopleMatchedNickname: 0,
    peopleCreated: 0,
    rostersCreated: 0,
    skaterStatsCreated: 0,
    goalieStatsCreated: 0,
    goalieSubsSkippedZero: 0,
  };
  const nicknameMatchLog: string[] = [];
  let nextFakePersonId = 1_000_000;

  async function resolvePerson(rawFirst: string, rawLast: string): Promise<number> {
    const [first, last] = canonicalName(rawFirst, rawLast);
    const exactKey = `${first.toLowerCase()}|${last.toLowerCase()}`;

    const exact = personByExactKey.get(exactKey);
    if (exact) {
      stats.peopleMatchedExact++;
      return exact.id;
    }

    // Check nickname variants against existing Neon records with the same last name
    const nickSet = NICKNAME_LOOKUP.get(first.toLowerCase());
    if (nickSet) {
      const sameLast = peopleByLast.get(last.toLowerCase()) ?? [];
      const nickMatch = sameLast.find((p) => nickSet.has(p.firstName.toLowerCase()));
      if (nickMatch) {
        stats.peopleMatchedNickname++;
        nicknameMatchLog.push(`${first} ${last} -> ${nickMatch.firstName} ${nickMatch.lastName} (id=${nickMatch.id})`);
        // Cache under this key too so we don't log repeatedly
        personByExactKey.set(exactKey, nickMatch);
        return nickMatch.id;
      }
    }

    if (dryRun) {
      const fake = { id: nextFakePersonId++, firstName: first, lastName: last };
      indexPerson(fake);
      stats.peopleCreated++;
      return fake.id;
    }

    const created = await db.orm.public.Person.create({
      firstName: first,
      lastName: last,
    });
    indexPerson(created);
    stats.peopleCreated++;
    return created.id;
  }

  for (const cfg of SEASONS) {
    console.log(`\n=== Processing ${cfg.seasonName} ===`);

    let seasonId = -1;
    if (!dryRun) {
      let season = await db.orm.public.Season.where({ name: cfg.seasonName }).first();
      if (!season) {
        season = await db.orm.public.Season.create({
          name: cfg.seasonName,
          externalGameSheetId: cfg.externalId,
          startDate: cfg.startDate,
          endDate: cfg.endDate,
        });
        console.log(`Created Season: ${season.name} (id=${season.id})`);
      } else {
        console.log(`Matched existing Season: ${season.name} (id=${season.id})`);
      }
      seasonId = season.id;

      if (force) {
        const oldStats = await db.orm.public.HistoricSeasonStat.where({
          seasonId,
          sourceFile: SOURCE_FILE,
        }).all();
        for (const s of oldStats) {
          await db.orm.public.HistoricSeasonStat.where({ id: s.id }).delete();
        }
        console.log(`Cleared ${oldStats.length} prior HistoricSeasonStat rows`);
      }
    }

    const teamIdByName = new Map<string, number>();
    async function getOrCreateTeam(rawTeam: string): Promise<number> {
      const name = normalizeTeam(rawTeam);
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

    // --- 1. Skaters ---
    // Columns: [0]=#, [1]=First, [2]=Last, [3]=TEAM, [4]=GP, [5]=G, [6]=A, [7]=PTS,
    //          [8]=SOG, [9]=SOG%, [10]=PPG, [11]=PPA, [12]=SH, [13]=SHA, [14]=PEN, [15]=PIM, [16]=GW
    const skaterRows = readRawRows(wb, cfg.skaterSheet);
    console.log(`Loaded ${skaterRows.length} skater rows from "${cfg.skaterSheet}"`);

    for (const r of skaterRows) {
      const first = r[1];
      const last = r[2];
      const rawTeam = r[3];
      if (!first || !last || !rawTeam) continue;

      const jersey = r[0] || null;
      const teamId = await getOrCreateTeam(rawTeam);
      const personId = await resolvePerson(first, last);

      const gp = intOrZero(r[4]);
      const goals = intOrZero(r[5]);
      const assists = intOrZero(r[6]);
      const points = intOrZero(r[7]);
      const ppGoals = intOrZero(r[10]);
      const shGoals = intOrZero(r[12]);
      const pim = intOrZero(r[15]);
      const gwg = intOrZero(r[16]);

      if (dryRun) {
        stats.rostersCreated++;
        stats.skaterStatsCreated++;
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
        stats.skaterStatsCreated++;
      } else {
        await db.orm.public.HistoricSeasonStat.where({ id: existingStat.id }).update(payload);
      }
    }

    // --- 2. Goalies ---
    // Columns: [0]=#, [1]=First, [2]=Last, [3]=TEAM, [4]=GP(raw), [5]=MIN,
    //          [6]=W, [7]=L, [8]=T, [9]=SOL, [10]=SOG, [11]=SV, [12]=GA, [13]=GAA, [14]=SV%, [15]=SO
    const goalieRows = readRawRows(wb, cfg.goalieSheet);
    console.log(`Loaded ${goalieRows.length} goalie rows from "${cfg.goalieSheet}"`);

    interface ParsedGoalie {
      jersey: string | null;
      first: string;
      last: string;
      teamName: string;
      minutes: number;
      gp: number;
      wins: number;
      losses: number;
      ties: number;
      sog: number;
      saves: number;
      ga: number;
      shutouts: number;
    }

    const goaliesByTeam = new Map<string, ParsedGoalie[]>();

    for (const r of goalieRows) {
      const first = r[1];
      const last = r[2];
      const rawTeam = r[3];
      if (!first || !last || !rawTeam) continue;

      const minutes = parseGoalieMinutes(r[5]);
      const sog = intOrZero(r[10]);

      // Skip 0-minute, 0-shot sub rows (keeps Rich Pentico on Stmpde who has 0 min & 22 SOG)
      if (minutes === 0 && sog === 0) {
        stats.goalieSubsSkippedZero++;
        continue;
      }

      const gp = minutes > 0 ? Math.max(1, Math.round(minutes / 58)) : 1;
      const teamName = normalizeTeam(rawTeam);

      const entry: ParsedGoalie = {
        jersey: r[0] || null,
        first,
        last,
        teamName,
        minutes,
        gp,
        wins: intOrZero(r[6]),
        losses: intOrZero(r[7]),
        ties: intOrZero(r[8]) + intOrZero(r[9]),
        sog,
        saves: intOrZero(r[11]),
        ga: intOrZero(r[12]),
        shutouts: intOrZero(r[15]),
      };

      const list = goaliesByTeam.get(teamName) ?? [];
      list.push(entry);
      goaliesByTeam.set(teamName, list);
    }

    for (const [teamName, glist] of goaliesByTeam.entries()) {
      // Highest minutes (then GP) = rostered starter; all others = sub (no RosterEntry)
      glist.sort((a, b) => b.minutes - a.minutes || b.gp - a.gp);
      const teamId = await getOrCreateTeam(teamName);

      for (let i = 0; i < glist.length; i++) {
        const g = glist[i];
        const isStarter = i === 0;
        const personId = await resolvePerson(g.first, g.last);

        if (dryRun) {
          if (isStarter) stats.rostersCreated++;
          stats.goalieStatsCreated++;
          continue;
        }

        if (isStarter) {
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
              role: 'GOALIE',
              status: 'ACTIVE',
              jerseyNumber: g.jersey,
            });
            stats.rostersCreated++;
          }
        }

        const existingStat = await db.orm.public.HistoricSeasonStat.where({
          seasonId,
          teamId,
          personId,
          isGoalie: true,
        }).first();

        const payload = {
          gamesPlayed: g.gp,
          wins: g.wins,
          losses: g.losses,
          ties: g.ties,
          goalsAgainst: g.ga,
          saves: g.saves,
          shutouts: g.shutouts,
          sourceFile: SOURCE_FILE,
        };

        if (!existingStat) {
          await db.orm.public.HistoricSeasonStat.create({
            seasonId,
            teamId,
            personId,
            isGoalie: true,
            ...payload,
          });
          stats.goalieStatsCreated++;
        } else {
          await db.orm.public.HistoricSeasonStat.where({ id: existingStat.id }).update(payload);
        }
      }
    }
  }

  if (nicknameMatchLog.length > 0) {
    console.log('\nNickname matches resolved against existing Neon Person records:');
    for (const line of nicknameMatchLog) console.log('  -', line);
  }

  console.log('\n2017-18 & 2018-19 CIDL Import Summary:');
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