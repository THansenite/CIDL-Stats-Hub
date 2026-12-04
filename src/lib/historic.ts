// src/lib/historic.ts
import { db } from '@/prisma/db';

export interface AllTimeTeamStanding {
  teamName: string;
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

export interface HistoricData {
  totalSeasons: number;
  totalGames: number;
  standings: AllTimeTeamStanding[];
}

function normalizeKey(name: string): string {
  return name.trim().toLowerCase();
}

export async function getAllTimeStandings(): Promise<HistoricData> {
  const [seasons, teams, allFinalGames, allSkaterStats] = await Promise.all([
    db.orm.public.Season.all(),
    db.orm.public.Team.all(),
    db.orm.public.Game.where({ status: 'FINAL' }).all(),
    db.orm.public.GameSkaterStat.all(),
  ]);

  // Exclude practice games from all-time records
  const finalGames = allFinalGames.filter((g) => g.gameType !== 'PRACTICE');
  const finalGameIds = new Set(finalGames.map((g) => g.id));

  // Map each Team.id to its normalized name and seasonId
  const teamById = new Map(teams.map((t) => [t.id, t]));

  // Track cumulative stats + distinct seasons per normalized team name
  const accMap = new Map<
    string,
    AllTimeTeamStanding & { seasonIds: Set<number> }
  >();

  for (const t of teams) {
    const key = normalizeKey(t.name);
    let entry = accMap.get(key);
    if (!entry) {
      entry = {
        teamName: t.name.trim(),
        seasonsPlayed: 0,
        gp: 0,
        w: 0,
        l: 0,
        t: 0,
        pts: 0,
        ptsPct: 0,
        gf: 0,
        ga: 0,
        diff: 0,
        pim: 0,
        winPct: 0,
        gfPerGame: 0,
        gaPerGame: 0,
        seasonIds: new Set<number>(),
      };
      accMap.set(key, entry);
    }
    entry.seasonIds.add(t.seasonId);
  }

  // Aggregate game results across all seasons
  for (const g of finalGames) {
    if (!g.homeTeamId || !g.awayTeamId) continue;
    const homeTeam = teamById.get(g.homeTeamId);
    const awayTeam = teamById.get(g.awayTeamId);
    if (!homeTeam || !awayTeam) continue;

    const home = accMap.get(normalizeKey(homeTeam.name));
    const away = accMap.get(normalizeKey(awayTeam.name));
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

  // Aggregate cumulative PIM from box scores for all non-practice FINAL games
  for (const s of allSkaterStats) {
    if (!finalGameIds.has(s.gameId)) continue;
    const team = teamById.get(s.teamId);
    if (!team) continue;

    const entry = accMap.get(normalizeKey(team.name));
    if (entry) {
      entry.pim += s.pim;
    }
  }

  // Finalize derived metrics and sort: PTS (desc) -> W (desc) -> GF (desc)
  const standings: AllTimeTeamStanding[] = Array.from(accMap.values())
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

  return {
    totalSeasons: seasons.length,
    totalGames: finalGames.length,
    standings,
  };
}