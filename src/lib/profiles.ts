// src/lib/profiles.ts
import { db } from '@/prisma/db';

const ACTIVE_SEASON_EXTERNAL_ID = '15916';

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

export interface TeamGameSummary {
  gameId: number;
  scheduledAt: string | null;
  location: string | null;
  isHome: boolean;
  opponentId: number | null;
  opponentName: string;
  status: string;
  teamScore: number | null;
  opponentScore: number | null;
  result: 'W' | 'L' | 'T' | null;
}

export interface ActiveTeamScheduleCard {
  teamId: number;
  teamName: string;
  divisionName: string;
  role: string;
  jerseyNumber: string | null;
  previousGame: TeamGameSummary | null;
  nextGame: TeamGameSummary | null;
}

export interface PlayerSkaterSeasonRow {
  seasonId: number;
  seasonLabel: string;
  seasonName: string;
  sortYear: number;
  isCurrentSeason: boolean;
  teamNames: string;
  gp: number;
  goals: number;
  assists: number;
  points: number;
  ptsPerGame: number;
  ppGoals: number;
  shGoals: number;
  gwg: number;
  pim: number;
}

export interface PlayerGoalieSeasonRow {
  seasonId: number;
  seasonLabel: string;
  seasonName: string;
  sortYear: number;
  isCurrentSeason: boolean;
  teamNames: string;
  gp: number;
  wins: number;
  losses: number;
  ties: number;
  winPct: number;
  shotsAgainst: number;
  saves: number;
  goalsAgainst: number;
  gaa: number;
  svPct: number | null;
  shutouts: number;
}

export interface PlayerProfileData {
  id: number;
  name: string;
  isGoalieSubList: boolean;
  activeSeasonName: string | null;
  activeTeams: ActiveTeamScheduleCard[];
  currentSeasonSkater: PlayerSkaterSeasonRow | null;
  currentSeasonGoalie: PlayerGoalieSeasonRow | null;
  skaterSeasons: PlayerSkaterSeasonRow[];
  skaterCareerTotals: Omit<
    PlayerSkaterSeasonRow,
    'seasonId' | 'seasonLabel' | 'seasonName' | 'sortYear' | 'isCurrentSeason' | 'teamNames'
  > | null;
  goalieSeasons: PlayerGoalieSeasonRow[];
  goalieCareerTotals: Omit<
    PlayerGoalieSeasonRow,
    'seasonId' | 'seasonLabel' | 'seasonName' | 'sortYear' | 'isCurrentSeason' | 'teamNames'
  > | null;
}

function toShortSeasonLabel(seasonName: string): string {
  const m = seasonName.match(/20(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}` : seasonName;
}

function getSeasonSortYear(season: { name: string; startDate: Date | null; id: number }): number {
  const m = season.name.match(/(20\d{2})/);
  if (m) return Number.parseInt(m[1], 10);
  if (season.startDate) return new Date(season.startDate).getFullYear();
  return season.id;
}

export async function getPlayerProfile(
  personId: number
): Promise<PlayerProfileData | null> {
  const person = await db.orm.public.Person.where({ id: personId }).first();
  if (!person) return null;

  const [
    seasons,
    divisions,
    teams,
    games,
    rosterEntries,
    skaterStats,
    goalieStats,
    historicStats,
  ] = await Promise.all([
    db.orm.public.Season.all(),
    db.orm.public.Division.all(),
    db.orm.public.Team.all(),
    db.orm.public.Game.all(),
    db.orm.public.RosterEntry.where({ personId: person.id }).all(),
    db.orm.public.GameSkaterStat.where({ personId: person.id }).all(),
    db.orm.public.GameGoalieStat.where({ personId: person.id }).all(),
    db.orm.public.HistoricSeasonStat.where({ personId: person.id }).all(),
  ]);

  const seasonById = new Map(seasons.map((s) => [s.id, s]));
  const divisionById = new Map(divisions.map((d) => [d.id, d.name]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const gameById = new Map(games.map((g) => [g.id, g]));

  const activeSeason =
    seasons.find((s) => s.externalGameSheetId === ACTIVE_SEASON_EXTERNAL_ID) ?? null;
  const activeSeasonId = activeSeason?.id ?? null;

  // --- 1. Active Teams: Previous & Next Game per rostered team ---
  const activeTeams: ActiveTeamScheduleCard[] = [];
  if (activeSeasonId !== null) {
    const activeRosters = rosterEntries.filter((r) => r.seasonId === activeSeasonId);
    const seenTeamIds = new Set<number>();

    for (const r of activeRosters) {
      if (seenTeamIds.has(r.teamId)) continue;
      seenTeamIds.add(r.teamId);

      const team = teamById.get(r.teamId);
      if (!team) continue;

      const teamGames = games.filter(
        (g) =>
          g.seasonId === activeSeasonId &&
          g.gameType !== 'PRACTICE' &&
          (g.homeTeamId === team.id || g.awayTeamId === team.id)
      );

      const toSummary = (g: (typeof teamGames)[number]): TeamGameSummary => {
        const isHome = g.homeTeamId === team.id;
        const opponentId = isHome ? g.awayTeamId ?? null : g.homeTeamId ?? null;
        const opponentName = opponentId
          ? teamById.get(opponentId)?.name ?? 'TBD'
          : 'TBD';
        const teamScore = isHome ? g.homeScore ?? null : g.awayScore ?? null;
        const opponentScore = isHome ? g.awayScore ?? null : g.homeScore ?? null;

        let result: 'W' | 'L' | 'T' | null = null;
        if (g.status === 'FINAL' && teamScore !== null && opponentScore !== null) {
          if (teamScore > opponentScore) result = 'W';
          else if (teamScore < opponentScore) result = 'L';
          else result = 'T';
        }

        return {
          gameId: g.id,
          scheduledAt: g.scheduledAt ? new Date(g.scheduledAt).toISOString() : null,
          location: g.location ?? null,
          isHome,
          opponentId,
          opponentName,
          status: g.status,
          teamScore,
          opponentScore,
          result,
        };
      };

      const finalGames = teamGames
        .filter((g) => g.status === 'FINAL')
        .sort(
          (a, b) =>
            (b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0) -
            (a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0)
        );

      const upcomingGames = teamGames
        .filter((g) => g.status === 'SCHEDULED' || g.status === 'IN_PROGRESS')
        .sort(
          (a, b) =>
            (a.scheduledAt ? new Date(a.scheduledAt).getTime() : Number.MAX_SAFE_INTEGER) -
            (b.scheduledAt ? new Date(b.scheduledAt).getTime() : Number.MAX_SAFE_INTEGER)
        );

      activeTeams.push({
        teamId: team.id,
        teamName: team.name,
        divisionName: team.divisionId
          ? divisionById.get(team.divisionId) ?? 'Unassigned'
          : 'Unassigned',
        role: r.role,
        jerseyNumber: r.jerseyNumber ?? null,
        previousGame: finalGames[0] ? toSummary(finalGames[0]) : null,
        nextGame: upcomingGames[0] ? toSummary(upcomingGames[0]) : null,
      });
    }
  }

  // --- 2. Skater Stats by Season (HistoricSeasonStat + GameSkaterStat) ---
  type SkaterAcc = {
    seasonId: number;
    teamNames: Set<string>;
    gp: number;
    goals: number;
    assists: number;
    points: number;
    ppGoals: number;
    shGoals: number;
    gwg: number;
    pim: number;
  };
  const skaterSeasonMap = new Map<number, SkaterAcc>();
  const historicSkaterSeasonIds = new Set<number>();

  const getSkaterAcc = (seasonId: number): SkaterAcc => {
    let acc = skaterSeasonMap.get(seasonId);
    if (!acc) {
      acc = {
        seasonId,
        teamNames: new Set<string>(),
        gp: 0,
        goals: 0,
        assists: 0,
        points: 0,
        ppGoals: 0,
        shGoals: 0,
        gwg: 0,
        pim: 0,
      };
      skaterSeasonMap.set(seasonId, acc);
    }
    return acc;
  };

  for (const hs of historicStats) {
    if (hs.isGoalie) continue;
    historicSkaterSeasonIds.add(hs.seasonId);
    const acc = getSkaterAcc(hs.seasonId);
    const team = hs.teamId ? teamById.get(hs.teamId) : null;
    if (team) acc.teamNames.add(team.name);
    acc.gp += hs.gamesPlayed ?? 0;
    acc.goals += hs.goals ?? 0;
    acc.assists += hs.assists ?? 0;
    acc.points += hs.points ?? (hs.goals ?? 0) + (hs.assists ?? 0);
    acc.ppGoals += hs.ppGoals ?? 0;
    acc.shGoals += hs.shGoals ?? 0;
    acc.gwg += hs.gwg ?? 0;
    acc.pim += hs.pim ?? 0;
  }

  for (const gs of skaterStats) {
    const game = gameById.get(gs.gameId);
    if (!game || game.status !== 'FINAL' || game.gameType === 'PRACTICE') continue;
    if (historicSkaterSeasonIds.has(game.seasonId)) continue;

    const acc = getSkaterAcc(game.seasonId);
    const team = teamById.get(gs.teamId);
    if (team) acc.teamNames.add(team.name);
    acc.gp += 1;
    acc.goals += gs.goals;
    acc.assists += gs.assists;
    acc.points += gs.points;
    acc.ppGoals += gs.ppGoals;
    acc.shGoals += gs.shGoals;
    acc.gwg += gs.gwg;
    acc.pim += gs.pim;
  }

  const skaterSeasons: PlayerSkaterSeasonRow[] = Array.from(skaterSeasonMap.values())
    .map((acc) => {
      const season = seasonById.get(acc.seasonId);
      if (!season) return null;
      return {
        seasonId: season.id,
        seasonLabel: toShortSeasonLabel(season.name),
        seasonName: season.name,
        sortYear: getSeasonSortYear(season),
        isCurrentSeason: activeSeasonId !== null && season.id === activeSeasonId,
        teamNames: Array.from(acc.teamNames).sort().join(' / ') || '—',
        gp: acc.gp,
        goals: acc.goals,
        assists: acc.assists,
        points: acc.points,
        ptsPerGame: acc.gp > 0 ? acc.points / acc.gp : 0,
        ppGoals: acc.ppGoals,
        shGoals: acc.shGoals,
        gwg: acc.gwg,
        pim: acc.pim,
      };
    })
    .filter((r): r is PlayerSkaterSeasonRow => r !== null)
    .sort((a, b) => a.sortYear - b.sortYear || a.seasonId - b.seasonId);

  let skaterCareerTotals: PlayerProfileData['skaterCareerTotals'] = null;
  if (skaterSeasons.length > 0) {
    const sum = skaterSeasons.reduce(
      (acc, r) => ({
        gp: acc.gp + r.gp,
        goals: acc.goals + r.goals,
        assists: acc.assists + r.assists,
        points: acc.points + r.points,
        ppGoals: acc.ppGoals + r.ppGoals,
        shGoals: acc.shGoals + r.shGoals,
        gwg: acc.gwg + r.gwg,
        pim: acc.pim + r.pim,
      }),
      { gp: 0, goals: 0, assists: 0, points: 0, ppGoals: 0, shGoals: 0, gwg: 0, pim: 0 }
    );
    skaterCareerTotals = {
      ...sum,
      ptsPerGame: sum.gp > 0 ? sum.points / sum.gp : 0,
    };
  }

  // --- 3. Goalie Stats by Season (HistoricSeasonStat + GameGoalieStat, subs included) ---
  type GoalieAcc = {
    seasonId: number;
    teamNames: Set<string>;
    gp: number;
    wins: number;
    losses: number;
    ties: number;
    shotsAgainst: number;
    saves: number;
    goalsAgainst: number;
    shutouts: number;
  };
  const goalieSeasonMap = new Map<number, GoalieAcc>();
  const historicGoalieSeasonIds = new Set<number>();

  const getGoalieAcc = (seasonId: number): GoalieAcc => {
    let acc = goalieSeasonMap.get(seasonId);
    if (!acc) {
      acc = {
        seasonId,
        teamNames: new Set<string>(),
        gp: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        shotsAgainst: 0,
        saves: 0,
        goalsAgainst: 0,
        shutouts: 0,
      };
      goalieSeasonMap.set(seasonId, acc);
    }
    return acc;
  };

  for (const hs of historicStats) {
    if (!hs.isGoalie) continue;
    historicGoalieSeasonIds.add(hs.seasonId);
    const acc = getGoalieAcc(hs.seasonId);
    const team = hs.teamId ? teamById.get(hs.teamId) : null;
    if (team && !hs.isSub) acc.teamNames.add(team.name);

    const ga = hs.goalsAgainst ?? 0;
    const sv = hs.saves ?? 0;
    acc.gp += hs.gamesPlayed ?? 0;
    acc.wins += hs.wins ?? 0;
    acc.losses += hs.losses ?? 0;
    acc.ties += hs.ties ?? 0;
    acc.goalsAgainst += ga;
    acc.saves += sv;
    acc.shotsAgainst += sv + ga;
    acc.shutouts += hs.shutouts ?? 0;
  }

  for (const gg of goalieStats) {
    const game = gameById.get(gg.gameId);
    if (!game || game.status !== 'FINAL' || game.gameType === 'PRACTICE') continue;
    if (historicGoalieSeasonIds.has(game.seasonId)) continue;

    const acc = getGoalieAcc(game.seasonId);
    const team = teamById.get(gg.teamId);
    if (team && !gg.isSub) acc.teamNames.add(team.name);

    const ga = gg.goalsAgainst ?? 0;
    const sa = gg.shotsAgainst ?? (gg.saves !== null ? gg.saves + ga : 0);
    const sv = gg.saves ?? Math.max(0, sa - ga);

    acc.gp += 1;
    const dec = classifyDecision(gg.decision);
    if (dec === 'W') acc.wins += 1;
    else if (dec === 'L') acc.losses += 1;
    else if (dec === 'T') acc.ties += 1;

    acc.goalsAgainst += ga;
    acc.saves += sv;
    acc.shotsAgainst += sa;
    if (ga === 0) acc.shutouts += 1;
  }

  const goalieSeasons: PlayerGoalieSeasonRow[] = Array.from(goalieSeasonMap.values())
    .map((acc) => {
      const season = seasonById.get(acc.seasonId);
      if (!season) return null;
      const decisions = acc.wins + acc.losses + acc.ties;
      return {
        seasonId: season.id,
        seasonLabel: toShortSeasonLabel(season.name),
        seasonName: season.name,
        sortYear: getSeasonSortYear(season),
        isCurrentSeason: activeSeasonId !== null && season.id === activeSeasonId,
        teamNames: Array.from(acc.teamNames).sort().join(' / ') || 'Sub',
        gp: acc.gp,
        wins: acc.wins,
        losses: acc.losses,
        ties: acc.ties,
        winPct: decisions > 0 ? acc.wins / decisions : 0,
        shotsAgainst: acc.shotsAgainst,
        saves: acc.saves,
        goalsAgainst: acc.goalsAgainst,
        gaa: acc.gp > 0 ? acc.goalsAgainst / acc.gp : 0,
        svPct: acc.shotsAgainst > 0 ? acc.saves / acc.shotsAgainst : null,
        shutouts: acc.shutouts,
      };
    })
    .filter((r): r is PlayerGoalieSeasonRow => r !== null)
    .sort((a, b) => a.sortYear - b.sortYear || a.seasonId - b.seasonId);

  let goalieCareerTotals: PlayerProfileData['goalieCareerTotals'] = null;
  if (goalieSeasons.length > 0) {
    const sum = goalieSeasons.reduce(
      (acc, r) => ({
        gp: acc.gp + r.gp,
        wins: acc.wins + r.wins,
        losses: acc.losses + r.losses,
        ties: acc.ties + r.ties,
        shotsAgainst: acc.shotsAgainst + r.shotsAgainst,
        saves: acc.saves + r.saves,
        goalsAgainst: acc.goalsAgainst + r.goalsAgainst,
        shutouts: acc.shutouts + r.shutouts,
      }),
      { gp: 0, wins: 0, losses: 0, ties: 0, shotsAgainst: 0, saves: 0, goalsAgainst: 0, shutouts: 0 }
    );
    const decisions = sum.wins + sum.losses + sum.ties;
    goalieCareerTotals = {
      ...sum,
      winPct: decisions > 0 ? sum.wins / decisions : 0,
      gaa: sum.gp > 0 ? sum.goalsAgainst / sum.gp : 0,
      svPct: sum.shotsAgainst > 0 ? sum.saves / sum.shotsAgainst : null,
    };
  }

  return {
    id: person.id,
    name: `${person.firstName} ${person.lastName}`.trim(),
    isGoalieSubList: Boolean(person.isGoalieSubList),
    activeSeasonName: activeSeason?.name ?? null,
    activeTeams,
    currentSeasonSkater: skaterSeasons.find((s) => s.isCurrentSeason) ?? null,
    currentSeasonGoalie: goalieSeasons.find((g) => g.isCurrentSeason) ?? null,
    skaterSeasons,
    skaterCareerTotals,
    goalieSeasons,
    goalieCareerTotals,
  };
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
