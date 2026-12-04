// src/lib/games.ts
import { db } from '@/prisma/db';

const ACTIVE_SEASON_EXTERNAL_ID = '15916';

export interface ScheduleGame {
  id: number;
  externalGameSheetId: string | null;
  scheduledAt: string | null; // ISO string for safe Client Component serialization
  location: string | null;
  status: string;
  gameType: string;
  divisionName: string;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: number | null;
  awayScore: number | null;
}

export interface BoxScoreGoal {
  id: number;
  period: number;
  timeInPeriod: string;
  teamId: number;
  teamName: string;
  scorerName: string;
  assist1Name: string | null;
  assist2Name: string | null;
  flags: string[];
}

export interface BoxScorePenalty {
  id: number;
  period: number;
  timeInPeriod: string;
  teamId: number;
  teamName: string;
  playerName: string;
  servedByName: string | null;
  infraction: string;
  penaltyClass: string;
  durationMinutes: number;
}

export interface BoxScoreSkater {
  id: number;
  personId: number;
  name: string;
  jerseyNumber: string | null;
  goals: number;
  assists: number;
  points: number;
  pim: number;
  ppGoals: number;
  shGoals: number;
  gwg: number;
  shots: number | null;
}

export interface BoxScoreGoalie {
  id: number;
  personId: number;
  name: string;
  isSub: boolean;
  shotsAgainst: number | null;
  saves: number | null;
  goalsAgainst: number;
  minutesPlayed: number | null;
  decision: string | null;
  svPct: number | null;
}

export interface GameBoxScoreData {
  id: number;
  externalGameSheetId: string | null;
  seasonName: string;
  divisionName: string;
  scheduledAt: string | null;
  location: string | null;
  status: string;
  gameType: string;
  homeTeam: { id: number; name: string; score: number | null };
  awayTeam: { id: number; name: string; score: number | null };
  goals: BoxScoreGoal[];
  penalties: BoxScorePenalty[];
  awaySkaters: BoxScoreSkater[];
  homeSkaters: BoxScoreSkater[];
  awayGoalies: BoxScoreGoalie[];
  homeGoalies: BoxScoreGoalie[];
  officials: Array<{ id: number; name: string; role: string }>;
}

export async function getScheduleData() {
  const season =
    (await db.orm.public.Season.where({
      externalGameSheetId: ACTIVE_SEASON_EXTERNAL_ID,
    }).first()) ?? (await db.orm.public.Season.all())[0];

  if (!season) {
    return {
      seasonName: 'No Season Found',
      divisions: [] as string[],
      games: [] as ScheduleGame[],
    };
  }

  const [divisions, teams, games] = await Promise.all([
    db.orm.public.Division.where({ seasonId: season.id }).all(),
    db.orm.public.Team.where({ seasonId: season.id }).all(),
    db.orm.public.Game.where({ seasonId: season.id }).all(),
  ]);

  const divisionById = new Map(divisions.map((d) => [d.id, d.name]));
  const teamById = new Map(teams.map((t) => [t.id, t]));

  const formattedGames: ScheduleGame[] = games
    .map((g) => {
      const home = g.homeTeamId ? teamById.get(g.homeTeamId) : undefined;
      const away = g.awayTeamId ? teamById.get(g.awayTeamId) : undefined;
      const divId = home?.divisionId ?? away?.divisionId ?? null;

      return {
        id: g.id,
        externalGameSheetId: g.externalGameSheetId ?? null,
        scheduledAt: g.scheduledAt ? new Date(g.scheduledAt).toISOString() : null,
        location: g.location ?? null,
        status: g.status,
        gameType: g.gameType,
        divisionName: divId ? divisionById.get(divId) ?? 'Unassigned' : 'Unassigned',
        homeTeamName: home?.name ?? 'TBD',
        awayTeamName: away?.name ?? 'TBD',
        homeScore: g.homeScore ?? null,
        awayScore: g.awayScore ?? null,
      };
    })
    .sort((a, b) => {
      const ta = a.scheduledAt ? new Date(a.scheduledAt).getTime() : 0;
      const tb = b.scheduledAt ? new Date(b.scheduledAt).getTime() : 0;
      return ta - tb;
    });

  return {
    seasonName: season.name,
    divisions: divisions.map((d) => d.name).sort(),
    games: formattedGames,
  };
}

export async function getGameBoxScore(gameId: number): Promise<GameBoxScoreData | null> {
  const game = await db.orm.public.Game.where({ id: gameId }).first();
  if (!game) return null;

  const [
    season,
    homeTeam,
    awayTeam,
    people,
    skaterStats,
    goalieStats,
    goalEvents,
    penaltyEvents,
    officials,
  ] = await Promise.all([
    db.orm.public.Season.where({ id: game.seasonId }).first(),
    game.homeTeamId ? db.orm.public.Team.where({ id: game.homeTeamId }).first() : null,
    game.awayTeamId ? db.orm.public.Team.where({ id: game.awayTeamId }).first() : null,
    db.orm.public.Person.all(),
    db.orm.public.GameSkaterStat.where({ gameId: game.id }).all(),
    db.orm.public.GameGoalieStat.where({ gameId: game.id }).all(),
    db.orm.public.GoalEvent.where({ gameId: game.id }).all(),
    db.orm.public.PenaltyEvent.where({ gameId: game.id }).all(),
    db.orm.public.GameOfficial.where({ gameId: game.id }).all(),
  ]);

  const divId = homeTeam?.divisionId ?? awayTeam?.divisionId ?? null;
  const division = divId
    ? await db.orm.public.Division.where({ id: divId }).first()
    : null;

  const personById = new Map(
    people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()])
  );

  const teamNameFor = (teamId: number) => {
    if (teamId === homeTeam?.id) return homeTeam.name;
    if (teamId === awayTeam?.id) return awayTeam.name;
    return 'Unknown';
  };

  // Sort events by period ascending, then clock time descending (e.g. 17:45 before 02:10)
  const parseClockSeconds = (clock: string) => {
    const [m, s] = clock.split(':').map(Number);
    return (Number.isNaN(m) ? 0 : m) * 60 + (Number.isNaN(s) ? 0 : s);
  };

  const goals: BoxScoreGoal[] = goalEvents
    .map((g) => {
      const flags: string[] = [];
      if (g.isPowerPlay) flags.push('PP');
      if (g.isShortHanded) flags.push('SH');
      if (g.isEmptyNet) flags.push('EN');
      if (g.isGameWinner) flags.push('GWG');
      if (g.isPenaltyShot) flags.push('PS');
      if (g.isShootout) flags.push('SO');

      return {
        id: g.id,
        period: g.period,
        timeInPeriod: g.timeInPeriod,
        teamId: g.teamId,
        teamName: teamNameFor(g.teamId),
        scorerName: g.scorerId ? personById.get(g.scorerId) ?? 'Unknown' : 'Unknown',
        assist1Name: g.assist1Id ? personById.get(g.assist1Id) ?? null : null,
        assist2Name: g.assist2Id ? personById.get(g.assist2Id) ?? null : null,
        flags,
      };
    })
    .sort(
      (a, b) =>
        a.period - b.period ||
        parseClockSeconds(b.timeInPeriod) - parseClockSeconds(a.timeInPeriod)
    );

  const penalties: BoxScorePenalty[] = penaltyEvents
    .map((p) => ({
      id: p.id,
      period: p.period,
      timeInPeriod: p.timeInPeriod,
      teamId: p.teamId,
      teamName: teamNameFor(p.teamId),
      playerName: p.playerId ? personById.get(p.playerId) ?? 'Bench Minor' : 'Bench Minor',
      servedByName: p.servedById ? personById.get(p.servedById) ?? null : null,
      infraction: p.infraction,
      penaltyClass: p.penaltyClass,
      durationMinutes: Number(p.durationMinutes),
    }))
    .sort(
      (a, b) =>
        a.period - b.period ||
        parseClockSeconds(b.timeInPeriod) - parseClockSeconds(a.timeInPeriod)
    );

  const mapSkaters = (teamId: number | undefined): BoxScoreSkater[] =>
    skaterStats
      .filter((s) => s.teamId === teamId)
      .map((s) => ({
        id: s.id,
        personId: s.personId,
        name: personById.get(s.personId) ?? `Player #${s.personId}`,
        jerseyNumber: s.jerseyNumber ?? null,
        goals: s.goals,
        assists: s.assists,
        points: s.points,
        pim: s.pim,
        ppGoals: s.ppGoals,
        shGoals: s.shGoals,
        gwg: s.gwg,
        shots: s.shots ?? null,
      }))
      .sort((a, b) => b.points - a.points || b.goals - a.goals || a.name.localeCompare(b.name));

  const mapGoalies = (teamId: number | undefined): BoxScoreGoalie[] =>
    goalieStats
      .filter((g) => g.teamId === teamId)
      .map((g) => {
        const sa = g.shotsAgainst ?? null;
        const sv = g.saves ?? null;
        return {
          id: g.id,
          personId: g.personId,
          name: personById.get(g.personId) ?? `Goalie #${g.personId}`,
          isSub: Boolean(g.isSub),
          shotsAgainst: sa,
          saves: sv,
          goalsAgainst: g.goalsAgainst,
          minutesPlayed: g.minutesPlayed !== null ? Number(g.minutesPlayed) : null,
          decision: g.decision ?? null,
          svPct: sa && sa > 0 && sv !== null ? sv / sa : null,
        };
      });

  return {
    id: game.id,
    externalGameSheetId: game.externalGameSheetId ?? null,
    seasonName: season?.name ?? 'CIDL Season',
    divisionName: division?.name ?? 'Unassigned',
    scheduledAt: game.scheduledAt ? new Date(game.scheduledAt).toISOString() : null,
    location: game.location ?? null,
    status: game.status,
    gameType: game.gameType,
    homeTeam: {
      id: homeTeam?.id ?? 0,
      name: homeTeam?.name ?? 'Home TBD',
      score: game.homeScore ?? null,
    },
    awayTeam: {
      id: awayTeam?.id ?? 0,
      name: awayTeam?.name ?? 'Visitor TBD',
      score: game.awayScore ?? null,
    },
    goals,
    penalties,
    awaySkaters: mapSkaters(awayTeam?.id),
    homeSkaters: mapSkaters(homeTeam?.id),
    awayGoalies: mapGoalies(awayTeam?.id),
    homeGoalies: mapGoalies(homeTeam?.id),
    officials: officials.map((o) => ({
      id: o.id,
      name: personById.get(o.personId) ?? 'Official',
      role: o.role,
    })),
  };
}