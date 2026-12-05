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