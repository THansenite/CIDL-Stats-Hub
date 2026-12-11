'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { SingleSeasonTeamStanding } from '@/lib/historic';

type SortDir = 'asc' | 'desc';
type SortKey =
  | 'teamName'
  | 'seasonLabel'
  | 'gp'
  | 'w'
  | 'l'
  | 't'
  | 'winPct'
  | 'pts'
  | 'ptsPct'
  | 'gf'
  | 'ga'
  | 'gfPerGame'
  | 'gaPerGame'
  | 'diff'
  | 'pim';

const VALID_SORT_KEYS: readonly SortKey[] = [
  'teamName',
  'seasonLabel',
  'gp',
  'w',
  'l',
  't',
  'winPct',
  'pts',
  'ptsPct',
  'gf',
  'ga',
  'gfPerGame',
  'gaPerGame',
  'diff',
  'pim',
];

function compareDefault(
  a: SingleSeasonTeamStanding,
  b: SingleSeasonTeamStanding
): number {
  return (
    b.pts - a.pts ||
    b.w - a.w ||
    b.gf - a.gf ||
    a.teamName.localeCompare(b.teamName)
  );
}

export default function HistoricSeasonStandingsTable({
  seasonStandings,
}: {
  seasonStandings: SingleSeasonTeamStanding[];
}) {
  const searchParams = useSearchParams();
  const isSingleSeasonTab = searchParams.get('tab') === 'single-season';
  const rawSort = searchParams.get('sort');
  const rawDir = searchParams.get('dir');

  const initialKey: SortKey =
    isSingleSeasonTab && rawSort && VALID_SORT_KEYS.includes(rawSort as SortKey)
      ? (rawSort as SortKey)
      : 'winPct';

  const initialDir: SortDir =
    isSingleSeasonTab && rawSort && (rawDir === 'asc' || rawDir === 'desc')
      ? rawDir
      : 'desc';

  const [showCurrentTeams, setShowCurrentTeams] = useState<boolean>(true);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({
    key: initialKey,
    dir: initialDir,
  });

  function handleSort(key: SortKey, defaultDir: SortDir = 'desc') {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: defaultDir }
    );
  }

  const displayed = useMemo(() => {
    const filtered = showCurrentTeams
      ? seasonStandings
      : seasonStandings.filter((row) => !row.isCurrentSeason);

    return [...filtered].sort((a, b) => {
      const valA = a[sort.key];
      const valB = b[sort.key];

      let primary = 0;
      if (typeof valA === 'string' && typeof valB === 'string') {
        primary = valA.localeCompare(valB);
      } else {
        primary = Number(valA) - Number(valB);
      }

      if (primary !== 0) return sort.dir === 'asc' ? primary : -primary;
      return compareDefault(a, b);
    });
  }, [seasonStandings, showCurrentTeams, sort]);

  const thClass = (key: SortKey, align: 'left' | 'right' = 'right') =>
    `select-none cursor-pointer transition-colors hover:text-white ${
      align === 'right' ? 'text-right' : 'text-left'
    } ${sort.key === key ? 'text-sky-400' : ''}`;

  const arrow = (key: SortKey) =>
    sort.key === key ? (
      <span className="ml-1 text-[10px]">{sort.dir === 'asc' ? '▲' : '▼'}</span>
    ) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-400">
          Showing {displayed.length} team season{displayed.length === 1 ? '' : 's'}
        </p>

        <label className="inline-flex cursor-pointer items-center gap-2.5 select-none rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-sm font-medium text-slate-200 hover:border-slate-700">
          <input
            type="checkbox"
            checked={showCurrentTeams}
            onChange={(e) => setShowCurrentTeams(e.target.checked)}
            className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-sky-500 focus:ring-sky-500"
          />
          <span>Show Current Teams (26-27)</span>
        </label>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
              <tr>
                <th className="px-4 py-3">#</th>
                <th
                  className={`px-4 py-3 ${thClass('teamName', 'left')}`}
                  onClick={() => handleSort('teamName', 'asc')}
                >
                  Team{arrow('teamName')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('seasonLabel', 'left')}`}
                  onClick={() => handleSort('seasonLabel', 'desc')}
                >
                  Season{arrow('seasonLabel')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gp')}`}
                  onClick={() => handleSort('gp')}
                >
                  GP{arrow('gp')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('w')}`}
                  onClick={() => handleSort('w')}
                >
                  W{arrow('w')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('l')}`}
                  onClick={() => handleSort('l')}
                >
                  L{arrow('l')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('t')}`}
                  onClick={() => handleSort('t')}
                >
                  T{arrow('t')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('winPct')}`}
                  onClick={() => handleSort('winPct')}
                >
                  WIN%{arrow('winPct')}
                </th>
                <th
                  className={`px-3 py-3 font-bold text-white ${thClass('pts')}`}
                  onClick={() => handleSort('pts')}
                >
                  PTS{arrow('pts')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('ptsPct')}`}
                  onClick={() => handleSort('ptsPct')}
                >
                  PTS%{arrow('ptsPct')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gf')}`}
                  onClick={() => handleSort('gf')}
                >
                  GF{arrow('gf')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('ga')}`}
                  onClick={() => handleSort('ga', 'asc')}
                >
                  GA{arrow('ga')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gfPerGame')}`}
                  onClick={() => handleSort('gfPerGame')}
                >
                  GF/G{arrow('gfPerGame')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('gaPerGame')}`}
                  onClick={() => handleSort('gaPerGame', 'asc')}
                >
                  GA/G{arrow('gaPerGame')}
                </th>
                <th
                  className={`px-3 py-3 ${thClass('diff')}`}
                  onClick={() => handleSort('diff')}
                >
                  DIFF{arrow('diff')}
                </th>
                <th
                  className={`px-4 py-3 ${thClass('pim')}`}
                  onClick={() => handleSort('pim')}
                >
                  PIM{arrow('pim')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {displayed.map((team, idx) => (
                <tr
                  key={team.teamId}
                  className={`transition-colors ${
                    team.isCurrentSeason
                      ? 'bg-sky-500/10 hover:bg-sky-500/20'
                      : 'hover:bg-slate-800/40'
                  }`}
                >
                  <td
                    className={`px-4 py-2.5 ${
                      team.isCurrentSeason
                        ? 'border-l-2 border-sky-400 text-sky-300 font-medium'
                        : 'text-slate-500'
                    }`}
                  >
                    {idx + 1}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-white">
                    <Link
                      href={`/teams/${team.teamId}`}
                      className="hover:text-sky-400 transition-colors"
                    >
                      {team.teamName}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${
                        team.isCurrentSeason
                          ? 'bg-sky-500/20 text-sky-300 ring-1 ring-inset ring-sky-500/40'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {team.seasonLabel}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gp}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.w}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.l}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.t}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.winPct.toFixed(3)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold text-sky-400">
                    {team.pts}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.ptsPct.toFixed(3)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gf}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.ga}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gfPerGame.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-slate-300">
                    {team.gaPerGame.toFixed(2)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-medium ${
                      team.diff > 0
                        ? 'text-emerald-400'
                        : team.diff < 0
                        ? 'text-rose-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {team.diff > 0 ? `+${team.diff}` : team.diff}
                  </td>
                  <td className="px-4 py-2.5 text-right text-slate-300">
                    {team.pim}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}