// src/lib/historic-leaders.ts
import { db } from '@/prisma/db';

const ACTIVE_SEASON_EXT_ID = '15916';

export interface HistoricPlayerCareerRow {
  personId: number;
  playerName: string;
  isActive: boolean;
  seasonsPlayed: number;
  teams: string;
  gp: number;
  goals: number;
  assists: number;
  points: number;
  ptsPerGame: number;
  pim: number;
  ppGoals: number;
  shGoals: number;
  gwg: number;
}

export interface HistoricPlayerSeasonRow {
  key: string;
  personId: number;
  playerName: string;
  teamName: string;
  seasonId: number;
  seasonLabel: string;
  seasonName: string;
  isCurrentSeason: boolean;
  gp: number;
  goals: number;
  assists: number;
  points: number;
  ptsPerGame: number;
  pim: number;
  ppGoals: number;
  shGoals: number;
  gwg: number;
}

export interface HistoricGoalieCareerRow {
  personId: number;
  playerName: string;
  isActive: boolean;
  seasonsPlayed: number;
  teams: string;
  gp: number;
  wins: number;
  losses: number;
  ties: number;
  winPct: number;
  goalsAgainst: number;
  saves: number;
  shotsAgainst: number;
  gaa: number;
  svPct: number | null;
  shutouts: number;
}

export interface HistoricGoalieSeasonRow {
  key: string;
  personId: number;
  playerName: string;
  teamName: string;
  seasonId: number;
  seasonLabel: string;
  seasonName: string;
  isCurrentSeason: boolean;
  gp: number;
  wins: number;
  losses: number;
  ties: number;
  winPct: number;
  goalsAgainst: number;
  saves: number;
  shotsAgainst: number;
  gaa: number;
  svPct: number | null;
  shutouts: number;
}

function toShortSeasonLabel(seasonName: string): string {
  const m = seasonName.match(/20(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}` : seasonName;
}

export async function getHistoricPlayerLeaders() {
  const [seasons, teams, people, games, gameSkaterStats, historicStats] =
    await Promise.all([
      db.orm.public.Season.all(),
      db.orm.public.Team.all(),
      db.orm.public.Person.all(),
      db.orm.public.Game.where({ status: 'FINAL' }).all(),
      db.orm.public.GameSkaterStat.all(),
      db.orm.public.HistoricSeasonStat.where({ isGoalie: false }).all(),
    ]);

  const seasonById = new Map(seasons.map((s) => [s.id, s]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const personById = new Map(people.map((p) => [p.id, p]));
  const activeSeasonId =
    seasons.find((s) => s.externalGameSheetId === ACTIVE_SEASON_EXT_ID)?.id ?? null;

  // Map non-practice FINAL games
  const validGameById = new Map(
    games.filter((g) => g.gameType !== 'PRACTICE').map((g) => [g.id, g])
  );

  // Track which (seasonId, personId) pairs already have HistoricSeasonStat rows
  // so we never double-count if game-level rows also exist
  const historicSeasonPersonKeys = new Set<string>();

  type SeasonAcc = {
    personId: number;
    seasonId: number;
    teamNames: Set<string>;
    gp: number;
    goals: number;
    assists: number;
    points: number;
    pim: number;
    ppGoals: number;
    shGoals: number;
    gwg: number;
  };

  const seasonMap = new Map<string, SeasonAcc>();

  function getSeasonAcc(seasonId: number, personId: number): SeasonAcc {
    const k = `${seasonId}-${personId}`;
    let acc = seasonMap.get(k);
    if (!acc) {
      acc = {
        personId,
        seasonId,
        teamNames: new Set<string>(),
        gp: 0,
        goals: 0,
        assists: 0,
        points: 0,
        pim: 0,
        ppGoals: 0,
        shGoals: 0,
        gwg: 0,
      };
      seasonMap.set(k, acc);
    }
    return acc;
  }

  // 1. Add HistoricSeasonStat rows
  for (const hs of historicStats) {
    historicSeasonPersonKeys.add(`${hs.seasonId}-${hs.personId}`);
    const acc = getSeasonAcc(hs.seasonId, hs.personId);
    const team = hs.teamId ? teamById.get(hs.teamId) : null;
    if (team) acc.teamNames.add(team.name);
    acc.gp += hs.gamesPlayed ?? 0;
    acc.goals += hs.goals ?? 0;
    acc.assists += hs.assists ?? 0;
    acc.points += hs.points ?? (hs.goals ?? 0) + (hs.assists ?? 0);
    acc.pim += hs.pim ?? 0;
    acc.ppGoals += hs.ppGoals ?? 0;
    acc.shGoals += hs.shGoals ?? 0;
    acc.gwg += hs.gwg ?? 0;
  }

  // 2. Roll up GameSkaterStat rows (for seasons without HistoricSeasonStat)
  for (const gs of gameSkaterStats) {
    const game = validGameById.get(gs.gameId);
    if (!game) continue;
    const spKey = `${game.seasonId}-${gs.personId}`;
    if (historicSeasonPersonKeys.has(spKey)) continue;

    const acc = getSeasonAcc(game.seasonId, gs.personId);
    const team = teamById.get(gs.teamId);
    if (team) acc.teamNames.add(team.name);
    acc.gp += 1;
    acc.goals += gs.goals;
    acc.assists += gs.assists;
    acc.points += gs.points;
    acc.pim += gs.pim;
    acc.ppGoals += gs.ppGoals;
    acc.shGoals += gs.shGoals;
    acc.gwg += gs.gwg;
  }

  // Build Single-Season rows + roll up Career rows
  const singleSeasonRows: HistoricPlayerSeasonRow[] = [];
  const careerMap = new Map<
    number,
    {
      personId: number;
      seasons: Set<number>;
      teams: Set<string>;
      isActive: boolean;
      gp: number;
      goals: number;
      assists: number;
      points: number;
      pim: number;
      ppGoals: number;
      shGoals: number;
      gwg: number;
    }
  >();

  for (const acc of seasonMap.values()) {
    const person = personById.get(acc.personId);
    const season = seasonById.get(acc.seasonId);
    if (!person || !season) continue;

    const playerName = `${person.firstName} ${person.lastName}`;
    const isCurrentSeason = activeSeasonId !== null && season.id === activeSeasonId;
    const teamName = Array.from(acc.teamNames).join(' / ') || '—';

    singleSeasonRows.push({
      key: `${season.id}-${person.id}`,
      personId: person.id,
      playerName,
      teamName,
      seasonId: season.id,
      seasonLabel: toShortSeasonLabel(season.name),
      seasonName: season.name,
      isCurrentSeason,
      gp: acc.gp,
      goals: acc.goals,
      assists: acc.assists,
      points: acc.points,
      ptsPerGame: acc.gp > 0 ? acc.points / acc.gp : 0,
      pim: acc.pim,
      ppGoals: acc.ppGoals,
      shGoals: acc.shGoals,
      gwg: acc.gwg,
    });

    let c = careerMap.get(person.id);
    if (!c) {
      c = {
        personId: person.id,
        seasons: new Set<number>(),
        teams: new Set<string>(),
        isActive: false,
        gp: 0,
        goals: 0,
        assists: 0,
        points: 0,
        pim: 0,
        ppGoals: 0,
        shGoals: 0,
        gwg: 0,
      };
      careerMap.set(person.id, c);
    }
    c.seasons.add(season.id);
    for (const t of acc.teamNames) c.teams.add(t);
    if (isCurrentSeason) c.isActive = true;
    c.gp += acc.gp;
    c.goals += acc.goals;
    c.assists += acc.assists;
    c.points += acc.points;
    c.pim += acc.pim;
    c.ppGoals += acc.ppGoals;
    c.shGoals += acc.shGoals;
    c.gwg += acc.gwg;
  }

  const allTimeRows: HistoricPlayerCareerRow[] = [];
  for (const c of careerMap.values()) {
    const person = personById.get(c.personId);
    if (!person) continue;
    allTimeRows.push({
      personId: person.id,
      playerName: `${person.firstName} ${person.lastName}`,
      isActive: c.isActive,
      seasonsPlayed: c.seasons.size,
      teams: Array.from(c.teams).join(', ') || '—',
      gp: c.gp,
      goals: c.goals,
      assists: c.assists,
      points: c.points,
      ptsPerGame: c.gp > 0 ? c.points / c.gp : 0,
      pim: c.pim,
      ppGoals: c.ppGoals,
      shGoals: c.shGoals,
      gwg: c.gwg,
    });
  }

  allTimeRows.sort((a, b) => b.points - a.points || b.goals - a.goals || b.gp - a.gp);
  singleSeasonRows.sort((a, b) => b.points - a.points || b.goals - a.goals || b.gp - a.gp);

  const seasonOptions = Array.from(
    new Map(
      singleSeasonRows.map((r) => [r.seasonLabel, { label: r.seasonLabel, name: r.seasonName }])
    ).values()
  ).sort((a, b) => b.label.localeCompare(a.label));

  return { allTimeRows, singleSeasonRows, seasonOptions };
}

export async function getHistoricGoalieLeaders() {
  const [seasons, teams, people, games, gameGoalieStats, historicStats] =
    await Promise.all([
      db.orm.public.Season.all(),
      db.orm.public.Team.all(),
      db.orm.public.Person.all(),
      db.orm.public.Game.where({ status: 'FINAL' }).all(),
      db.orm.public.GameGoalieStat.all(),
      db.orm.public.HistoricSeasonStat.where({ isGoalie: true }).all(),
    ]);

  const seasonById = new Map(seasons.map((s) => [s.id, s]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const personById = new Map(people.map((p) => [p.id, p]));
  const activeSeasonId =
    seasons.find((s) => s.externalGameSheetId === ACTIVE_SEASON_EXT_ID)?.id ?? null;

  const validGameById = new Map(
    games.filter((g) => g.gameType !== 'PRACTICE').map((g) => [g.id, g])
  );

  const historicSeasonPersonKeys = new Set<string>();

  type GoalieAcc = {
    personId: number;
    seasonId: number;
    teamNames: Set<string>;
    gp: number;
    wins: number;
    losses: number;
    ties: number;
    goalsAgainst: number;
    saves: number;
    shotsAgainst: number;
    shutouts: number;
  };

  const seasonMap = new Map<string, GoalieAcc>();

  function getGoalieAcc(seasonId: number, personId: number): GoalieAcc {
    const k = `${seasonId}-${personId}`;
    let acc = seasonMap.get(k);
    if (!acc) {
      acc = {
        personId,
        seasonId,
        teamNames: new Set<string>(),
        gp: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        goalsAgainst: 0,
        saves: 0,
        shotsAgainst: 0,
        shutouts: 0,
      };
      seasonMap.set(k, acc);
    }
    return acc;
  }

// 1. HistoricSeasonStat (isGoalie = true)
  for (const hs of historicStats) {
    historicSeasonPersonKeys.add(`${hs.seasonId}-${hs.personId}`);
    const acc = getGoalieAcc(hs.seasonId, hs.personId);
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

  // 2. GameGoalieStat
  for (const gg of gameGoalieStats) {
    const game = validGameById.get(gg.gameId);
    if (!game) continue;
    const spKey = `${game.seasonId}-${gg.personId}`;
    if (historicSeasonPersonKeys.has(spKey)) continue;

    const acc = getGoalieAcc(game.seasonId, gg.personId);
    const team = teamById.get(gg.teamId);
    if (team && !gg.isSub) acc.teamNames.add(team.name);

    const ga = gg.goalsAgainst ?? 0;
    const sa = gg.shotsAgainst ?? (gg.saves !== null ? gg.saves + ga : 0);
    const sv = gg.saves ?? Math.max(0, sa - ga);

    acc.gp += 1;
    if (gg.decision === 'WIN') acc.wins += 1;
    else if (gg.decision === 'LOSS') acc.losses += 1;
    else if (gg.decision === 'TIE') acc.ties += 1;
    acc.goalsAgainst += ga;
    acc.saves += sv;
    acc.shotsAgainst += sa;
    if (ga === 0) acc.shutouts += 1;
  }

  const singleSeasonRows: HistoricGoalieSeasonRow[] = [];
  const careerMap = new Map<
    number,
    {
      personId: number;
      seasons: Set<number>;
      teams: Set<string>;
      isActive: boolean;
      gp: number;
      wins: number;
      losses: number;
      ties: number;
      goalsAgainst: number;
      saves: number;
      shotsAgainst: number;
      shutouts: number;
    }
  >();

  for (const acc of seasonMap.values()) {
    const person = personById.get(acc.personId);
    const season = seasonById.get(acc.seasonId);
    if (!person || !season) continue;

    const playerName = `${person.firstName} ${person.lastName}`;
    const isCurrentSeason = activeSeasonId !== null && season.id === activeSeasonId;
    const decisions = acc.wins + acc.losses + acc.ties;

    singleSeasonRows.push({
      key: `${season.id}-${person.id}`,
      personId: person.id,
      playerName,
      teamName: Array.from(acc.teamNames).sort().join(' / ') || 'Sub',
      seasonId: season.id,
      seasonLabel: toShortSeasonLabel(season.name),
      seasonName: season.name,
      isCurrentSeason,
      gp: acc.gp,
      wins: acc.wins,
      losses: acc.losses,
      ties: acc.ties,
      winPct: decisions > 0 ? acc.wins / decisions : 0,
      goalsAgainst: acc.goalsAgainst,
      saves: acc.saves,
      shotsAgainst: acc.shotsAgainst,
      gaa: acc.gp > 0 ? acc.goalsAgainst / acc.gp : 0,
      svPct: acc.shotsAgainst > 0 ? acc.saves / acc.shotsAgainst : null,
      shutouts: acc.shutouts,
    });

    let c = careerMap.get(person.id);
    if (!c) {
      c = {
        personId: person.id,
        seasons: new Set<number>(),
        teams: new Set<string>(),
        isActive: false,
        gp: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        goalsAgainst: 0,
        saves: 0,
        shotsAgainst: 0,
        shutouts: 0,
      };
      careerMap.set(person.id, c);
    }
    c.seasons.add(season.id);
    for (const teamName of acc.teamNames) c.teams.add(teamName);
    if (isCurrentSeason) c.isActive = true;
    c.gp += acc.gp;
    c.wins += acc.wins;
    c.losses += acc.losses;
    c.ties += acc.ties;
    c.goalsAgainst += acc.goalsAgainst;
    c.saves += acc.saves;
    c.shotsAgainst += acc.shotsAgainst;
    c.shutouts += acc.shutouts;
  }

  const allTimeRows: HistoricGoalieCareerRow[] = [];
  for (const c of careerMap.values()) {
    const person = personById.get(c.personId);
    if (!person) continue;
    const decisions = c.wins + c.losses + c.ties;
    allTimeRows.push({
      personId: person.id,
      playerName: `${person.firstName} ${person.lastName}`.trim(),
      isActive: c.isActive,
      seasonsPlayed: c.seasons.size,
      teams: Array.from(c.teams).sort().join(', ') || 'Sub',
      gp: c.gp,
      wins: c.wins,
      losses: c.losses,
      ties: c.ties,
      winPct: decisions > 0 ? c.wins / decisions : 0,
      goalsAgainst: c.goalsAgainst,
      saves: c.saves,
      shotsAgainst: c.shotsAgainst,
      gaa: c.gp > 0 ? c.goalsAgainst / c.gp : 0,
      svPct: c.shotsAgainst > 0 ? c.saves / c.shotsAgainst : null,
      shutouts: c.shutouts,
    });
  }

  allTimeRows.sort((a, b) => b.wins - a.wins || a.gaa - b.gaa);
  singleSeasonRows.sort((a, b) => b.wins - a.wins || a.gaa - b.gaa);

  const seasonOptions = Array.from(
    new Map(
      singleSeasonRows.map((r) => [r.seasonLabel, { label: r.seasonLabel, name: r.seasonName }])
    ).values()
  ).sort((a, b) => b.label.localeCompare(a.label));

  return { allTimeRows, singleSeasonRows, seasonOptions };
}