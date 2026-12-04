'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import type {
  GoalieLeader,
  SeasonOption,
  SkaterLeader,
  TeamStanding,
} from '@/lib/stats';

interface LeagueDashboardProps {
  seasonName: string;
  selectedSeasonId: number;
  seasons: SeasonOption[];
  standingsByDivision: Record<string, TeamStanding[]>;
  skaterLeaders: SkaterLeader[];
  goalieLeaders: GoalieLeader[];
  finalGamesCount: number;
}

type SortDir = 'asc' | 'desc';

interface SortState<K extends string> {
  key: K;
  dir: SortDir;
}

type StandingSortKey = 'teamName' | 'gp' | 'w' | 'l' | 't' | 'pts' | 'gf' | 'ga' | 'diff';
type SkaterSortKey = 'name' | 'teamName' | 'divisionName' | 'gp' | 'g' | 'a' | 'pts' | 'ppg' | 'gwg' | 'pim';
type GoalieSortKey = 'name' | 'teamName' | 'divisionName' | 'gp' | 'w' | 'sa' | 'sv' | 'ga' | 'svPct' | 'gaa';

function compareValues(
  a: string | number | null,
  b: string | number | null,
  dir: SortDir
): number {
  // Always push null values (e.g. missing SV% or GAA) to the bottom
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;

  if (typeof a === 'string' && typeof b === 'string') {
    const cmp = a.localeCompare(b);
    return dir === 'asc' ? cmp : -cmp;
  }

  const cmp = Number(a) - Number(b);
  return dir === 'asc' ? cmp : -cmp;
}

function SortHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  align = 'right',
  defaultDir = 'desc',
  className = '',
}: {
  label: string;
  sortKey: K;
  sort: SortState<K>;
  onSort: (key: K, defaultDir: SortDir) => void;
  align?: 'left' | 'right';
  defaultDir?: SortDir;
  className?: string;
}) {
  const isActive = sort.key === sortKey;
  return (
    <th
      className={`select-none cursor-pointer transition-colors hover:text-white ${
        align === 'right' ? 'text-right' : 'text-left'
      } ${isActive ? 'text-sky-400' : ''} ${className}`}
      onClick={() => onSort(sortKey, defaultDir)}
    >
      <span className="inline-flex items-center gap-1">
        {align === 'right' && isActive && (
          <span className="text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>
        )}
        {label}
        {align === 'left' && isActive && (
          <span className="text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>
        )}
      </span>
    </th>
  );
}

function takeTopWithTies<T>(
  items: T[],
  limit: number,
  compare: (a: T, b: T) => number
): T[] {
  const sorted = [...items].sort(compare);
  if (sorted.length <= limit) return sorted;

  const cutoffItem = sorted[limit - 1];
  const result = sorted.slice(0, limit);

  // Include anyone immediately after the cutoff who is completely tied on all criteria
  for (let i = limit; i < sorted.length; i++) {
    if (compare(sorted[i], cutoffItem) === 0) {
      result.push(sorted[i]);
    } else {
      break;
    }
  }

  return result;
}

// Skaters: Points (desc) -> Goals (desc) -> Assists (desc)
function compareSkaters(a: SkaterLeader, b: SkaterLeader): number {
  return b.pts - a.pts || b.g - a.g || b.a - a.a;
}

// Goalies: GAA (asc, nulls last) -> SV% (desc, nulls last)
function compareGoalies(a: GoalieLeader, b: GoalieLeader): number {
  const gaaA = a.gaa ?? Number.POSITIVE_INFINITY;
  const gaaB = b.gaa ?? Number.POSITIVE_INFINITY;
  if (gaaA !== gaaB) return gaaA - gaaB;

  const svA = a.svPct ?? -1;
  const svB = b.svPct ?? -1;
  return svB - svA;
}

export default function LeagueDashboard({
  seasonName,
  selectedSeasonId,
  seasons,
  standingsByDivision,
  skaterLeaders,
  goalieLeaders,
  finalGamesCount,
}: LeagueDashboardProps) {
  const router = useRouter();

  const divisionNames = useMemo(
    () => Object.keys(standingsByDivision).sort(),
    [standingsByDivision]
  );

  const [selectedDivision, setSelectedDivision] = useState<string>('All');
  const [showAllSkaters, setShowAllSkaters] = useState<boolean>(false);
  const [showAllGoalies, setShowAllGoalies] = useState<boolean>(false);

  const [standingSort, setStandingSort] = useState<SortState<StandingSortKey>>({
    key: 'pts',
    dir: 'desc',
  });
  const [skaterSort, setSkaterSort] = useState<SortState<SkaterSortKey>>({
    key: 'pts',
    dir: 'desc',
  });
  const [goalieSort, setGoalieSort] = useState<SortState<GoalieSortKey>>({
    key: 'gaa',
    dir: 'asc',
  });

  function handleSeasonChange(nextSeasonId: string) {
    setSelectedDivision('All');
    setShowAllSkaters(false);
    setShowAllGoalies(false);
    router.push(`/?season=${nextSeasonId}`);
  }

  function toggleSort<K extends string>(
    setter: React.Dispatch<React.SetStateAction<SortState<K>>>,
    key: K,
    defaultDir: SortDir
  ) {
    setter((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: defaultDir }
    );
  }

  const visibleDivisions = useMemo(
    () =>
      selectedDivision === 'All'
        ? divisionNames
        : divisionNames.filter((d) => d === selectedDivision),
    [divisionNames, selectedDivision]
  );

  const sortedStandingsByDivision = useMemo(() => {
    const result: Record<string, TeamStanding[]> = {};
    for (const div of visibleDivisions) {
      result[div] = [...(standingsByDivision[div] ?? [])].sort((a, b) => {
        const primary = compareValues(a[standingSort.key], b[standingSort.key], standingSort.dir);
        if (primary !== 0) return primary;
        return b.pts - a.pts || b.w - a.w || b.diff - a.diff;
      });
    }
    return result;
  }, [visibleDivisions, standingsByDivision, standingSort]);

  const divisionSkaters = useMemo(
    () =>
      selectedDivision === 'All'
        ? skaterLeaders
        : skaterLeaders.filter((p) => p.divisionName === selectedDivision),
    [skaterLeaders, selectedDivision]
  );

  const topSkaters = useMemo(
    () => takeTopWithTies(divisionSkaters, 10, compareSkaters),
    [divisionSkaters]
  );

  const displayedSkaters = useMemo(() => {
    const base = showAllSkaters ? divisionSkaters : topSkaters;
    return [...base].sort((a, b) => {
      const primary = compareValues(a[skaterSort.key], b[skaterSort.key], skaterSort.dir);
      if (primary !== 0) return primary;
      return compareSkaters(a, b);
    });
  }, [showAllSkaters, divisionSkaters, topSkaters, skaterSort]);

  const divisionGoalies = useMemo(
    () =>
      selectedDivision === 'All'
        ? goalieLeaders
        : goalieLeaders.filter((g) => g.divisionName === selectedDivision),
    [goalieLeaders, selectedDivision]
  );

  const topGoalies = useMemo(
    () => takeTopWithTies(divisionGoalies, 5, compareGoalies),
    [divisionGoalies]
  );

  const displayedGoalies = useMemo(() => {
    const base = showAllGoalies ? divisionGoalies : topGoalies;
    return [...base].sort((a, b) => {
      const primary = compareValues(a[goalieSort.key], b[goalieSort.key], goalieSort.dir);
      if (primary !== 0) return primary;
      return compareGoalies(a, b);
    });
  }, [showAllGoalies, divisionGoalies, topGoalies, goalieSort]);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Header + Season Selector + Division Filter Tabs */}
        <header className="flex flex-col gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              CIDL Hockey Stats Hub
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
              {seasonName}
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              Standings and leaderboards calculated from {finalGamesCount} completed
              game{finalGamesCount === 1 ? '' : 's'} in Neon.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {seasons.length > 0 && (
              <select
                aria-label="Select Season"
                value={selectedSeasonId}
                onChange={(e) => handleSeasonChange(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm font-medium text-white focus:border-sky-500 focus:outline-none"
              >
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex flex-wrap gap-2">
              {['All', ...divisionNames].map((div) => {
                const active = selectedDivision === div;
                return (
                  <button
                    key={div}
                    type="button"
                    onClick={() => setSelectedDivision(div)}
                    className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-sky-500 text-slate-950'
                        : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
                    }`}
                  >
                    {div}
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        {/* Division Standings */}
        <section className="space-y-6">
          <h2 className="text-xl font-semibold text-white">League Standings</h2>
          <div className="grid gap-6 lg:grid-cols-1">
            {visibleDivisions.map((division) => (
              <div
                key={division}
                className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60"
              >
                <div className="border-b border-slate-800 bg-slate-900 px-4 py-3">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
                    {division}
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                      <tr>
                        <SortHeader
                          label="Team"
                          sortKey="teamName"
                          sort={standingSort}
                          onSort={(k, d) => toggleSort(setStandingSort, k, d)}
                          align="left"
                          defaultDir="asc"
                          className="px-4 py-3"
                        />
                        <SortHeader label="GP" sortKey="gp" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="W" sortKey="w" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="L" sortKey="l" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="T" sortKey="t" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="PTS" sortKey="pts" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3 font-bold text-white" />
                        <SortHeader label="GF" sortKey="gf" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-3 py-3" />
                        <SortHeader label="GA" sortKey="ga" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} defaultDir="asc" className="px-3 py-3" />
                        <SortHeader label="DIFF" sortKey="diff" sort={standingSort} onSort={(k, d) => toggleSort(setStandingSort, k, d)} className="px-4 py-3" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {sortedStandingsByDivision[division].map((team) => (
                        <tr
                          key={team.teamId}
                          className="hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="px-4 py-3 font-medium text-white">
                            <Link
                              className="hover:text-sky-400 transition-colors"
                              href={`/teams/${team.teamId}`}
                            >
                              {team.teamName}
                            </Link>
                          </td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.gp}</td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.w}</td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.l}</td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.t}</td>
                          <td className="px-3 py-3 text-right font-bold text-sky-400">
                            {team.pts}
                          </td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.gf}</td>
                          <td className="px-3 py-3 text-right text-slate-300">{team.ga}</td>
                          <td
                            className={`px-4 py-3 text-right font-medium ${
                              team.diff > 0
                                ? 'text-emerald-400'
                                : team.diff < 0
                                ? 'text-rose-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {team.diff > 0 ? `+${team.diff}` : team.diff}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Skater Leaders */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold text-white">
              Skater Leaders{' '}
              <span className="text-sm font-normal text-slate-400">
                ({displayedSkaters.length} of {divisionSkaters.length})
              </span>
            </h2>
            {topSkaters.length < divisionSkaters.length && (
              <button
                type="button"
                onClick={() => setShowAllSkaters((prev) => !prev)}
                className="text-sm font-medium text-sky-400 hover:text-sky-300"
              >
                {showAllSkaters ? 'Show Top 10' : `Show All ${divisionSkaters.length}`}
              </button>
            )}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <SortHeader label="Player" sortKey="name" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} align="left" defaultDir="asc" className="px-4 py-3" />
                    <SortHeader label="Team" sortKey="teamName" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} align="left" defaultDir="asc" className="px-4 py-3" />
                    <SortHeader label="Div" sortKey="divisionName" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} align="left" defaultDir="asc" className="px-3 py-3" />
                    <SortHeader label="GP" sortKey="gp" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="G" sortKey="g" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="A" sortKey="a" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="PTS" sortKey="pts" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3 font-bold text-white" />
                    <SortHeader label="PPG" sortKey="ppg" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="GWG" sortKey="gwg" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="PIM" sortKey="pim" sort={skaterSort} onSort={(k, d) => toggleSort(setSkaterSort, k, d)} className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {displayedSkaters.map((p, idx) => (
                    <tr
                      key={`${p.personId}-${p.teamName}`}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-2.5 text-slate-500">{idx + 1}</td>
                      <td className="px-4 py-2.5 font-medium text-white">
                        <Link
                          className="hover:text-sky-400 transition-colors"
                          href={`/players/${p.personId}`}
                        >
                          {p.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{p.teamName}</td>
                      <td className="px-3 py-2.5 text-slate-400">{p.divisionName}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.gp}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.g}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.a}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-sky-400">
                        {p.pts}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.ppg}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{p.gwg}</td>
                      <td className="px-4 py-2.5 text-right text-slate-300">{p.pim}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Goalie Leaders */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold text-white">
              Goalie Leaders{' '}
              <span className="text-sm font-normal text-slate-400">
                ({displayedGoalies.length} of {divisionGoalies.length})
              </span>
            </h2>
            {topGoalies.length < divisionGoalies.length && (
              <button
                type="button"
                onClick={() => setShowAllGoalies((prev) => !prev)}
                className="text-sm font-medium text-sky-400 hover:text-sky-300"
              >
                {showAllGoalies ? 'Show Top 5' : `Show All ${divisionGoalies.length}`}
              </button>
            )}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                  <tr>
                    <SortHeader label="Goalie" sortKey="name" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} align="left" defaultDir="asc" className="px-4 py-3" />
                    <SortHeader label="Team" sortKey="teamName" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} align="left" defaultDir="asc" className="px-4 py-3" />
                    <SortHeader label="Div" sortKey="divisionName" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} align="left" defaultDir="asc" className="px-3 py-3" />
                    <SortHeader label="GP" sortKey="gp" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="W-L-T" sortKey="w" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="SA" sortKey="sa" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="SV" sortKey="sv" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3" />
                    <SortHeader label="GA" sortKey="ga" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} defaultDir="asc" className="px-3 py-3" />
                    <SortHeader label="SV%" sortKey="svPct" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} className="px-3 py-3 font-bold text-white" />
                    <SortHeader label="GAA" sortKey="gaa" sort={goalieSort} onSort={(k, d) => toggleSort(setGoalieSort, k, d)} defaultDir="asc" className="px-4 py-3 font-bold text-white" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {displayedGoalies.map((g) => (
                    <tr
                      key={`${g.personId}-${g.teamName}`}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-2.5 font-medium text-white">
                        <Link
                          className="hover:text-sky-400 transition-colors"
                          href={`/players/${g.personId}`}
                        >
                          {g.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{g.teamName}</td>
                      <td className="px-3 py-2.5 text-slate-400">{g.divisionName}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{g.gp}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">
                        {g.w}-{g.l}-{g.t}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{g.sa}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{g.sv}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{g.ga}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-emerald-400">
                        {g.svPct !== null ? g.svPct.toFixed(3) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold text-sky-400">
                        {g.gaa !== null ? g.gaa.toFixed(2) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}