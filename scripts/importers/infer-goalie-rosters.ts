// scripts/importers/infer-goalie-rosters.ts
import 'dotenv/config';
import { db } from '../../src/prisma/db';

interface GoalieTeamTotals {
  personId: number;
  gp: number;
  minutes: number;
  statIds: number[];
  historicStatIds: number[];
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const cleanSubs = args.includes('--clean-rosters');

  if (dryRun) {
    console.log('--- DRY RUN MODE (no database writes) ---\n');
  }

  const [seasons, teams, people, rosterEntries, goalieStats, historicStats] =
    await Promise.all([
      db.orm.public.Season.all(),
      db.orm.public.Team.all(),
      db.orm.public.Person.all(),
      db.orm.public.RosterEntry.where({ role: 'GOALIE' }).all(),
      db.orm.public.GameGoalieStat.all(),
      db.orm.public.HistoricSeasonStat.where({ isGoalie: true }).all(),
    ]);

  const seasonById = new Map(seasons.map((s) => [s.id, s]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const personById = new Map(
    people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()])
  );

  // Track existing explicit goalie rosters by teamId
  const existingRosterByTeam = new Map<number, typeof rosterEntries>();
  for (const r of rosterEntries) {
    const list = existingRosterByTeam.get(r.teamId) ?? [];
    list.push(r);
    existingRosterByTeam.set(r.teamId, list);
  }

  // Group goalie appearances by teamId -> personId
  const appearancesByTeam = new Map<number, Map<number, GoalieTeamTotals>>();

const addAppearance = (
  teamId: number,
  personId: number,
  gpDelta: number,
  minutesDelta: number,
  statId?: number,
  historicStatId?: number
) => {
  let teamMap = appearancesByTeam.get(teamId);
  if (!teamMap) {
    teamMap = new Map();
    appearancesByTeam.set(teamId, teamMap);
  }
  let entry = teamMap.get(personId);
  if (!entry) {
    entry = { personId, gp: 0, minutes: 0, statIds: [], historicStatIds: [] };
    teamMap.set(personId, entry);
  }
  entry.gp += gpDelta;
  entry.minutes += minutesDelta;
  if (statId !== undefined) entry.statIds.push(statId);
  if (historicStatId !== undefined) entry.historicStatIds.push(historicStatId);
};

for (const g of goalieStats) {
  addAppearance(g.teamId, g.personId, 1, Number(g.minutesPlayed ?? 0), g.id);
}

for (const h of historicStats) {
  if (!h.teamId) continue;
  const teamMap = appearancesByTeam.get(h.teamId);
  const alreadyCounted = Boolean(teamMap?.has(h.personId));
  addAppearance(
    h.teamId,
    h.personId,
    alreadyCounted ? 0 : (h.gamesPlayed ?? 0),
    0,
    undefined,
    h.id
  );
}

  for (const g of goalieStats) {
    addAppearance(g.teamId, g.personId, 1, Number(g.minutesPlayed ?? 0), g.id);
  }

  // Also account for season-only historic rows where game logs don't exist
  for (const h of historicStats) {
    if (!h.teamId) continue;
    const teamMap = appearancesByTeam.get(h.teamId);
    if (teamMap?.has(h.personId)) continue; // Already counted via GameGoalieStat
    addAppearance(h.teamId, h.personId, h.gamesPlayed ?? 0, 0);
  }

let rostersCreated = 0;
  let rostersRemoved = 0;
  let statsMarkedRostered = 0;
  let statsMarkedSub = 0;
  let historicMarkedRostered = 0;
  let historicMarkedSub = 0;

  for (const [teamId, goalieMap] of appearancesByTeam) {
    const team = teamById.get(teamId);
    if (!team) continue;

    const seasonName = seasonById.get(team.seasonId)?.name ?? `Season #${team.seasonId}`;
    const existingRosters = existingRosterByTeam.get(teamId) ?? [];

    // Determine rostered goalie(s):
    // 1. If explicit RosterEntry rows already exist (and not cleaning), honor them.
    // 2. Otherwise, pick the goalie with the most GP (tiebreak: most minutes).
    let rosteredPersonIds: Set<number>;

    if (existingRosters.length > 0 && !cleanSubs) {
      rosteredPersonIds = new Set(existingRosters.map((r) => r.personId));
    } else {
      const ranked = Array.from(goalieMap.values()).sort(
        (a, b) => b.gp - a.gp || b.minutes - a.minutes || a.personId - b.personId
      );
      if (ranked.length === 0) continue;

      const primary = ranked[0];
      rosteredPersonIds = new Set([primary.personId]);

      const primaryName = personById.get(primary.personId) ?? `Person #${primary.personId}`;
      const subs = ranked.slice(1);

      if (subs.length > 0 || existingRosters.length === 0) {
        const subSummary = subs
          .map((s) => `${personById.get(s.personId) ?? s.personId} (${s.gp} GP)`)
          .join(', ');
        console.log(
          `[${seasonName}] ${team.name}: Rostered = ${primaryName} (${primary.gp} GP)` +
            (subs.length > 0 ? ` | Subs = ${subSummary}` : '')
        );
      }

      // Ensure RosterEntry exists for primary goalie
      const hasPrimaryRoster = existingRosters.some(
        (r) => r.personId === primary.personId
      );
      if (!hasPrimaryRoster) {
        if (!dryRun) {
          await db.orm.public.RosterEntry.create({
            seasonId: team.seasonId,
            teamId: team.id,
            personId: primary.personId,
            role: 'GOALIE',
            status: 'ACTIVE',
          });
        }
        rostersCreated++;
      }

      // Optionally remove erroneous RosterEntry rows for sub goalies
      if (cleanSubs) {
        for (const r of existingRosters) {
          if (!rosteredPersonIds.has(r.personId)) {
            if (!dryRun) {
              await db.orm.public.RosterEntry.where({ id: r.id }).delete();
            }
            rostersRemoved++;
          }
        }
      }
    }

// Update GameGoalieStat.isSub for all goalies on this team
    for (const entry of goalieMap.values()) {
      const shouldBeSub = !rosteredPersonIds.has(entry.personId);
      for (const statId of entry.statIds) {
        const current = goalieStats.find((s) => s.id === statId);
        if (!current || Boolean(current.isSub) === shouldBeSub) continue;

        if (!dryRun) {
          await db.orm.public.GameGoalieStat.where({ id: statId }).update({
            isSub: shouldBeSub,
          });
        }
        if (shouldBeSub) statsMarkedSub++;
        else statsMarkedRostered++;
      }

      // Update HistoricSeasonStat.isSub for all goalies on this team
      for (const historicId of entry.historicStatIds) {
        const current = historicStats.find((h) => h.id === historicId);
        if (!current || Boolean(current.isSub) === shouldBeSub) continue;

        if (!dryRun) {
          await db.orm.public.HistoricSeasonStat.where({ id: historicId }).update({
            isSub: shouldBeSub,
          });
        }
        if (shouldBeSub) historicMarkedSub++;
        else historicMarkedRostered++;
      }
    }
  }

  console.log('\nSummary:');
  console.table({
    rostersCreated,
    rostersRemoved,
    statsMarkedRostered,
    statsMarkedSub,
    historicMarkedRostered,
    historicMarkedSub,
  });
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Goalie roster inference failed:', err);
    process.exit(1);
  });