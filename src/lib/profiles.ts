// src/lib/profiles.ts
import { db } from '@/prisma/db';

export interface TeamRosterSkater {
  personId: number;
  name: string;
  jerseyNumber: string | null;
  role: string;
  status: string;
  gp: number;
  g: number;
  a: number;
  pts: number;
  pim: number;
}

export interface TeamRosterGoalie {
  personId: number;
  name: string;
  isSub: boolean;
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

export interface TeamGameLogRow {
  gameId: number;
  scheduledAt: string | null;
  opponentId: number | null;
  opponentName: string;
  isHome: boolean;
  status: string;
  teamScore: number | null;
  opponentScore: number | null;
  result: 'W' | 'L' | 'T' | null;
}

export interface TeamProfileData {
  id: number;
  name: string;
  seasonName: string;
  divisionName: string;
  record: {
    gp: number;
    w: number;
    l: number;
    t: number;
    pts: number;
    gf: number;
    ga: number;
    diff: number;
  };
  skaters: TeamRosterSkater[];
  goalies: TeamRosterGoalie[];
  games: TeamGameLogRow[];
}

export interface PlayerSkaterGameLog {
  gameId: number;
  scheduledAt: string | null;
  teamId: number;
  teamName: string;
  opponentId: number | null;
  opponentName: string;
  goals: number;
  assists: number;
  points: number;
  pim: number;
  ppGoals: number;
  gwg: number;
}

export interface PlayerGoalieGameLog {
  gameId: number;
  scheduledAt: string | null;
  teamId: number;
  teamName: string;
  opponentId: number | null;
  opponentName: string;
  isSub: boolean;
  decision: string | null;
  minutesPlayed: number | null;
  shotsAgainst: number | null;
  saves: number | null;
  goalsAgainst: number;
  svPct: number | null;
}

export interface PlayerProfileData {
  id: number;
  name: string;
  isGoalieSubList: boolean;
  rosters: Array<{
    seasonName: string;
    teamId: number;
    teamName: string;
    divisionName: string;
    jerseyNumber: string | null;
    role: string;
    status: string;
  }>;
  skaterTotals: {
    gp: number;
    g: number;
    a: number;
    pts: number;
    ppg: number;
    gwg: number;
    pim: number;
  } | null;
  goalieTotals: {
    gp: number;
    w: number;
    l: number;
    t: number;
    sa: number;
    sv: number;
    ga: number;
    svPct: number | null;
    gaa: number | null;
  } | null;
  skaterGameLog: PlayerSkaterGameLog[];
  goalieGameLog: PlayerGoalieGameLog[];
}

function classifyDecision(
  decision: string | null | undefined
): 'W' | 'L' | 'T' | null {
  if (!decision) return null;
  const d = decision.toUpperCase();
  if (d === 'W' || d === 'WIN') return 'W';
  if (d === 'L' || d === 'LOSS') return 'L';
  if (d === 'T' || d === 'TIE' || d === 'OTL' || d === 'OT_LOSS') return 'T';
  return null;
}

export async function getTeamProfile(teamId: number): Promise<TeamProfileData | null> {
  const team = await db.orm.public.Team.where({ id: teamId }).first();
  if (!team) return null;

  const [season, division, allTeams, people, rosterEntries, games, skaterStats, goalieStats] =
    await Promise.all([
      db.orm.public.Season.where({ id: team.seasonId }).first(),
      team.divisionId
        ? db.orm.public.Division.where({ id: team.divisionId }).first()
        : null,
      db.orm.public.Team.where({ seasonId: team.seasonId }).all(),
      db.orm.public.Person.all(),
      db.orm.public.RosterEntry.where({ teamId: team.id }).all(),
      db.orm.public.Game.where({ seasonId: team.seasonId }).all(),
      db.orm.public.GameSkaterStat.where({ teamId: team.id }).all(),
      db.orm.public.GameGoalieStat.where({ teamId: team.id }).all(),
    ]);

  const teamById = new Map(allTeams.map((t) => [t.id, t]));
  const personById = new Map(
    people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()])
  );

  // Team games + record
  const teamGames = games
    .filter((g) => g.homeTeamId === team.id || g.awayTeamId === team.id)
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
      return ta - tb;
    });

  const record = { gp: 0, w: 0, l: 0, t: 0, pts: 0, gf: 0, ga: 0, diff: 0 };

  const gameLog: TeamGameLogRow[] = teamGames.map((g) => {
    const isHome = g.homeTeamId === team.id;
    const opponentId = isHome ? g.awayTeamId ?? null : g.homeTeamId ?? null;
    const opponentName = opponentId
      ? teamById.get(opponentId)?.name ?? 'TBD'
      : 'TBD';
    const teamScore = isHome ? g.homeScore ?? null : g.awayScore ?? null;
    const opponentScore = isHome ? g.awayScore ?? null : g.homeScore ?? null;

    let result: 'W' | 'L' | 'T' | null = null;
    if (g.status === 'FINAL' && teamScore !== null && opponentScore !== null) {
      record.gp += 1;
      record.gf += teamScore;
      record.ga += opponentScore;
      if (teamScore > opponentScore) {
        record.w += 1;
        record.pts += 2;
        result = 'W';
      } else if (teamScore < opponentScore) {
        record.l += 1;
        result = 'L';
      } else {
        record.t += 1;
        record.pts += 1;
        result = 'T';
      }
    }

    return {
      gameId: g.id,
      scheduledAt: g.scheduledAt ? new Date(g.scheduledAt).toISOString() : null,
      opponentId,
      opponentName,
      isHome,
      status: g.status,
      teamScore,
      opponentScore,
      result,
    };
  });

  record.diff = record.gf - record.ga;

  // Aggregate skater stats (seeded from RosterEntry so 0-GP rostered players still appear)
  const skaterMap = new Map<number, TeamRosterSkater>();
  for (const r of rosterEntries) {
    if (r.role === 'GOALIE') continue;
    skaterMap.set(r.personId, {
      personId: r.personId,
      name: personById.get(r.personId) ?? `Player #${r.personId}`,
      jerseyNumber: r.jerseyNumber ?? null,
      role: r.role,
      status: r.status,
      gp: 0,
      g: 0,
      a: 0,
      pts: 0,
      pim: 0,
    });
  }

  for (const s of skaterStats) {
    let entry = skaterMap.get(s.personId);
    if (!entry) {
      entry = {
        personId: s.personId,
        name: personById.get(s.personId) ?? `Player #${s.personId}`,
        jerseyNumber: s.jerseyNumber ?? null,
        role: 'SKATER',
        status: 'ACTIVE',
        gp: 0,
        g: 0,
        a: 0,
        pts: 0,
        pim: 0,
      };
      skaterMap.set(s.personId, entry);
    }
    if (!entry.jerseyNumber && s.jerseyNumber) {
      entry.jerseyNumber = s.jerseyNumber;
    }
    entry.gp += 1;
    entry.g += s.goals;
    entry.a += s.assists;
    entry.pts += s.points;
    entry.pim += s.pim;
  }

  const skaters = Array.from(skaterMap.values()).sort(
    (a, b) => b.pts - a.pts || b.g - a.g || a.name.localeCompare(b.name)
  );

  // Aggregate goalie stats
  const goalieMap = new Map<
    number,
    TeamRosterGoalie & { totalMinutes: number }
  >();

  for (const g of goalieStats) {
    let entry = goalieMap.get(g.personId);
    if (!entry) {
      entry = {
        personId: g.personId,
        name: personById.get(g.personId) ?? `Goalie #${g.personId}`,
        isSub: Boolean(g.isSub),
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
      goalieMap.set(g.personId, entry);
    }
    
    entry.gp += 1;
    const dec = classifyDecision(g.decision);
    if (dec === 'W') entry.w += 1;
    else if (dec === 'L') entry.l += 1;
    else if (dec === 'T') entry.t += 1;

    entry.sa += g.shotsAgainst ?? 0;
    entry.sv += g.saves ?? 0;
    entry.ga += g.goalsAgainst;
    entry.totalMinutes += g.minutesPlayed !== null ? Number(g.minutesPlayed) : 0;
  }

  const goalies: TeamRosterGoalie[] = Array.from(goalieMap.values())
    .map(({ totalMinutes, ...g }) => ({
      ...g,
      svPct: g.sa > 0 ? g.sv / g.sa : null,
      gaa: totalMinutes > 0 ? (g.ga * 60) / totalMinutes : null,
    }))
    .sort((a, b) => b.gp - a.gp || (a.gaa ?? 99) - (b.gaa ?? 99));

  return {
    id: team.id,
    name: team.name,
    seasonName: season?.name ?? 'CIDL Season',
    divisionName: division?.name ?? 'Unassigned',
    record,
    skaters,
    goalies,
    games: gameLog,
  };
}

export async function getPlayerProfile(
  personId: number
): Promise<PlayerProfileData | null> {
  const person = await db.orm.public.Person.where({ id: personId }).first();
  if (!person) return null;

  const [seasons, divisions, teams, games, rosterEntries, skaterStats, goalieStats] =
    await Promise.all([
      db.orm.public.Season.all(),
      db.orm.public.Division.all(),
      db.orm.public.Team.all(),
      db.orm.public.Game.all(),
      db.orm.public.RosterEntry.where({ personId: person.id }).all(),
      db.orm.public.GameSkaterStat.where({ personId: person.id }).all(),
      db.orm.public.GameGoalieStat.where({ personId: person.id }).all(),
    ]);

  const seasonById = new Map(seasons.map((s) => [s.id, s.name]));
  const divisionById = new Map(divisions.map((d) => [d.id, d.name]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const gameById = new Map(games.map((g) => [g.id, g]));

  const rosters = rosterEntries.map((r) => {
    const team = teamById.get(r.teamId);
    return {
      seasonName: seasonById.get(r.seasonId) ?? 'Season',
      teamId: r.teamId,
      teamName: team?.name ?? 'Unknown Team',
      divisionName: team?.divisionId
        ? divisionById.get(team.divisionId) ?? 'Unassigned'
        : 'Unassigned',
      jerseyNumber: r.jerseyNumber ?? null,
      role: r.role,
      status: r.status,
    };
  });

  // Skater game log + totals
  const skaterGameLog: PlayerSkaterGameLog[] = skaterStats
    .map((s) => {
      const game = gameById.get(s.gameId);
      const isHome = game?.homeTeamId === s.teamId;
      const opponentId = game
        ? isHome
          ? game.awayTeamId ?? null
          : game.homeTeamId ?? null
        : null;

      return {
        gameId: s.gameId,
        scheduledAt: game?.scheduledAt
          ? new Date(game.scheduledAt).toISOString()
          : null,
        teamId: s.teamId,
        teamName: teamById.get(s.teamId)?.name ?? 'Unknown',
        opponentId,
        opponentName: opponentId ? teamById.get(opponentId)?.name ?? 'TBD' : 'TBD',
        goals: s.goals,
        assists: s.assists,
        points: s.points,
        pim: s.pim,
        ppGoals: s.ppGoals,
        gwg: s.gwg,
      };
    })
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
      return tb - ta; // Most recent first
    });

  const skaterTotals =
    skaterStats.length > 0
      ? skaterStats.reduce(
          (acc, s) => ({
            gp: acc.gp + 1,
            g: acc.g + s.goals,
            a: acc.a + s.assists,
            pts: acc.pts + s.points,
            ppg: acc.ppg + s.ppGoals,
            gwg: acc.gwg + s.gwg,
            pim: acc.pim + s.pim,
          }),
          { gp: 0, g: 0, a: 0, pts: 0, ppg: 0, gwg: 0, pim: 0 }
        )
      : null;

  // Goalie game log + totals
  const goalieGameLog: PlayerGoalieGameLog[] = goalieStats
    .map((g) => {
      const game = gameById.get(g.gameId);
      const isHome = game?.homeTeamId === g.teamId;
      const opponentId = game
        ? isHome
          ? game.awayTeamId ?? null
          : game.homeTeamId ?? null
        : null;
      const sa = g.shotsAgainst ?? null;
      const sv = g.saves ?? null;

      return {
        gameId: g.gameId,
        scheduledAt: game?.scheduledAt
          ? new Date(game.scheduledAt).toISOString()
          : null,
        teamId: g.teamId,
        teamName: teamById.get(g.teamId)?.name ?? 'Unknown',
        opponentId,
        opponentName: opponentId ? teamById.get(opponentId)?.name ?? 'TBD' : 'TBD',
        isSub: Boolean(g.isSub),
        decision: g.decision ?? null,
        minutesPlayed: g.minutesPlayed !== null ? Number(g.minutesPlayed) : null,
        shotsAgainst: sa,
        saves: sv,
        goalsAgainst: g.goalsAgainst,
        svPct: sa && sa > 0 && sv !== null ? sv / sa : null,
      };
    })
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
      return tb - ta;
    });

  let goalieTotals: PlayerProfileData['goalieTotals'] = null;
  if (goalieStats.length > 0) {
    let w = 0;
    let l = 0;
    let t = 0;
    let sa = 0;
    let sv = 0;
    let ga = 0;
    let totalMinutes = 0;

    for (const g of goalieStats) {
      const dec = classifyDecision(g.decision);
      if (dec === 'W') w += 1;
      else if (dec === 'L') l += 1;
      else if (dec === 'T') t += 1;
      sa += g.shotsAgainst ?? 0;
      sv += g.saves ?? 0;
      ga += g.goalsAgainst;
      totalMinutes += g.minutesPlayed !== null ? Number(g.minutesPlayed) : 0;
    }

    goalieTotals = {
      gp: goalieStats.length,
      w,
      l,
      t,
      sa,
      sv,
      ga,
      svPct: sa > 0 ? sv / sa : null,
      gaa: totalMinutes > 0 ? (ga * 60) / totalMinutes : null,
    };
  }

  return {
    id: person.id,
    name: `${person.firstName} ${person.lastName}`.trim(),
    isGoalieSubList: Boolean(person.isGoalieSubList),
    rosters,
    skaterTotals,
    goalieTotals,
    skaterGameLog,
    goalieGameLog,
  };
}