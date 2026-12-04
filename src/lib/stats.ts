// src/lib/stats.ts
import { db } from '@/prisma/db';

const ACTIVE_SEASON_EXTERNAL_ID = '15916';
const REGULATION_MINUTES = 54; // 3 x 18-minute periods

export interface SeasonOption {
  id: number;
  name: string;
}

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

export async function getLeagueDashboardData(requestedSeasonId?: number) {
  // 1. Load all seasons (newest first) and resolve the selected season
  const allSeasons = await db.orm.public.Season.all();
  const seasons: SeasonOption[] = [...allSeasons]
    .sort((a, b) => b.name.localeCompare(a.name))
    .map((s) => ({ id: s.id, name: s.name }));

  const season =
    (requestedSeasonId
      ? allSeasons.find((s) => s.id === requestedSeasonId)
      : undefined) ??
    allSeasons.find((s) => s.externalGameSheetId === ACTIVE_SEASON_EXTERNAL_ID) ??
    allSeasons[0];

  if (!season) {
    return {
      seasonName: 'No Season Found',
      selectedSeasonId: 0,
      seasons: [] as SeasonOption[],
      standingsByDivision: {} as Record<string, TeamStanding[]>,
      skaterLeaders: [] as SkaterLeader[],
      goalieLeaders: [] as GoalieLeader[],
      finalGamesCount: 0,
    };
  }

  // 2. Fetch season entities in parallel
  const [divisions, teams, allFinalGames, people] = await Promise.all([
    db.orm.public.Division.where({ seasonId: season.id }).all(),
    db.orm.public.Team.where({ seasonId: season.id }).all(),
    db.orm.public.Game.where({ seasonId: season.id, status: 'FINAL' }).all(),
    db.orm.public.Person.all(),
  ]);

  // Exclude practice games from standings, game counts, and leaderboards
  const finalGames = allFinalGames.filter((g) => g.gameType !== 'PRACTICE');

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

  // 4. Load box score stats for all non-practice FINAL games in this season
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
    (a, b) => b.pts - a.pts || b.g - a.g || b.a - a.a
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
    selectedSeasonId: season.id,
    seasons,
    standingsByDivision,
    skaterLeaders,
    goalieLeaders,
    finalGamesCount: finalGames.length,
  };
}