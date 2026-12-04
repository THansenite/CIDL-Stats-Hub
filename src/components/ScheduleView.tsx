'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import type { ScheduleGame } from '@/lib/games';

interface ScheduleViewProps {
  seasonName: string;
  divisions: string[];
  games: ScheduleGame[];
}

type StatusFilter = 'ALL' | 'FINAL' | 'UPCOMING';

function formatDateTime(iso: string | null): { date: string; time: string } {
  if (!iso) return { date: 'TBD', time: '' };
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString('en-US', {
      timeZone: 'America/Chicago',
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }),
    time: d.toLocaleTimeString('en-US', {
      timeZone: 'America/Chicago',
      hour: 'numeric',
      minute: '2-digit',
    }),
  };
}

export default function ScheduleView({
  seasonName,
  divisions,
  games,
}: ScheduleViewProps) {
  const [selectedDivision, setSelectedDivision] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  const filteredGames = useMemo(() => {
    return games.filter((g) => {
      if (selectedDivision !== 'All' && g.divisionName !== selectedDivision) {
        return false;
      }
      if (statusFilter === 'FINAL' && g.status !== 'FINAL') return false;
      if (statusFilter === 'UPCOMING' && g.status === 'FINAL') return false;
      return true;
    });
  }, [games, selectedDivision, statusFilter]);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Header */}
        <header className="flex flex-col gap-4 border-b border-slate-800 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link
              href="/"
              className="text-xs font-semibold uppercase tracking-widest text-sky-400 hover:text-sky-300"
            >
              ← Back to Standings &amp; Leaders
            </Link>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
              League Schedule
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {seasonName} • Showing {filteredGames.length} of {games.length} games
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Status Filter */}
            <div className="flex rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs">
              {(['ALL', 'FINAL', 'UPCOMING'] as StatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                    statusFilter === st
                      ? 'bg-slate-800 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {st === 'ALL' ? 'All Games' : st === 'FINAL' ? 'Completed' : 'Upcoming'}
                </button>
              ))}
            </div>

            {/* Division Filter */}
            <div className="flex flex-wrap gap-1.5">
              {['All', ...divisions].map((div) => (
                <button
                  key={div}
                  type="button"
                  onClick={() => setSelectedDivision(div)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    selectedDivision === div
                      ? 'bg-sky-500 text-slate-950'
                      : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  {div}
                </button>
              ))}
            </div>
          </div>
        </header>

        {/* Games Table */}
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-3 py-3">Div</th>
                  <th className="px-4 py-3">Visitor</th>
                  <th className="px-3 py-3 text-center">Score</th>
                  <th className="px-4 py-3">Home</th>
                  <th className="px-4 py-3">Rink</th>
                  <th className="px-4 py-3 text-right">Box Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredGames.map((g) => {
                  const { date, time } = formatDateTime(g.scheduledAt);
                  const isFinal = g.status === 'FINAL';

                  return (
                    <tr
                      key={g.id}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-white">{date}</div>
                        <div className="text-xs text-slate-400">{time}</div>
                      </td>
                      <td className="px-3 py-3 text-slate-400">{g.divisionName}</td>
                      <td className="px-4 py-3 font-medium text-slate-200">
                        {g.awayTeamName}
                      </td>
                      <td className="px-3 py-3 text-center whitespace-nowrap">
                        {isFinal ? (
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1 font-bold text-white">
                            <span>{g.awayScore ?? 0}</span>
                            <span className="text-slate-500">-</span>
                            <span>{g.homeScore ?? 0}</span>
                          </span>
                        ) : (
                          <span className="text-xs uppercase tracking-wider text-slate-500">
                            {g.status}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-200">
                        {g.homeTeamName}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-400">
                        {g.location ?? '—'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {isFinal ? (
                          <Link
                            href={`/games/${g.id}`}
                            className="inline-flex items-center rounded-md bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-400 ring-1 ring-inset ring-sky-500/30 hover:bg-sky-500/20"
                          >
                            Box Score →
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-600">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </main>
  );
}