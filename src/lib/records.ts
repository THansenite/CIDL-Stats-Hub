// src/lib/records.ts
import { cacheLife } from 'next/cache';
import { db } from '@/prisma/db';

const ACTIVE_SEASON_EXT_ID = '15916';
const MIN_GP_RATE_STAT = 10;

export const DIVISION_FILTERS = ['ALL', 'D1', 'D2', 'D3', 'Int', 'Nov'] as const;
export type DivisionFilter = (typeof DIVISION_FILTERS)[number];

export interface RecordEntry {
  id: string;
  name: string;
  href?: string;
  subtitle?: string; // e.g. "24-25 • Knights" for single-season
  value: number;
  displayValue: string;
  isActive: boolean;
}

export interface RecordCardData {
  id: string;
  title: string;
  note?: string; // e.g. "Min. 10 GP"
  entries: RecordEntry[];
  fullListHref: string;
}

export interface MilestoneTier {
  label: string; // e.g. "150+ Goals"
  min: number;
  entries: RecordEntry[];
}

export interface MilestoneGroup {
  id: string;
  title: string;
  tiers: MilestoneTier[]; // Ordered highest -> lowest
}

export interface RecordsPageData {
  division: DivisionFilter;
  playerAllTime: RecordCardData[];
  playerSingleSeason: RecordCardData[];
  goalieAllTime: RecordCardData[];
  goalieSingleSeason: RecordCardData[];
  teamAllTime: RecordCardData[];
  teamSingleSeason: RecordCardData[];
  milestonesAllTime: {
    players: MilestoneGroup[];
    goalies: MilestoneGroup[];
    teams: MilestoneGroup[];
  };
  milestonesSingleSeason: {
    players: MilestoneGroup[];
    goalies: MilestoneGroup[];
    teams: MilestoneGroup[];
  };
}

function toShortSeasonLabel(seasonName: string): string {
  const m = seasonName.match(/20(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}` : seasonName;
}

function matchesDivision(
  divName: string | null | undefined,
  filter: DivisionFilter
): boolean {
  if (filter === 'ALL') return true;
  if (!divName) return false;
  const d = divName.trim().toLowerCase();
  const f = filter.toLowerCase();
  if (f === 'int') return d === 'int' || d.includes('intermediate');
  if (f === 'nov') return d === 'nov' || d.includes('novice');
  return d === f || d.endsWith(` ${f}`) || d.endsWith(`-${f}`);
}

/** Take top 3 plus anyone tied with the 3rd-place value */
function topWithTies<T>(
  items: T[],
  getVal: (item: T) => number,
  dir: 'desc' | 'asc' = 'desc',
  limit = 3
): T[] {
  const sorted = [...items].sort((a, b) =>
    dir === 'desc' ? getVal(b) - getVal(a) : getVal(a) - getVal(b)
  );
  if (sorted.length <= limit) return sorted;

  const cutoff = getVal(sorted[limit - 1]);
  const result = sorted.slice(0, limit);
  for (let i = limit; i < sorted.length; i++) {
    if (Math.abs(getVal(sorted[i]) - cutoff) < 1e-9) {
      result.push(sorted[i]);
    } else {
      break;
    }
  }
  return result;
}

/** Exclusive stair-step buckets: each entity only appears in the highest tier it achieved */
function buildMilestoneTiers<T>(
  items: T[],
  thresholds: number[], // e.g. [50, 100, 150]
  unitLabel: string,
  getVal: (item: T) => number,
  toEntry: (item: T) => RecordEntry
): MilestoneTier[] {
  const sortedDesc = [...thresholds].sort((a, b) => b - a);
  const buckets = new Map<number, T[]>(sortedDesc.map((t) => [t, []]));

  for (const item of items) {
    const val = getVal(item);
    const highestTier = sortedDesc.find((t) => val >= t);
    if (highestTier !== undefined) {
      buckets.get(highestTier)!.push(item);
    }
  }

  return sortedDesc.map((min) => {
    const list = buckets.get(min)!;
    list.sort((a, b) => getVal(b) - getVal(a));
    return {
      label: `${min}+ ${unitLabel}`,
      min,
      entries: list.map(toEntry),
    };
  });
}

export async function getRecordsData(
  rawDivision?: string
): Promise<RecordsPageData> {
  'use cache';
  cacheLife('hours');

  const division: DivisionFilter = DIVISION_FILTERS.includes(
    rawDivision as DivisionFilter
  )
    ? (rawDivision as DivisionFilter)
    : 'ALL';

  const [
    seasons,
    divisions,
    teams,
    people,
    allFinalGames,
    gameSkaterStats,
    gameGoalieStats,
    historicStats,
  ] = await Promise.all([
    db.orm.public.Season.all(),
    db.orm.public.Division.all(),
    db.orm.public.Team.all(),
    db.orm.public.Person.all(),
    db.orm.public.Game.where({ status: 'FINAL' }).all(),
    db.orm.public.GameSkaterStat.all(),
    db.orm.public.GameGoalieStat.all(),
    db.orm.public.HistoricSeasonStat.all(),
  ]);

  const seasonById = new Map(seasons.map((s) => [s.id, s]));
  const divisionById = new Map(divisions.map((d) => [d.id, d.name]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const personById = new Map(people.map((p) => [p.id, p]));
  const activeSeasonId =
    seasons.find((s) => s.externalGameSheetId === ACTIVE_SEASON_EXT_ID)?.id ??
    null;

  const getTeamDivName = (teamId: number | null | undefined) => {
    if (!teamId) return null;
    const t = teamById.get(teamId);
    return t?.divisionId ? divisionById.get(t.divisionId) ?? null : null;
  };

  const finalGames = allFinalGames.filter((g) => g.gameType !== 'PRACTICE');
  const validGameById = new Map(finalGames.map((g) => [g.id, g]));

  // =========================================================================
  // 1. SKATERS (filtered by division)
  // =========================================================================
  type SkaterAcc = {
    personId: number;
    seasonId: number;
    teamNames: Set<string>;
    gp: number;
    goals: number;
    assists: number;
    points: number;
    pim: number;
  };

  const skaterSeasonMap = new Map<string, SkaterAcc>();
  const historicSkaterKeys = new Set<string>();

  const getSkaterAcc = (seasonId: number, personId: number): SkaterAcc => {
    const k = `${seasonId}-${personId}`;
    let acc = skaterSeasonMap.get(k);
    if (!acc) {
      acc = {
        personId,
        seasonId,
        teamNames: new Set(),
        gp: 0,
        goals: 0,
        assists: 0,
        points: 0,
        pim: 0,
      };
      skaterSeasonMap.set(k, acc);
    }
    return acc;
  };

  for (const hs of historicStats) {
    if (hs.isGoalie) continue;
    const divName =
      (hs.divisionId ? divisionById.get(hs.divisionId) : null) ??
      getTeamDivName(hs.teamId);
    if (!matchesDivision(divName, division)) continue;

    historicSkaterKeys.add(`${hs.seasonId}-${hs.personId}`);
    const acc = getSkaterAcc(hs.seasonId, hs.personId);
    const team = hs.teamId ? teamById.get(hs.teamId) : null;
    if (team) acc.teamNames.add(team.name);
    acc.gp += hs.gamesPlayed ?? 0;
    acc.goals += hs.goals ?? 0;
    acc.assists += hs.assists ?? 0;
    acc.points += hs.points ?? (hs.goals ?? 0) + (hs.assists ?? 0);
    acc.pim += hs.pim ?? 0;
  }

  for (const gs of gameSkaterStats) {
    const game = validGameById.get(gs.gameId);
    if (!game) continue;
    const divName = getTeamDivName(gs.teamId);
    if (!matchesDivision(divName, division)) continue;
    if (historicSkaterKeys.has(`${game.seasonId}-${gs.personId}`)) continue;

    const acc = getSkaterAcc(game.seasonId, gs.personId);
    const team = teamById.get(gs.teamId);
    if (team) acc.teamNames.add(team.name);
    acc.gp += 1;
    acc.goals += gs.goals;
    acc.assists += gs.assists;
    acc.points += gs.points;
    acc.pim += gs.pim;
  }

  const skaterSeasons = Array.from(skaterSeasonMap.values())
    .map((acc) => {
      const p = personById.get(acc.personId);
      const s = seasonById.get(acc.seasonId);
      if (!p || !s || acc.gp === 0) return null;
      return {
        key: `${s.id}-${p.id}`,
        personId: p.id,
        name: `${p.firstName} ${p.lastName}`.trim(),
        seasonLabel: toShortSeasonLabel(s.name),
        teamName: Array.from(acc.teamNames).sort().join(' / ') || '—',
        isActive: activeSeasonId !== null && s.id === activeSeasonId,
        gp: acc.gp,
        goals: acc.goals,
        assists: acc.assists,
        points: acc.points,
        ptsPerGame: acc.gp > 0 ? acc.points / acc.gp : 0,
        pim: acc.pim,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const skaterCareerMap = new Map<
    number,
    {
      personId: number;
      name: string;
      isActive: boolean;
      gp: number;
      goals: number;
      assists: number;
      points: number;
      pim: number;
    }
  >();

  for (const r of skaterSeasons) {
    let c = skaterCareerMap.get(r.personId);
    if (!c) {
      c = {
        personId: r.personId,
        name: r.name,
        isActive: false,
        gp: 0,
        goals: 0,
        assists: 0,
        points: 0,
        pim: 0,
      };
      skaterCareerMap.set(r.personId, c);
    }
    if (r.isActive) c.isActive = true;
    c.gp += r.gp;
    c.goals += r.goals;
    c.assists += r.assists;
    c.points += r.points;
    c.pim += r.pim;
  }

  const skaterCareers = Array.from(skaterCareerMap.values()).map((c) => ({
    ...c,
    ptsPerGame: c.gp > 0 ? c.points / c.gp : 0,
  }));

  // =========================================================================
  // 2. GOALIES (filtered by division)
  // =========================================================================
  type GoalieAcc = {
    personId: number;
    seasonId: number;
    teamNames: Set<string>;
    gp: number;
    wins: number;
    losses: number;
    ties: number;
    ga: number;
    saves: number;
    sa: number;
    shutouts: number;
  };

  const goalieSeasonMap = new Map<string, GoalieAcc>();
  const historicGoalieKeys = new Set<string>();

  const getGoalieAcc = (seasonId: number, personId: number): GoalieAcc => {
    const k = `${seasonId}-${personId}`;
    let acc = goalieSeasonMap.get(k);
    if (!acc) {
      acc = {
        personId,
        seasonId,
        teamNames: new Set(),
        gp: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        ga: 0,
        saves: 0,
        sa: 0,
        shutouts: 0,
      };
      goalieSeasonMap.set(k, acc);
    }
    return acc;
  };

  for (const hs of historicStats) {
    if (!hs.isGoalie) continue;
    const divName =
      (hs.divisionId ? divisionById.get(hs.divisionId) : null) ??
      getTeamDivName(hs.teamId);
    if (!matchesDivision(divName, division)) continue;

    historicGoalieKeys.add(`${hs.seasonId}-${hs.personId}`);
    const acc = getGoalieAcc(hs.seasonId, hs.personId);
    const team = hs.teamId ? teamById.get(hs.teamId) : null;
    if (team && !hs.isSub) acc.teamNames.add(team.name);

    const ga = hs.goalsAgainst ?? 0;
    const sv = hs.saves ?? 0;
    acc.gp += hs.gamesPlayed ?? 0;
    acc.wins += hs.wins ?? 0;
    acc.losses += hs.losses ?? 0;
    acc.ties += hs.ties ?? 0;
    acc.ga += ga;
    acc.saves += sv;
    acc.sa += sv + ga;
    acc.shutouts += hs.shutouts ?? 0;
  }

  for (const gg of gameGoalieStats) {
    const game = validGameById.get(gg.gameId);
    if (!game) continue;
    const divName = getTeamDivName(gg.teamId);
    if (!matchesDivision(divName, division)) continue;
    if (historicGoalieKeys.has(`${game.seasonId}-${gg.personId}`)) continue;

    const acc = getGoalieAcc(game.seasonId, gg.personId);
    const team = teamById.get(gg.teamId);
    if (team && !gg.isSub) acc.teamNames.add(team.name);

    const ga = gg.goalsAgainst ?? 0;
    const sa = gg.shotsAgainst ?? (gg.saves !== null ? gg.saves + ga : 0);
    const sv = gg.saves ?? Math.max(0, sa - ga);

    acc.gp += 1;
    if (gg.decision === 'WIN') acc.wins += 1;
    else if (gg.decision === 'LOSS' || gg.decision === 'OTL' || gg.decision === 'SOL')
      acc.losses += 1;
    else if (gg.decision === 'TIE') acc.ties += 1;
    acc.ga += ga;
    acc.saves += sv;
    acc.sa += sa;
    if (ga === 0) acc.shutouts += 1;
  }

  const goalieSeasons = Array.from(goalieSeasonMap.values())
    .map((acc) => {
      const p = personById.get(acc.personId);
      const s = seasonById.get(acc.seasonId);
      if (!p || !s || acc.gp === 0) return null;
      const dec = acc.wins + acc.losses + acc.ties;
      return {
        key: `${s.id}-${p.id}`,
        personId: p.id,
        name: `${p.firstName} ${p.lastName}`.trim(),
        seasonLabel: toShortSeasonLabel(s.name),
        teamName: Array.from(acc.teamNames).sort().join(' / ') || 'Sub',
        isActive: activeSeasonId !== null && s.id === activeSeasonId,
        gp: acc.gp,
        wins: acc.wins,
        losses: acc.losses,
        ties: acc.ties,
        winPct: dec > 0 ? acc.wins / dec : 0,
        ga: acc.ga,
        saves: acc.saves,
        sa: acc.sa,
        gaa: acc.gp > 0 ? acc.ga / acc.gp : 0,
        svPct: acc.sa > 0 ? acc.saves / acc.sa : null,
        shutouts: acc.shutouts,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const goalieCareerMap = new Map<
    number,
    {
      personId: number;
      name: string;
      isActive: boolean;
      gp: number;
      wins: number;
      losses: number;
      ties: number;
      ga: number;
      saves: number;
      sa: number;
      shutouts: number;
    }
  >();

  for (const r of goalieSeasons) {
    let c = goalieCareerMap.get(r.personId);
    if (!c) {
      c = {
        personId: r.personId,
        name: r.name,
        isActive: false,
        gp: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        ga: 0,
        saves: 0,
        sa: 0,
        shutouts: 0,
      };
      goalieCareerMap.set(r.personId, c);
    }
    if (r.isActive) c.isActive = true;
    c.gp += r.gp;
    c.wins += r.wins;
    c.losses += r.losses;
    c.ties += r.ties;
    c.ga += r.ga;
    c.saves += r.saves;
    c.sa += r.sa;
    c.shutouts += r.shutouts;
  }

  const goalieCareers = Array.from(goalieCareerMap.values()).map((c) => {
    const dec = c.wins + c.losses + c.ties;
    return {
      ...c,
      winPct: dec > 0 ? c.wins / dec : 0,
      gaa: c.gp > 0 ? c.ga / c.gp : 0,
      svPct: c.sa > 0 ? c.saves / c.sa : null,
    };
  });

  // =========================================================================
  // 3. TEAMS (filtered by division)
  // =========================================================================
  type TeamSeasonAcc = {
    teamId: number;
    teamName: string;
    seasonId: number;
    seasonLabel: string;
    isActive: boolean;
    gp: number;
    w: number;
    l: number;
    t: number;
    pts: number;
    gf: number;
    ga: number;
    shutouts: number;
    pim: number;
  };

  const teamSeasonMap = new Map<number, TeamSeasonAcc>();
  for (const t of teams) {
    const divName = t.divisionId ? divisionById.get(t.divisionId) ?? null : null;
    if (!matchesDivision(divName, division)) continue;
    const season = seasonById.get(t.seasonId);
    if (!season) continue;

    teamSeasonMap.set(t.id, {
      teamId: t.id,
      teamName: t.name.trim(),
      seasonId: t.seasonId,
      seasonLabel: toShortSeasonLabel(season.name),
      isActive: activeSeasonId !== null && t.seasonId === activeSeasonId,
      gp: 0,
      w: 0,
      l: 0,
      t: 0,
      pts: 0,
      gf: 0,
      ga: 0,
      shutouts: 0,
      pim: 0,
    });
  }

  for (const g of finalGames) {
    if (!g.homeTeamId || !g.awayTeamId) continue;
    const hs = g.homeScore ?? 0;
    const as = g.awayScore ?? 0;
    const home = teamSeasonMap.get(g.homeTeamId);
    const away = teamSeasonMap.get(g.awayTeamId);

    if (home) {
      home.gp++;
      home.gf += hs;
      home.ga += as;
      if (as === 0) home.shutouts++;
      if (hs > as) {
        home.w++;
        home.pts += 2;
      } else if (as > hs) {
        home.l++;
      } else {
        home.t++;
        home.pts += 1;
      }
    }
    if (away) {
      away.gp++;
      away.gf += as;
      away.ga += hs;
      if (hs === 0) away.shutouts++;
      if (as > hs) {
        away.w++;
        away.pts += 2;
      } else if (hs > as) {
        away.l++;
      } else {
        away.t++;
        away.pts += 1;
      }
    }
  }

  for (const s of gameSkaterStats) {
    if (!validGameById.has(s.gameId)) continue;
    const entry = teamSeasonMap.get(s.teamId);
    if (entry) entry.pim += s.pim;
  }

  const teamSeasons = Array.from(teamSeasonMap.values())
    .filter((t) => t.gp > 0)
    .map((t) => ({
      ...t,
      winPct: t.gp > 0 ? t.w / t.gp : 0,
      ptsPerGame: t.gp > 0 ? t.pts / t.gp : 0,
      gfPerGame: t.gp > 0 ? t.gf / t.gp : 0,
      gaPerGame: t.gp > 0 ? t.ga / t.gp : 0,
      diff: t.gf - t.ga,
    }));

  const teamCareerMap = new Map<
    string,
    {
      teamName: string;
      isActive: boolean;
      seasons: Set<number>;
      gp: number;
      w: number;
      l: number;
      t: number;
      pts: number;
      gf: number;
      ga: number;
      shutouts: number;
      pim: number;
    }
  >();

  for (const ts of teamSeasons) {
    const key = ts.teamName.toLowerCase();
    let c = teamCareerMap.get(key);
    if (!c) {
      c = {
        teamName: ts.teamName,
        isActive: false,
        seasons: new Set(),
        gp: 0,
        w: 0,
        l: 0,
        t: 0,
        pts: 0,
        gf: 0,
        ga: 0,
        shutouts: 0,
        pim: 0,
      };
      teamCareerMap.set(key, c);
    }
    c.seasons.add(ts.seasonId);
    if (ts.isActive) c.isActive = true;
    c.gp += ts.gp;
    c.w += ts.w;
    c.l += ts.l;
    c.t += ts.t;
    c.pts += ts.pts;
    c.gf += ts.gf;
    c.ga += ts.ga;
    c.shutouts += ts.shutouts;
    c.pim += ts.pim;
  }

  const teamCareers = Array.from(teamCareerMap.values()).map((c) => ({
    ...c,
    seasonsPlayed: c.seasons.size,
    winPct: c.gp > 0 ? c.w / c.gp : 0,
    ptsPerGame: c.gp > 0 ? c.pts / c.gp : 0,
    gfPerGame: c.gp > 0 ? c.gf / c.gp : 0,
    gaPerGame: c.gp > 0 ? c.ga / c.gp : 0,
    diff: c.gf - c.ga,
  }));

  // =========================================================================
  // 4. BUILD RECORD CARDS (Top 3 + Ties)
  // =========================================================================
  const mapPlayerCareer = (
    list: typeof skaterCareers,
    getVal: (r: (typeof skaterCareers)[number]) => number,
    fmt: (v: number) => string
  ): RecordEntry[] =>
    list.map((r) => ({
      id: String(r.personId),
      name: r.name,
      href: `/players/${r.personId}`,
      value: getVal(r),
      displayValue: fmt(getVal(r)),
      isActive: r.isActive,
    }));

  const mapPlayerSeason = (
    list: typeof skaterSeasons,
    getVal: (r: (typeof skaterSeasons)[number]) => number,
    fmt: (v: number) => string
  ): RecordEntry[] =>
    list.map((r) => ({
      id: r.key,
      name: r.name,
      href: `/players/${r.personId}`,
      subtitle: `${r.seasonLabel} • ${r.teamName}`,
      value: getVal(r),
      displayValue: fmt(getVal(r)),
      isActive: r.isActive,
    }));

  const playerAllTime: RecordCardData[] = [
    {
      id: 'p-at-goals',
      title: 'Goals',
      entries: mapPlayerCareer(topWithTies(skaterCareers, (r) => r.goals), (r) => r.goals, String),
      fullListHref: '/historic/players?tab=all-time&sort=goals&dir=desc',
    },
    {
      id: 'p-at-assists',
      title: 'Assists',
      entries: mapPlayerCareer(topWithTies(skaterCareers, (r) => r.assists), (r) => r.assists, String),
      fullListHref: '/historic/players?tab=all-time&sort=assists&dir=desc',
    },
    {
      id: 'p-at-points',
      title: 'Points',
      entries: mapPlayerCareer(topWithTies(skaterCareers, (r) => r.points), (r) => r.points, String),
      fullListHref: '/historic/players?tab=all-time&sort=points&dir=desc',
    },
    {
      id: 'p-at-ppg',
      title: 'Points Per Game',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapPlayerCareer(
        topWithTies(
          skaterCareers.filter((r) => r.gp >= MIN_GP_RATE_STAT),
          (r) => r.ptsPerGame
        ),
        (r) => r.ptsPerGame,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic/players?tab=all-time&sort=ptsPerGame&dir=desc',
    },
    {
      id: 'p-at-pim',
      title: 'Penalty Minutes',
      entries: mapPlayerCareer(topWithTies(skaterCareers, (r) => r.pim), (r) => r.pim, String),
      fullListHref: '/historic/players?tab=all-time&sort=pim&dir=desc',
    },
  ];

  const playerSingleSeason: RecordCardData[] = [
    {
      id: 'p-ss-goals',
      title: 'Goals',
      entries: mapPlayerSeason(topWithTies(skaterSeasons, (r) => r.goals), (r) => r.goals, String),
      fullListHref: '/historic/players?tab=single-season&sort=goals&dir=desc',
    },
    {
      id: 'p-ss-assists',
      title: 'Assists',
      entries: mapPlayerSeason(topWithTies(skaterSeasons, (r) => r.assists), (r) => r.assists, String),
      fullListHref: '/historic/players?tab=single-season&sort=assists&dir=desc',
    },
    {
      id: 'p-ss-points',
      title: 'Points',
      entries: mapPlayerSeason(topWithTies(skaterSeasons, (r) => r.points), (r) => r.points, String),
      fullListHref: '/historic/players?tab=single-season&sort=points&dir=desc',
    },
    {
      id: 'p-ss-ppg',
      title: 'Points Per Game',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapPlayerSeason(
        topWithTies(
          skaterSeasons.filter((r) => r.gp >= MIN_GP_RATE_STAT),
          (r) => r.ptsPerGame
        ),
        (r) => r.ptsPerGame,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic/players?tab=single-season&sort=ptsPerGame&dir=desc',
    },
    {
      id: 'p-ss-pim',
      title: 'Penalty Minutes',
      entries: mapPlayerSeason(topWithTies(skaterSeasons, (r) => r.pim), (r) => r.pim, String),
      fullListHref: '/historic/players?tab=single-season&sort=pim&dir=desc',
    },
  ];

  const mapGoalieCareer = (
    list: typeof goalieCareers,
    getVal: (r: (typeof goalieCareers)[number]) => number,
    fmt: (v: number) => string
  ): RecordEntry[] =>
    list.map((r) => ({
      id: String(r.personId),
      name: r.name,
      href: `/players/${r.personId}`,
      value: getVal(r),
      displayValue: fmt(getVal(r)),
      isActive: r.isActive,
    }));

  const mapGoalieSeason = (
    list: typeof goalieSeasons,
    getVal: (r: (typeof goalieSeasons)[number]) => number,
    fmt: (v: number) => string
  ): RecordEntry[] =>
    list.map((r) => ({
      id: r.key,
      name: r.name,
      href: `/players/${r.personId}`,
      subtitle: `${r.seasonLabel} • ${r.teamName}`,
      value: getVal(r),
      displayValue: fmt(getVal(r)),
      isActive: r.isActive,
    }));

  const goalieAllTime: RecordCardData[] = [
    {
      id: 'g-at-gaa',
      title: 'GAA (Lowest)',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapGoalieCareer(
        topWithTies(goalieCareers.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.gaa, 'asc'),
        (r) => r.gaa,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic/goalies?tab=all-time&sort=gaa&dir=asc',
    },
    {
      id: 'g-at-saves',
      title: 'Saves',
      entries: mapGoalieCareer(topWithTies(goalieCareers, (r) => r.saves), (r) => r.saves, String),
      fullListHref: '/historic/goalies?tab=all-time&sort=saves&dir=desc',
    },
    {
      id: 'g-at-svpct',
      title: 'Save Percentage',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapGoalieCareer(
        topWithTies(
          goalieCareers.filter((r) => r.gp >= MIN_GP_RATE_STAT && r.svPct !== null),
          (r) => r.svPct!
        ),
        (r) => r.svPct!,
        (v) => v.toFixed(3)
      ),
      fullListHref: '/historic/goalies?tab=all-time&sort=svPct&dir=desc',
    },
    {
      id: 'g-at-so',
      title: 'Shutouts',
      entries: mapGoalieCareer(topWithTies(goalieCareers, (r) => r.shutouts), (r) => r.shutouts, String),
      fullListHref: '/historic/goalies?tab=all-time&sort=shutouts&dir=desc',
    },
    {
      id: 'g-at-gp',
      title: 'Games Played',
      entries: mapGoalieCareer(topWithTies(goalieCareers, (r) => r.gp), (r) => r.gp, String),
      fullListHref: '/historic/goalies?tab=all-time&sort=gp&dir=desc',
    },
    {
      id: 'g-at-wins',
      title: 'Wins',
      entries: mapGoalieCareer(topWithTies(goalieCareers, (r) => r.wins), (r) => r.wins, String),
      fullListHref: '/historic/goalies?tab=all-time&sort=wins&dir=desc',
    },
    {
      id: 'g-at-winpct',
      title: 'Win Percentage',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapGoalieCareer(
        topWithTies(goalieCareers.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.winPct),
        (r) => r.winPct,
        (v) => `${(v * 100).toFixed(1)}%`
      ),
      fullListHref: '/historic/goalies?tab=all-time&sort=winPct&dir=desc',
    },
  ];

  const goalieSingleSeason: RecordCardData[] = [
    {
      id: 'g-ss-gaa',
      title: 'GAA (Lowest)',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapGoalieSeason(
        topWithTies(goalieSeasons.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.gaa, 'asc'),
        (r) => r.gaa,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic/goalies?tab=single-season&sort=gaa&dir=asc',
    },
    {
      id: 'g-ss-saves',
      title: 'Saves',
      entries: mapGoalieSeason(topWithTies(goalieSeasons, (r) => r.saves), (r) => r.saves, String),
      fullListHref: '/historic/goalies?tab=single-season&sort=saves&dir=desc',
    },
    {
      id: 'g-ss-svpct',
      title: 'Save Percentage',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapGoalieSeason(
        topWithTies(
          goalieSeasons.filter((r) => r.gp >= MIN_GP_RATE_STAT && r.svPct !== null),
          (r) => r.svPct!
        ),
        (r) => r.svPct!,
        (v) => v.toFixed(3)
      ),
      fullListHref: '/historic/goalies?tab=single-season&sort=svPct&dir=desc',
    },
    {
      id: 'g-ss-so',
      title: 'Shutouts',
      entries: mapGoalieSeason(topWithTies(goalieSeasons, (r) => r.shutouts), (r) => r.shutouts, String),
      fullListHref: '/historic/goalies?tab=single-season&sort=shutouts&dir=desc',
    },
    {
      id: 'g-ss-gp',
      title: 'Games Played',
      entries: mapGoalieSeason(topWithTies(goalieSeasons, (r) => r.gp), (r) => r.gp, String),
      fullListHref: '/historic/goalies?tab=single-season&sort=gp&dir=desc',
    },
    {
      id: 'g-ss-wins',
      title: 'Wins',
      entries: mapGoalieSeason(topWithTies(goalieSeasons, (r) => r.wins), (r) => r.wins, String),
      fullListHref: '/historic/goalies?tab=single-season&sort=wins&dir=desc',
    },
    {
      id: 'g-ss-winpct',
      title: 'Win Percentage',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapGoalieSeason(
        topWithTies(goalieSeasons.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.winPct),
        (r) => r.winPct,
        (v) => `${(v * 100).toFixed(1)}%`
      ),
      fullListHref: '/historic/goalies?tab=single-season&sort=winPct&dir=desc',
    },
  ];

  const mapTeamCareer = (
    list: typeof teamCareers,
    getVal: (r: (typeof teamCareers)[number]) => number,
    fmt: (v: number) => string
  ): RecordEntry[] =>
    list.map((r) => ({
      id: r.teamName,
      name: r.teamName,
      value: getVal(r),
      displayValue: fmt(getVal(r)),
      isActive: r.isActive,
    }));

  const mapTeamSeason = (
    list: typeof teamSeasons,
    getVal: (r: (typeof teamSeasons)[number]) => number,
    fmt: (v: number) => string
  ): RecordEntry[] =>
    list.map((r) => ({
      id: String(r.teamId),
      name: r.teamName,
      href: `/teams/${r.teamId}`,
      subtitle: r.seasonLabel,
      value: getVal(r),
      displayValue: fmt(getVal(r)),
      isActive: r.isActive,
    }));

  const teamAllTime: RecordCardData[] = [
    {
      id: 't-at-seasons',
      title: 'Seasons Played',
      entries: mapTeamCareer(topWithTies(teamCareers, (r) => r.seasonsPlayed), (r) => r.seasonsPlayed, String),
      fullListHref: '/historic?tab=all-time&sort=seasonsPlayed&dir=desc',
    },
    {
      id: 't-at-gp',
      title: 'Games Played',
      entries: mapTeamCareer(topWithTies(teamCareers, (r) => r.gp), (r) => r.gp, String),
      fullListHref: '/historic?tab=all-time&sort=gp&dir=desc',
    },
    {
      id: 't-at-wins',
      title: 'Wins',
      entries: mapTeamCareer(topWithTies(teamCareers, (r) => r.w), (r) => r.w, String),
      fullListHref: '/historic?tab=all-time&sort=w&dir=desc',
    },
    {
      id: 't-at-winpct',
      title: 'Win Percentage',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamCareer(
        topWithTies(teamCareers.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.winPct),
        (r) => r.winPct,
        (v) => v.toFixed(3)
      ),
      fullListHref: '/historic?tab=all-time&sort=winPct&dir=desc',
    },
    {
      id: 't-at-ties',
      title: 'Ties',
      entries: mapTeamCareer(topWithTies(teamCareers, (r) => r.t), (r) => r.t, String),
      fullListHref: '/historic?tab=all-time&sort=t&dir=desc',
    },
    {
      id: 't-at-pts',
      title: 'Points',
      entries: mapTeamCareer(topWithTies(teamCareers, (r) => r.pts), (r) => r.pts, String),
      fullListHref: '/historic?tab=all-time&sort=pts&dir=desc',
    },
    {
      id: 't-at-ptspg',
      title: 'Points Per Game',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamCareer(
        topWithTies(teamCareers.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.ptsPerGame),
        (r) => r.ptsPerGame,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic?tab=all-time&sort=ptsPct&dir=desc',
    },
    {
      id: 't-at-gf',
      title: 'Goals For (Most)',
      entries: mapTeamCareer(topWithTies(teamCareers, (r) => r.gf), (r) => r.gf, String),
      fullListHref: '/historic?tab=all-time&sort=gf&dir=desc',
    },
    {
      id: 't-at-ga',
      title: 'Goals Against (Fewest)',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamCareer(
        topWithTies(teamCareers.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.ga, 'asc'),
        (r) => r.ga,
        String
      ),
      fullListHref: '/historic?tab=all-time&sort=ga&dir=asc',
    },
    {
      id: 't-at-gfpg',
      title: 'Goals For / Game (Most)',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamCareer(
        topWithTies(teamCareers.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.gfPerGame),
        (r) => r.gfPerGame,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic?tab=all-time&sort=gfPerGame&dir=desc',
    },
    {
      id: 't-at-gapg',
      title: 'Goals Against / Game (Fewest)',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamCareer(
        topWithTies(teamCareers.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.gaPerGame, 'asc'),
        (r) => r.gaPerGame,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic?tab=all-time&sort=gaPerGame&dir=asc',
    },
    {
      id: 't-at-diff',
      title: 'Goal Differential',
      entries: mapTeamCareer(
        topWithTies(teamCareers, (r) => r.diff),
        (r) => r.diff,
        (v) => (v > 0 ? `+${v}` : String(v))
      ),
      fullListHref: '/historic?tab=all-time&sort=diff&dir=desc',
    },
    {
      id: 't-at-so',
      title: 'Shutouts',
      entries: mapTeamCareer(topWithTies(teamCareers, (r) => r.shutouts), (r) => r.shutouts, String),
      fullListHref: '/historic?tab=all-time&sort=ga&dir=asc',
    },
    {
      id: 't-at-pim',
      title: 'Penalty Minutes',
      entries: mapTeamCareer(topWithTies(teamCareers, (r) => r.pim), (r) => r.pim, String),
      fullListHref: '/historic?tab=all-time&sort=pim&dir=desc',
    },
  ];

  const teamSingleSeason: RecordCardData[] = [
    {
      id: 't-ss-wins',
      title: 'Wins',
      entries: mapTeamSeason(topWithTies(teamSeasons, (r) => r.w), (r) => r.w, String),
      fullListHref: '/historic?tab=single-season&sort=w&dir=desc',
    },
    {
      id: 't-ss-winpct',
      title: 'Win Percentage',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamSeason(
        topWithTies(teamSeasons.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.winPct),
        (r) => r.winPct,
        (v) => v.toFixed(3)
      ),
      fullListHref: '/historic?tab=single-season&sort=winPct&dir=desc',
    },
    {
      id: 't-ss-ties',
      title: 'Ties',
      entries: mapTeamSeason(topWithTies(teamSeasons, (r) => r.t), (r) => r.t, String),
      fullListHref: '/historic?tab=single-season&sort=t&dir=desc',
    },
    {
      id: 't-ss-pts',
      title: 'Points',
      entries: mapTeamSeason(topWithTies(teamSeasons, (r) => r.pts), (r) => r.pts, String),
      fullListHref: '/historic?tab=single-season&sort=pts&dir=desc',
    },
    {
      id: 't-ss-ptspg',
      title: 'Points Per Game',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamSeason(
        topWithTies(teamSeasons.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.ptsPerGame),
        (r) => r.ptsPerGame,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic?tab=single-season&sort=ptsPct&dir=desc',
    },
    {
      id: 't-ss-gf',
      title: 'Goals For (Most)',
      entries: mapTeamSeason(topWithTies(teamSeasons, (r) => r.gf), (r) => r.gf, String),
      fullListHref: '/historic?tab=single-season&sort=gf&dir=desc',
    },
    {
      id: 't-ss-ga',
      title: 'Goals Against (Fewest)',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamSeason(
        topWithTies(teamSeasons.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.ga, 'asc'),
        (r) => r.ga,
        String
      ),
      fullListHref: '/historic?tab=single-season&sort=ga&dir=asc',
    },
    {
      id: 't-ss-gfpg',
      title: 'Goals For / Game (Most)',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamSeason(
        topWithTies(teamSeasons.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.gfPerGame),
        (r) => r.gfPerGame,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic?tab=single-season&sort=gfPerGame&dir=desc',
    },
    {
      id: 't-ss-gapg',
      title: 'Goals Against / Game (Fewest)',
      note: `Min. ${MIN_GP_RATE_STAT} GP`,
      entries: mapTeamSeason(
        topWithTies(teamSeasons.filter((r) => r.gp >= MIN_GP_RATE_STAT), (r) => r.gaPerGame, 'asc'),
        (r) => r.gaPerGame,
        (v) => v.toFixed(2)
      ),
      fullListHref: '/historic?tab=single-season&sort=gaPerGame&dir=asc',
    },
    {
      id: 't-ss-diff',
      title: 'Goal Differential',
      entries: mapTeamSeason(
        topWithTies(teamSeasons, (r) => r.diff),
        (r) => r.diff,
        (v) => (v > 0 ? `+${v}` : String(v))
      ),
      fullListHref: '/historic?tab=single-season&sort=diff&dir=desc',
    },
    {
      id: 't-ss-so',
      title: 'Shutouts',
      entries: mapTeamSeason(topWithTies(teamSeasons, (r) => r.shutouts), (r) => r.shutouts, String),
      fullListHref: '/historic?tab=single-season&sort=ga&dir=asc',
    },
    {
      id: 't-ss-pim',
      title: 'Penalty Minutes',
      entries: mapTeamSeason(topWithTies(teamSeasons, (r) => r.pim), (r) => r.pim, String),
      fullListHref: '/historic?tab=single-season&sort=pim&dir=desc',
    },
  ];

  // =========================================================================
  // 5. BUILD MILESTONES (Exclusive Stair-Step Tiers)
  // =========================================================================
  const milestonesAllTime = {
    players: [
      {
        id: 'm-at-p-goals',
        title: 'Career Goals',
        tiers: buildMilestoneTiers(skaterCareers, [50, 100, 150], 'Goals', (r) => r.goals, (r) => ({
          id: String(r.personId),
          name: r.name,
          href: `/players/${r.personId}`,
          value: r.goals,
          displayValue: String(r.goals),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-at-p-assists',
        title: 'Career Assists',
        tiers: buildMilestoneTiers(skaterCareers, [50, 100, 150], 'Assists', (r) => r.assists, (r) => ({
          id: String(r.personId),
          name: r.name,
          href: `/players/${r.personId}`,
          value: r.assists,
          displayValue: String(r.assists),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-at-p-points',
        title: 'Career Points',
        tiers: buildMilestoneTiers(skaterCareers, [100, 150, 200], 'Points', (r) => r.points, (r) => ({
          id: String(r.personId),
          name: r.name,
          href: `/players/${r.personId}`,
          value: r.points,
          displayValue: String(r.points),
          isActive: r.isActive,
        })),
      },
    ],
    goalies: [
      {
        id: 'm-at-g-wins',
        title: 'Career Wins',
        tiers: buildMilestoneTiers(goalieCareers, [25, 50, 75], 'Wins', (r) => r.wins, (r) => ({
          id: String(r.personId),
          name: r.name,
          href: `/players/${r.personId}`,
          value: r.wins,
          displayValue: String(r.wins),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-at-g-gp',
        title: 'Career Games Played',
        tiers: buildMilestoneTiers(goalieCareers, [50, 100, 150], 'GP', (r) => r.gp, (r) => ({
          id: String(r.personId),
          name: r.name,
          href: `/players/${r.personId}`,
          value: r.gp,
          displayValue: String(r.gp),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-at-g-saves',
        title: 'Career Saves',
        tiers: buildMilestoneTiers(goalieCareers, [1000, 2000, 3000], 'Saves', (r) => r.saves, (r) => ({
          id: String(r.personId),
          name: r.name,
          href: `/players/${r.personId}`,
          value: r.saves,
          displayValue: r.saves.toLocaleString(),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-at-g-so',
        title: 'Career Shutouts',
        tiers: buildMilestoneTiers(goalieCareers, [10, 15], 'Shutouts', (r) => r.shutouts, (r) => ({
          id: String(r.personId),
          name: r.name,
          href: `/players/${r.personId}`,
          value: r.shutouts,
          displayValue: String(r.shutouts),
          isActive: r.isActive,
        })),
      },
    ],
    teams: [
      {
        id: 'm-at-t-gp',
        title: 'Career Games Played',
        tiers: buildMilestoneTiers(teamCareers, [100, 150], 'GP', (r) => r.gp, (r) => ({
          id: r.teamName,
          name: r.teamName,
          value: r.gp,
          displayValue: String(r.gp),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-at-t-wins',
        title: 'Career Wins',
        tiers: buildMilestoneTiers(teamCareers, [50, 75], 'Wins', (r) => r.w, (r) => ({
          id: r.teamName,
          name: r.teamName,
          value: r.w,
          displayValue: String(r.w),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-at-t-pts',
        title: 'Career Points',
        tiers: buildMilestoneTiers(teamCareers, [100, 150], 'Points', (r) => r.pts, (r) => ({
          id: r.teamName,
          name: r.teamName,
          value: r.pts,
          displayValue: String(r.pts),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-at-t-gf',
        title: 'Career Goals For',
        tiers: buildMilestoneTiers(teamCareers, [500], 'Goals', (r) => r.gf, (r) => ({
          id: r.teamName,
          name: r.teamName,
          value: r.gf,
          displayValue: String(r.gf),
          isActive: r.isActive,
        })),
      },
    ],
  };

  const milestonesSingleSeason = {
    players: [
      {
        id: 'm-ss-p-goals',
        title: 'Single-Season Goals',
        tiers: buildMilestoneTiers(skaterSeasons, [25, 30], 'Goals', (r) => r.goals, (r) => ({
          id: r.key,
          name: r.name,
          href: `/players/${r.personId}`,
          subtitle: `${r.seasonLabel} • ${r.teamName}`,
          value: r.goals,
          displayValue: String(r.goals),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-ss-p-assists',
        title: 'Single-Season Assists',
        tiers: buildMilestoneTiers(skaterSeasons, [25, 30], 'Assists', (r) => r.assists, (r) => ({
          id: r.key,
          name: r.name,
          href: `/players/${r.personId}`,
          subtitle: `${r.seasonLabel} • ${r.teamName}`,
          value: r.assists,
          displayValue: String(r.assists),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-ss-p-points',
        title: 'Single-Season Points',
        tiers: buildMilestoneTiers(skaterSeasons, [50, 60], 'Points', (r) => r.points, (r) => ({
          id: r.key,
          name: r.name,
          href: `/players/${r.personId}`,
          subtitle: `${r.seasonLabel} • ${r.teamName}`,
          value: r.points,
          displayValue: String(r.points),
          isActive: r.isActive,
        })),
      },
    ],
    goalies: [
      {
        id: 'm-ss-g-wins',
        title: 'Single-Season Wins',
        tiers: buildMilestoneTiers(goalieSeasons, [15, 20], 'Wins', (r) => r.wins, (r) => ({
          id: r.key,
          name: r.name,
          href: `/players/${r.personId}`,
          subtitle: `${r.seasonLabel} • ${r.teamName}`,
          value: r.wins,
          displayValue: String(r.wins),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-ss-g-saves',
        title: 'Single-Season Saves',
        tiers: buildMilestoneTiers(goalieSeasons, [500, 600], 'Saves', (r) => r.saves, (r) => ({
          id: r.key,
          name: r.name,
          href: `/players/${r.personId}`,
          subtitle: `${r.seasonLabel} • ${r.teamName}`,
          value: r.saves,
          displayValue: r.saves.toLocaleString(),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-ss-g-so',
        title: 'Single-Season Shutouts',
        tiers: buildMilestoneTiers(goalieSeasons, [5, 10], 'Shutouts', (r) => r.shutouts, (r) => ({
          id: r.key,
          name: r.name,
          href: `/players/${r.personId}`,
          subtitle: `${r.seasonLabel} • ${r.teamName}`,
          value: r.shutouts,
          displayValue: String(r.shutouts),
          isActive: r.isActive,
        })),
      },
    ],
    teams: [
      {
        id: 'm-ss-t-wins',
        title: 'Single-Season Wins',
        tiers: buildMilestoneTiers(teamSeasons, [20], 'Wins', (r) => r.w, (r) => ({
          id: String(r.teamId),
          name: r.teamName,
          href: `/teams/${r.teamId}`,
          subtitle: r.seasonLabel,
          value: r.w,
          displayValue: String(r.w),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-ss-t-pts',
        title: 'Single-Season Points',
        tiers: buildMilestoneTiers(teamSeasons, [40], 'Points', (r) => r.pts, (r) => ({
          id: String(r.teamId),
          name: r.teamName,
          href: `/teams/${r.teamId}`,
          subtitle: r.seasonLabel,
          value: r.pts,
          displayValue: String(r.pts),
          isActive: r.isActive,
        })),
      },
      {
        id: 'm-ss-t-gf',
        title: 'Single-Season Goals For',
        tiers: buildMilestoneTiers(teamSeasons, [125], 'Goals', (r) => r.gf, (r) => ({
          id: String(r.teamId),
          name: r.teamName,
          href: `/teams/${r.teamId}`,
          subtitle: r.seasonLabel,
          value: r.gf,
          displayValue: String(r.gf),
          isActive: r.isActive,
        })),
      },
    ],
  };

  return {
    division,
    playerAllTime,
    playerSingleSeason,
    goalieAllTime,
    goalieSingleSeason,
    teamAllTime,
    teamSingleSeason,
    milestonesAllTime,
    milestonesSingleSeason,
  };
}