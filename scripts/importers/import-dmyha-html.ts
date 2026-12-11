// scripts/importers/import-dmyha-html.ts
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { db } from '../../src/prisma/db';

const DEFAULT_DIR = path.resolve(process.cwd(), 'data', 'ScrapedGames', 'combined2');
const REPORT_PATH = path.resolve(process.cwd(), 'scripts', 'importers', 'dmyha-audit-report.json');

// Reuse canonical name overrides & nickname matching from import-17-19-stats.ts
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
  for (const name of group) NICKNAME_LOOKUP.set(name, set);
}

// --- Types ---

interface ParsedSkater {
  jersey: string | null;
  firstName: string;
  lastName: string;
  goals: number;
  assists: number;
  points: number;
  shots: number | null;
  pim: number;
}

interface ParsedGoalie {
  jersey: string | null;
  firstName: string;
  lastName: string;
  isSubTag: boolean;
  minutes: number;
  sog: number;
  saves: number;
  ga: number;
  hasRecordedStats: boolean;
}

interface ParsedGoal {
  period: number;
  timeInPeriod: string;
  teamName: string;
  scorerName: string | null;
  assist1Name: string | null;
  assist2Name: string | null;
  isPowerPlay: boolean;
  isShortHanded: boolean;
  isEmptyNet: boolean;
  isPenaltyShot: boolean;
  isShootout: boolean;
}

interface ParsedGame {
  file: string;
  gameId: string;
  subseasonId: string | null;
  seasonYear: string | null;
  scheduledAt: Date | null;
  awayTeamName: string;
  homeTeamName: string;
  awayScore: number | null;
  homeScore: number | null;
  isFinal: boolean;
  awaySkaters: ParsedSkater[];
  homeSkaters: ParsedSkater[];
  awayGoalies: ParsedGoalie[];
  homeGoalies: ParsedGoalie[];
  goals: ParsedGoal[];
}

interface Discrepancy {
  file: string;
  externalGameId: string;
  matchup: string;
  season: string;
  type: 'SCORE_MISMATCH' | 'SKATER_DIFF' | 'GOALIE_DIFF' | 'GOAL_COUNT_DIFF';
  details: string;
}

// --- Helpers ---

function cleanTeamName(raw: string): string {
  return raw.replace(/^the\s+/i, '').trim();
}

function intOrZero(raw: string): number {
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isNaN(n) ? 0 : n;
}

function parseMinutes(raw: string): number {
  const s = raw.trim();
  if (!s) return 0;
  const parts = s.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length >= 2) return Number((parts[0] + parts[1] / 60).toFixed(2));
  return parts[0];
}

function cleanPlayerName(raw: string): { firstName: string; lastName: string; isSubTag: boolean } {
  let cleaned = raw.replace(/\s+/g, ' ').trim();
  const isSubTag = /-sub\b|\(sub\)|\bsub$/i.test(cleaned);
  cleaned = cleaned
    .replace(/-sub\b/gi, '')
    .replace(/\(sub\)/gi, '')
    .replace(/-g\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  const parts = cleaned.split(' ');
  const firstRaw = parts[0] ?? 'Unknown';
  const lastRaw = parts.slice(1).join(' ') || 'Unknown';
  const key = `${firstRaw.toLowerCase()}|${lastRaw.toLowerCase()}`;
  const [firstName, lastName] = NAME_OVERRIDES[key] ?? [firstRaw, lastRaw];
  return { firstName, lastName, isSubTag };
}

function parseOgDate(ogTitle: string): Date | null {
  // e.g. "Vicious Squirrels at Jesters - 2:00pm CDT, October 1st, 2017"
  const m = ogTitle.match(
    /-\s*(\d{1,2}:\d{2}\s*(?:am|pm))\s*(CDT|CST),\s*([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(\d{4})/i
  );
  if (!m) return null;
  const [, timeStr, tz, month, day, year] = m;
  const parsed = new Date(`${month} ${day}, ${year} ${timeStr} ${tz}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parsePeriodLabel(text: string): number {
  const s = text.trim().toUpperCase();
  if (s.startsWith('1')) return 1;
  if (s.startsWith('2')) return 2;
  if (s.startsWith('3')) return 3;
  if (s.includes('OT')) return 4;
  if (s.includes('SO')) return 5;
  const n = Number.parseInt(s, 10);
  return Number.isNaN(n) ? 1 : n;
}

function collectFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full));
    } else if (/\.(txt|html?)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

// --- HTML Parser ---

function parseHtmlGame(filePath: string): ParsedGame | null {
  const html = fs.readFileSync(filePath, 'utf-8');
  const $ = cheerio.load(html);

  const ogUrl = $('meta[property="og:url"]').attr('content') ?? '';
  const urlGameMatch = ogUrl.match(/\/game\/show\/(\d+)/);
  const urlSubseasonMatch = ogUrl.match(/subseason=(\d+)/);
  const fileGameMatch = path.basename(filePath).match(/^(\d+)/);

  const gameId = urlGameMatch?.[1] ?? fileGameMatch?.[1] ?? '';
  if (!gameId) return null;

  const subseasonId = urlSubseasonMatch?.[1] ?? null;
  const titleText = $('title').text().trim();
  const seasonYearMatch = titleText.match(/(20\d{2}-\d{2})/);
  const seasonYear = seasonYearMatch?.[1] ?? null;

  const ogTitle = $('meta[property="og:title"]').attr('content') ?? '';
  const scheduledAt = parseOgDate(ogTitle);

  const awayTeamName = cleanTeamName(
    $('#GameShowScoreboardSimple .game-header a.team-name').first().text() ||
      $('#GameShowScoreboardSimple table.line_score_v2 tbody tr').eq(0).find('td.team').text()
  );
  const homeTeamName = cleanTeamName(
    $('#GameShowScoreboardSimple .game-header a.team-name').last().text() ||
      $('#GameShowScoreboardSimple table.line_score_v2 tbody tr').eq(1).find('td.team').text()
  );

  if (!awayTeamName || !homeTeamName) return null;

  const awayScoreText = $('#GameShowScoreboardSimple .game-header-center .scores .away').text().trim();
  const homeScoreText = $('#GameShowScoreboardSimple .game-header-center .scores .home').text().trim();
  const awayScore = /^\d+$/.test(awayScoreText) ? Number.parseInt(awayScoreText, 10) : null;
  const homeScore = /^\d+$/.test(homeScoreText) ? Number.parseInt(homeScoreText, 10) : null;
  const statusText = $('#GameShowScoreboardSimple .game_info_bar_v2 .status').text().trim().toUpperCase();
  const isFinal = statusText.includes('FINAL') || (awayScore !== null && homeScore !== null);

  // Parse Scoring Summary
  const goals: ParsedGoal[] = [];
  const scoringHeader = $('h3').filter((_, el) => $(el).text().trim() === 'Scoring Summary').first();
  if (scoringHeader.length) {
    let currentPeriod = 1;
    scoringHeader.next('ul.scoring_summary').children('li').each((_, li) => {
      const $li = $(li);
      if ($li.hasClass('interval_row')) {
        currentPeriod = parsePeriodLabel($li.find('li').first().text());
        return;
      }
      const detailsText = $li.find('li.play_details').text().replace(/\s+/g, ' ').trim();
      if (!detailsText || /^NO SCORE$/i.test(detailsText)) return;

      const clock = $li.find('li.game_clock').text().trim() || '00:00';
      const teamName = cleanTeamName($li.find('li.team_name').text());
      const links = $li
        .find('li.play_details a')
        .map((_, a) => $(a).text().replace(/\s+/g, ' ').trim())
        .get();

      const lower = detailsText.toLowerCase();
      goals.push({
        period: currentPeriod,
        timeInPeriod: clock,
        teamName,
        scorerName: links[0] ?? null,
        assist1Name: links[1] ?? null,
        assist2Name: links[2] ?? null,
        isPowerPlay: /power\s*play|\(pp\)/i.test(lower),
        isShortHanded: /short\s*handed|\(sh\)/i.test(lower),
        isEmptyNet: /empty\s*net|\(en\)/i.test(lower),
        isPenaltyShot: /penalty\s*shot|\(ps\)/i.test(lower),
        isShootout: /shootout|\(so\)/i.test(lower),
      });
    });
  }

  // Parse Skater & Goalie Tables (merge duplicate skater rows per game)
  const parseSkatersFromTable = ($table: cheerio.Cheerio<any>): ParsedSkater[] => {
    const merged = new Map<string, ParsedSkater>();
    $table.find('tbody tr').each((_, tr) => {
      const tds = $(tr).find('td');
      if (tds.length < 7) return;
      const rawName = $(tds[1]).find('a').text().trim() || $(tds[1]).text().trim();
      if (!rawName) return;

      const { firstName, lastName } = cleanPlayerName(rawName);
      const key = `${firstName.toLowerCase()}|${lastName.toLowerCase()}`;
      const jersey = $(tds[0]).text().trim() || null;
      const g = intOrZero($(tds[2]).text());
      const a = intOrZero($(tds[3]).text());
      const pts = intOrZero($(tds[4]).text());
      const sog = intOrZero($(tds[5]).text());
      const pim = intOrZero($(tds[6]).text());

      const existing = merged.get(key);
      if (existing) {
        existing.goals += g;
        existing.assists += a;
        existing.points += pts;
        existing.shots = (existing.shots ?? 0) + sog || null;
        existing.pim += pim;
      } else {
        merged.set(key, {
          jersey,
          firstName,
          lastName,
          goals: g,
          assists: a,
          points: pts,
          shots: sog > 0 ? sog : null,
          pim,
        });
      }
    });
    return Array.from(merged.values());
  };

  const parseGoaliesFromTable = ($table: cheerio.Cheerio<any>): ParsedGoalie[] => {
    const list: ParsedGoalie[] = [];
    $table.find('tbody tr').each((_, tr) => {
      const tds = $(tr).find('td');
      if (tds.length < 6) return;
      const rawName = $(tds[1]).find('a').text().trim() || $(tds[1]).text().trim();
      if (!rawName) return;

      const { firstName, lastName, isSubTag } = cleanPlayerName(rawName);
      const jersey = $(tds[0]).text().trim() || null;
      const minutes = parseMinutes($(tds[2]).text());
      const sog = intOrZero($(tds[3]).text());
      const saves = intOrZero($(tds[4]).text());
      const ga = intOrZero($(tds[5]).text());
      const hasRecordedStats = minutes > 0 || sog > 0 || saves > 0 || ga > 0;

      list.push({ jersey, firstName, lastName, isSubTag, minutes, sog, saves, ga, hasRecordedStats });
    });
    return list;
  };

  let awaySkaters: ParsedSkater[] = [];
  let homeSkaters: ParsedSkater[] = [];
  let awayGoalies: ParsedGoalie[] = [];
  let homeGoalies: ParsedGoalie[] = [];

  $('h3.teamHeadline').each((_, h3) => {
    const heading = $(h3).text().replace(/\s+/g, ' ').trim();
    const $table = $(h3).next('table.player_stats-list');
    if (!$table.length) return;

    const isSkaters = /Skaters$/i.test(heading);
    const isGoalies = /Goalies$/i.test(heading);
    const tableTeam = cleanTeamName(heading.replace(/\s*(Skaters|Goalies)$/i, ''));

    const isAway = tableTeam.toLowerCase() === awayTeamName.toLowerCase();
    const isHome = tableTeam.toLowerCase() === homeTeamName.toLowerCase();

    if (isSkaters) {
      if (isAway && awaySkaters.length === 0) awaySkaters = parseSkatersFromTable($table);
      else if (isHome && homeSkaters.length === 0) homeSkaters = parseSkatersFromTable($table);
    } else if (isGoalies) {
      if (isAway && awayGoalies.length === 0) awayGoalies = parseGoaliesFromTable($table);
      else if (isHome && homeGoalies.length === 0) homeGoalies = parseGoaliesFromTable($table);
    }
  });

  return {
    file: path.basename(filePath),
    gameId,
    subseasonId,
    seasonYear,
    scheduledAt,
    awayTeamName,
    homeTeamName,
    awayScore,
    homeScore,
    isFinal,
    awaySkaters,
    homeSkaters,
    awayGoalies,
    homeGoalies,
    goals,
  };
}

// --- Main Audit & Import ---

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const overwrite = args.includes('--overwrite');
  const dirIdx = args.indexOf('--dir');
  const inputDir = dirIdx !== -1 && args[dirIdx + 1] ? path.resolve(args[dirIdx + 1]) : DEFAULT_DIR;

  if (!fs.existsSync(inputDir)) {
    throw new Error(`Directory not found: ${inputDir}`);
  }

  console.log(`Scanning HTML game sheets in: ${inputDir}`);
  console.log(
    apply
      ? overwrite
        ? '--- APPLY + OVERWRITE MODE (updating Neon including existing games) ---'
        : '--- APPLY MODE (populating missing games/stats only; skipping conflicts) ---'
      : '--- AUDIT / DRY-RUN MODE (no database writes; pass --apply to import) ---'
  );

  const files = collectFiles(inputDir);
  console.log(`Found ${files.length} HTML/TXT files.\n`);

  // Preload Neon tables
  const [seasons, teams, people, games, rosters, existingSkaters, existingGoalies, existingGoals] =
    await Promise.all([
      db.orm.public.Season.all(),
      db.orm.public.Team.all(),
      db.orm.public.Person.all(),
      db.orm.public.Game.all(),
      db.orm.public.RosterEntry.where({ role: 'GOALIE' }).all(),
      db.orm.public.GameSkaterStat.all(),
      db.orm.public.GameGoalieStat.all(),
      db.orm.public.GoalEvent.all(),
    ]);

  const seasonByExtId = new Map(seasons.filter((s) => s.externalGameSheetId).map((s) => [s.externalGameSheetId!, s]));
  const seasonByYear = new Map<string, (typeof seasons)[number]>();
  for (const s of seasons) {
    const m = s.name.match(/(20\d{2}-\d{2})/);
    if (m && !seasonByYear.has(m[1])) seasonByYear.set(m[1], s);
  }

  const gameByExtId = new Map(games.filter((g) => g.externalGameSheetId).map((g) => [g.externalGameSheetId!, g]));
  const teamBySeasonAndName = new Map(teams.map((t) => [`${t.seasonId}|${t.name.toLowerCase()}`, t]));

  const rosteredGoalieIdsByTeam = new Map<number, Set<number>>();
  for (const r of rosters) {
    const set = rosteredGoalieIdsByTeam.get(r.teamId) ?? new Set<number>();
    set.add(r.personId);
    rosteredGoalieIdsByTeam.set(r.teamId, set);
  }

  const skatersByGameId = new Map<number, typeof existingSkaters>();
  for (const s of existingSkaters) {
    const list = skatersByGameId.get(s.gameId) ?? [];
    list.push(s);
    skatersByGameId.set(s.gameId, list);
  }

  const goaliesByGameId = new Map<number, typeof existingGoalies>();
  for (const g of existingGoalies) {
    const list = goaliesByGameId.get(g.gameId) ?? [];
    list.push(g);
    goaliesByGameId.set(g.gameId, list);
  }

  const goalsByGameId = new Map<number, typeof existingGoals>();
  for (const ge of existingGoals) {
    const list = goalsByGameId.get(ge.gameId) ?? [];
    list.push(ge);
    goalsByGameId.set(ge.gameId, list);
  }

  // Person lookup (exact + nickname)
  const personByExactKey = new Map<string, { id: number; firstName: string; lastName: string }>();
  const peopleByLast = new Map<string, Array<{ id: number; firstName: string; lastName: string }>>();
  const indexPerson = (p: { id: number; firstName: string; lastName: string }) => {
    personByExactKey.set(`${p.firstName.toLowerCase()}|${p.lastName.toLowerCase()}`, p);
    const lKey = p.lastName.toLowerCase();
    const list = peopleByLast.get(lKey) ?? [];
    list.push(p);
    peopleByLast.set(lKey, list);
  };
  for (const p of people) indexPerson(p);

  let nextFakeId = 1_000_000;
  async function resolvePersonId(first: string, last: string): Promise<number> {
    const exactKey = `${first.toLowerCase()}|${last.toLowerCase()}`;
    const exact = personByExactKey.get(exactKey);
    if (exact) return exact.id;

    const nickSet = NICKNAME_LOOKUP.get(first.toLowerCase());
    if (nickSet) {
      const sameLast = peopleByLast.get(last.toLowerCase()) ?? [];
      const match = sameLast.find((p) => nickSet.has(p.firstName.toLowerCase()));
      if (match) {
        personByExactKey.set(exactKey, match);
        return match.id;
      }
    }

    if (!apply) {
      const fake = { id: nextFakeId++, firstName: first, lastName: last };
      indexPerson(fake);
      return fake.id;
    }

    const created = await db.orm.public.Person.create({ firstName: first, lastName: last });
    indexPerson(created);
    return created.id;
  }

  // Goalie precedence selector:
  // 1. Goalies with actual recorded stats (MIN/SOG/SV/GA > 0)
  // 2. Otherwise, rostered goalie for this team (from RosterEntry)
  // 3. Otherwise, first non-sub goalie listed (fallback to first listed)
  async function selectGoalies(
    teamId: number | null,
    candidates: ParsedGoalie[]
  ): Promise<Array<{ goalie: ParsedGoalie; personId: number; isSub: boolean }>> {
    if (candidates.length === 0) return [];
    const rosteredIds = teamId ? rosteredGoalieIdsByTeam.get(teamId) ?? new Set<number>() : new Set<number>();

    const resolved = await Promise.all(
      candidates.map(async (g) => {
        const personId = await resolvePersonId(g.firstName, g.lastName);
        const isRostered = rosteredIds.has(personId);
        return { goalie: g, personId, isRostered };
      })
    );

    const withStats = resolved.filter((r) => r.goalie.hasRecordedStats);
    if (withStats.length > 0) {
      return withStats.map((r) => ({
        goalie: r.goalie,
        personId: r.personId,
        isSub: r.goalie.isSubTag || (rosteredIds.size > 0 && !r.isRostered),
      }));
    }

    const rostered = resolved.find((r) => r.isRostered);
    if (rostered) {
      return [{ goalie: rostered.goalie, personId: rostered.personId, isSub: false }];
    }

    const nonSub = resolved.find((r) => !r.goalie.isSubTag) ?? resolved[0];
    return [{ goalie: nonSub.goalie, personId: nonSub.personId, isSub: nonSub.goalie.isSubTag }];
  }

  const discrepancies: Discrepancy[] = [];
  const summary = {
    filesParsed: 0,
    filesSkippedUnparseable: 0,
    matchedExistingGames: 0,
    missingGamesInNeon: 0,
    existingGamesWithoutStats: 0,
    existingGamesWithStats: 0,
    gamesPopulated: 0,
    discrepanciesFound: 0,
  };

  const processedGameIds = new Set<number>();

  for (const filePath of files) {
    const parsed = parseHtmlGame(filePath);
    if (!parsed) {
      summary.filesSkippedUnparseable++;
      continue;
    }
    summary.filesParsed++;

    const externalGameId = `dmyha-${parsed.gameId}`;
    const existingGame = gameByExtId.get(externalGameId);
    const matchup = `${parsed.awayTeamName} @ ${parsed.homeTeamName}`;
    const seasonLabel = parsed.seasonYear ?? parsed.subseasonId ?? 'Unknown';

    if (existingGame) {
        if (processedGameIds.has(existingGame.id)) continue;
      processedGameIds.add(existingGame.id);
      summary.matchedExistingGames++;

      // Compare scores
      if (
        parsed.isFinal &&
        existingGame.homeScore !== null &&
        existingGame.awayScore !== null &&
        (existingGame.homeScore !== parsed.homeScore || existingGame.awayScore !== parsed.awayScore)
      ) {
        discrepancies.push({
          file: parsed.file,
          externalGameId,
          matchup,
          season: seasonLabel,
          type: 'SCORE_MISMATCH',
          details: `Neon: ${existingGame.awayScore}-${existingGame.homeScore} vs HTML: ${parsed.awayScore}-${parsed.homeScore}`,
        });
      }

      const neonSkaters = skatersByGameId.get(existingGame.id) ?? [];
      const neonGoalies = goaliesByGameId.get(existingGame.id) ?? [];
      const neonGoals = goalsByGameId.get(existingGame.id) ?? [];
      const hasExistingStats = neonSkaters.length > 0 || neonGoalies.length > 0;

      if (hasExistingStats) {
        summary.existingGamesWithStats++;

        const htmlSkaterCount = parsed.awaySkaters.length + parsed.homeSkaters.length;
        if (neonSkaters.length !== htmlSkaterCount) {
          discrepancies.push({
            file: parsed.file,
            externalGameId,
            matchup,
            season: seasonLabel,
            type: 'SKATER_DIFF',
            details: `Neon has ${neonSkaters.length} skater rows vs HTML ${htmlSkaterCount}`,
          });
        }

        if (neonGoals.length !== parsed.goals.length) {
          discrepancies.push({
            file: parsed.file,
            externalGameId,
            matchup,
            season: seasonLabel,
            type: 'GOAL_COUNT_DIFF',
            details: `Neon has ${neonGoals.length} goal events vs HTML ${parsed.goals.length}`,
          });
        }

        if (!apply || !overwrite) continue;
      } else {
        summary.existingGamesWithoutStats++;
      }

      if (apply && parsed.isFinal && existingGame.homeTeamId && existingGame.awayTeamId) {
        if (overwrite) {
          for (const r of neonSkaters) await db.orm.public.GameSkaterStat.where({ id: r.id }).delete();
          for (const r of neonGoalies) await db.orm.public.GameGoalieStat.where({ id: r.id }).delete();
          for (const r of neonGoals) await db.orm.public.GoalEvent.where({ id: r.id }).delete();
        }

        const sides: Array<{
          teamId: number;
          skaters: ParsedSkater[];
          goalies: ParsedGoalie[];
          teamScore: number | null;
          oppScore: number | null;
        }> = [
          {
            teamId: existingGame.awayTeamId,
            skaters: parsed.awaySkaters,
            goalies: parsed.awayGoalies,
            teamScore: parsed.awayScore,
            oppScore: parsed.homeScore,
          },
          {
            teamId: existingGame.homeTeamId,
            skaters: parsed.homeSkaters,
            goalies: parsed.homeGoalies,
            teamScore: parsed.homeScore,
            oppScore: parsed.awayScore,
          },
        ];

        for (const side of sides) {
          // Deduplicate skaters by resolved personId (handles nickname variants in the same game)
          const skatersByPersonId = new Map<
            number,
            {
              jerseyNumber: string | null;
              goals: number;
              assists: number;
              points: number;
              pim: number;
              shots: number | null;
            }
          >();

          for (const s of side.skaters) {
            const personId = await resolvePersonId(s.firstName, s.lastName);
            const prev = skatersByPersonId.get(personId);
            if (prev) {
              prev.goals += s.goals;
              prev.assists += s.assists;
              prev.points += s.points;
              prev.pim += s.pim;
              prev.shots = (prev.shots ?? 0) + (s.shots ?? 0) || null;
              if (!prev.jerseyNumber && s.jersey) prev.jerseyNumber = s.jersey;
            } else {
              skatersByPersonId.set(personId, {
                jerseyNumber: s.jersey,
                goals: s.goals,
                assists: s.assists,
                points: s.points,
                pim: s.pim,
                shots: s.shots,
              });
            }
          }

          for (const [personId, s] of skatersByPersonId) {
            await db.orm.public.GameSkaterStat.create({
              gameId: existingGame.id,
              teamId: side.teamId,
              personId,
              jerseyNumber: s.jerseyNumber,
              goals: s.goals,
              assists: s.assists,
              points: s.points,
              pim: s.pim,
              ppGoals: 0,
              shGoals: 0,
              gwg: 0,
              shots: s.shots,
            });
          }

          const chosenGoalies = await selectGoalies(side.teamId, side.goalies);
          const seenGoalieIds = new Set<number>();
          for (const { goalie, personId, isSub } of chosenGoalies) {
            if (seenGoalieIds.has(personId)) continue;
            seenGoalieIds.add(personId);

            const hasShots = goalie.sog > 0 || goalie.saves > 0;
            const ga = goalie.hasRecordedStats ? goalie.ga : (side.oppScore ?? 0);
            let decision: 'WIN' | 'LOSS' | 'TIE' | null = null;
            if (side.teamScore !== null && side.oppScore !== null) {
              if (side.teamScore > side.oppScore) decision = 'WIN';
              else if (side.teamScore < side.oppScore) decision = 'LOSS';
              else decision = 'TIE';
            }

            await db.orm.public.GameGoalieStat.create({
              gameId: existingGame.id,
              teamId: side.teamId,
              personId,
              isSub,
              shotsAgainst: hasShots ? goalie.sog : null,
              saves: hasShots ? goalie.saves : null,
              goalsAgainst: ga,
              minutesPlayed: goalie.minutes > 0 ? goalie.minutes : null,
              decision,
            });
          }
        }

        // Insert GoalEvents
        for (const g of parsed.goals) {
          const teamId =
            g.teamName.toLowerCase() === parsed.homeTeamName.toLowerCase()
              ? existingGame.homeTeamId
              : existingGame.awayTeamId;
          const scorer = g.scorerName ? cleanPlayerName(g.scorerName) : null;
          const a1 = g.assist1Name ? cleanPlayerName(g.assist1Name) : null;
          const a2 = g.assist2Name ? cleanPlayerName(g.assist2Name) : null;

          await db.orm.public.GoalEvent.create({
            gameId: existingGame.id,
            teamId,
            period: g.period,
            timeInPeriod: g.timeInPeriod,
            scorerId: scorer ? await resolvePersonId(scorer.firstName, scorer.lastName) : null,
            assist1Id: a1 ? await resolvePersonId(a1.firstName, a1.lastName) : null,
            assist2Id: a2 ? await resolvePersonId(a2.firstName, a2.lastName) : null,
            isPowerPlay: g.isPowerPlay,
            isShortHanded: g.isShortHanded,
            isEmptyNet: g.isEmptyNet,
            isGameWinner: false,
            isPenaltyShot: g.isPenaltyShot,
            isShootout: g.isShootout,
          });
        }

        summary.gamesPopulated++;
      }
    } else {
      summary.missingGamesInNeon++;
    }
  }

  summary.discrepanciesFound = discrepancies.length;

  fs.writeFileSync(
    REPORT_PATH,
    JSON.stringify({ summary, discrepancies }, null, 2),
    'utf-8'
  );

  console.log('\nDMYHA HTML Audit & Import Summary:');
  console.table(summary);
  console.log(`\nDetailed discrepancy report saved to:\n  ${REPORT_PATH}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Import failed:', err);
    process.exit(1);
  });