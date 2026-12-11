'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type {
  HistoricPlayerCareerRow,
  HistoricPlayerSeasonRow,
} from '@/lib/historic-leaders';

type Tab = 'all-time' | 'single-season';
type CareerSortKey =
  | 'playerName'
  | 'seasonsPlayed'
  | 'gp'
  | 'goals'
  | 'assists'
  | 'points'
  | 'ptsPerGame'
  | 'pim'
  | 'ppGoals'
  | 'shGoals'
  | 'gwg';
type SeasonSortKey =
  | 'playerName'
  | 'seasonLabel'
  | 'teamName'
  | 'gp'
  | 'goals'
  | 'assists'
  | 'points'
  | 'ptsPerGame'
  | 'pim'
  | 'ppGoals'
  | 'shGoals'
  | 'gwg';

const VALID_CAREER_SORT_KEYS: readonly CareerSortKey[] = [
  'playerName',
  'seasonsPlayed',
  'gp',
  'goals',
  'assists',
  'points',
  'ptsPerGame',
  'pim',
  'ppGoals',
  'shGoals',
  'gwg',
];

const VALID_SEASON_SORT_KEYS: readonly SeasonSortKey[] = [
  'playerName',
  'seasonLabel',
  'teamName',
  'gp',
  'goals',
  'assists',
  'points',
  'ptsPerGame',
  'pim',
  'ppGoals',
  'shGoals',
  'gwg',
];

export function HistoricPlayerLeadersTabs({
  allTimeRows,
  singleSeasonRows,
  seasonOptions,
}: {
  allTimeRows: HistoricPlayerCareerRow[];
  singleSeasonRows: HistoricPlayerSeasonRow[];
  seasonOptions: { label: string; name: string }[];
}) {
  const searchParams = useSearchParams();
  const initialTab: Tab =
    searchParams.get('tab') === 'single-season' ? 'single-season' : 'all-time';
  const rawSort = searchParams.get('sort');
  const initialDir: 'asc' | 'desc' =
    searchParams.get('dir') === 'asc' ? 'asc' : 'desc';

  const initialCareerKey: CareerSortKey =
    initialTab === 'all-time' &&
    rawSort &&
    VALID_CAREER_SORT_KEYS.includes(rawSort as CareerSortKey)
      ? (rawSort as CareerSortKey)
      : 'points';

  const initialSeasonKey: SeasonSortKey =
    initialTab === 'single-season' &&
    rawSort &&
    VALID_SEASON_SORT_KEYS.includes(rawSort as SeasonSortKey)
      ? (rawSort as SeasonSortKey)
      : 'points';

  const [tab, setTab] = useState<Tab>(initialTab);
  const [search, setSearch] = useState('');
  const [seasonFilter, setSeasonFilter] = useState('ALL');
  const [showCurrent, setShowCurrent] = useState(true);

  const [careerSort, setCareerSort] = useState<{
    key: CareerSortKey;
    dir: 'asc' | 'desc';
  }>({
    key: initialCareerKey,
    dir: initialTab === 'all-time' && rawSort ? initialDir : 'desc',
  });
  const [seasonSort, setSeasonSort] = useState<{
    key: SeasonSortKey;
    dir: 'asc' | 'desc';
  }>({
    key: initialSeasonKey,
    dir: initialTab === 'single-season' && rawSort ? initialDir : 'desc',
  });

  const toggleCareerSort = (key: CareerSortKey) =>
    setCareerSort((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc',
    }));

  const toggleSeasonSort = (key: SeasonSortKey) =>
    setSeasonSort((prev) => ({
      key,
      dir: prev.key === key && prev.dir === 'desc' ? 'asc' : 'desc',
    }));

  const filteredCareer = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? allTimeRows.filter(
          (r) =>
            r.playerName.toLowerCase().includes(q) ||
            r.teams.toLowerCase().includes(q)
        )
      : [...allTimeRows];

    list.sort((a, b) => {
      const av = a[careerSort.key];
      const bv = b[careerSort.key];
      const cmp =
        typeof av === 'string' && typeof bv === 'string'
          ? av.localeCompare(bv)
          : Number(av) - Number(bv);
      return careerSort.dir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [allTimeRows, search, careerSort]);

  const filteredSeason = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = singleSeasonRows.filter((r) => {
      if (!showCurrent && r.isCurrentSeason) return false;
      if (seasonFilter !== 'ALL' && r.seasonLabel !== seasonFilter) return false;
      if (
        q &&
        !r.playerName.toLowerCase().includes(q) &&
        !r.teamName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const av = a[seasonSort.key];
      const bv = b[seasonSort.key];
      const cmp =
        typeof av === 'string' && typeof bv === 'string'
          ? av.localeCompare(bv)
          : Number(av) - Number(bv);
      return seasonSort.dir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [singleSeasonRows, search, seasonFilter, showCurrent, seasonSort]);

  return (
    <div className="space-y-4">
      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg bg-slate-900 p-1 ring-1 ring-slate-800">
          <button
            onClick={() => setTab('all-time')}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === 'all-time'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            All-Time Leaders
          </button>
          <button
            onClick={() => setTab('single-season')}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
              tab === 'single-season'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Single-Season Records
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search player or team..."
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
          />
          {tab === 'single-season' && (
            <>
              <select
                value={seasonFilter}
                onChange={(e) => setSeasonFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 focus:border-sky-400 focus:outline-none"
              >
                <option value="ALL">All Seasons</option>
                {seasonOptions.map((s) => (
                  <option key={s.label} value={s.label}>
                    {s.label}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={showCurrent}
                  onChange={(e) => setShowCurrent(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-800 text-sky-500"
                />
                Show Current Season (26-27)
              </label>
            </>
          )}
        </div>
      </div>

      <p className="text-xs text-slate-400">
        Highlighted rows indicate active players (2026-27 season).
      </p>

      {/* Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/60">
        {tab === 'all-time' ? (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-900/90 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-3 py-3">#</th>
                <th className="cursor-pointer px-3 py-3" onClick={() => toggleCareerSort('playerName')}>Player</th>
                <th className="px-3 py-3">Teams</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('seasonsPlayed')}>SZN</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('gp')}>GP</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('goals')}>G</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('assists')}>A</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('points')}>PTS</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('ptsPerGame')}>P/G</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('pim')}>PIM</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('ppGoals')}>PPG</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('shGoals')}>SHG</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleCareerSort('gwg')}>GWG</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredCareer.map((r, idx) => (
                <tr
                  key={r.personId}
                  className={
                    r.isActive
                      ? 'border-l-2 border-sky-400 bg-sky-500/10 hover:bg-sky-500/15'
                      : 'hover:bg-slate-800/40'
                  }
                >
                  <td className="px-3 py-2.5 text-slate-500">{idx + 1}</td>
                  <td className="px-3 py-2.5 font-medium text-slate-100">
                    <Link href={`/players/${r.personId}`} className="hover:text-sky-300 hover:underline">
                      {r.playerName}
                    </Link>
                  </td>
                  <td className="max-w-[220px] truncate px-3 py-2.5 text-xs text-slate-400" title={r.teams}>
                    {r.teams}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">{r.seasonsPlayed}</td>
                  <td className="px-3 py-2.5 text-right text-slate-300">{r.gp}</td>
                  <td className="px-3 py-2.5 text-right text-slate-200">{r.goals}</td>
                  <td className="px-3 py-2.5 text-right text-slate-200">{r.assists}</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-white">{r.points}</td>
                  <td className="px-3 py-2.5 text-right text-slate-300">{r.ptsPerGame.toFixed(2)}</td>
                  <td className="px-3 py-2.5 text-right text-slate-300">{r.pim}</td>
                  <td className="px-3 py-2.5 text-right text-slate-400">{r.ppGoals}</td>
                  <td className="px-3 py-2.5 text-right text-slate-400">{r.shGoals}</td>
                  <td className="px-3 py-2.5 text-right text-slate-400">{r.gwg}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-900/90 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-3 py-3">#</th>
                <th className="cursor-pointer px-3 py-3" onClick={() => toggleSeasonSort('playerName')}>Player</th>
                <th className="cursor-pointer px-3 py-3" onClick={() => toggleSeasonSort('seasonLabel')}>Season</th>
                <th className="cursor-pointer px-3 py-3" onClick={() => toggleSeasonSort('teamName')}>Team</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSeasonSort('gp')}>GP</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSeasonSort('goals')}>G</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSeasonSort('assists')}>A</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSeasonSort('points')}>PTS</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSeasonSort('ptsPerGame')}>P/G</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSeasonSort('pim')}>PIM</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSeasonSort('ppGoals')}>PPG</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSeasonSort('shGoals')}>SHG</th>
                <th className="cursor-pointer px-3 py-3 text-right" onClick={() => toggleSeasonSort('gwg')}>GWG</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredSeason.map((r, idx) => (
                <tr
                  key={r.key}
                  className={
                    r.isCurrentSeason
                      ? 'border-l-2 border-sky-400 bg-sky-500/10 hover:bg-sky-500/15'
                      : 'hover:bg-slate-800/40'
                  }
                >
                  <td className="px-3 py-2.5 text-slate-500">{idx + 1}</td>
                  <td className="px-3 py-2.5 font-medium text-slate-100">
                    <Link href={`/players/${r.personId}`} className="hover:text-sky-300 hover:underline">
                      {r.playerName}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                      {r.seasonLabel}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">{r.teamName}</td>
                  <td className="px-3 py-2.5 text-right text-slate-300">{r.gp}</td>
                  <td className="px-3 py-2.5 text-right text-slate-200">{r.goals}</td>
                  <td className="px-3 py-2.5 text-right text-slate-200">{r.assists}</td>
                  <td className="px-3 py-2.5 text-right font-semibold text-white">{r.points}</td>
                  <td className="px-3 py-2.5 text-right text-slate-300">{r.ptsPerGame.toFixed(2)}</td>
                  <td className="px-3 py-2.5 text-right text-slate-300">{r.pim}</td>
                  <td className="px-3 py-2.5 text-right text-slate-400">{r.ppGoals}</td>
                  <td className="px-3 py-2.5 text-right text-slate-400">{r.shGoals}</td>
                  <td className="px-3 py-2.5 text-right text-slate-400">{r.gwg}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}