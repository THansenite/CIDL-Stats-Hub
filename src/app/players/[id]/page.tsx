// src/app/players/[id]/page.tsx
import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getPlayerProfile } from '@/lib/profiles';

export default function PlayerProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading player profile...</div>
        </main>
      }
    >
      <PlayerProfileContent params={params} />
    </Suspense>
  );
}

function formatDate(iso: string | null): string {
  if (!iso) return 'TBD';
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
  });
}

async function PlayerProfileContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const personId = Number.parseInt(id, 10);
  if (Number.isNaN(personId)) notFound();

  const player = await getPlayerProfile(personId);
  if (!player) notFound();

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Header */}
        <header className="space-y-4 border-b border-slate-800 pb-6">
          <Link
            href="/"
            className="text-xs font-semibold uppercase tracking-widest text-sky-400 hover:text-sky-300"
          >
            ← Back to Standings &amp; Leaders
          </Link>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-white">
                {player.name}
              </h1>
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {player.rosters.map((r, idx) => (
                  <Link
                    key={`${r.teamId}-${idx}`}
                    href={`/teams/${r.teamId}`}
                    className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-slate-300 hover:border-sky-500/50 hover:text-white transition-colors"
                  >
                    {r.jerseyNumber ? `#${r.jerseyNumber} ` : ''}
                    {r.teamName} ({r.divisionName})
                  </Link>
                ))}
                {player.isGoalieSubList && (
                  <span className="rounded-md bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-300">
                    Goalie Sub List
                  </span>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Skater Season Totals + Game Log */}
        {player.skaterTotals && (
          <section className="space-y-4">
            <h2 className="text-xl font-semibold text-white">Skater Stats</h2>

            <div className="grid grid-cols-3 gap-3 sm:grid-cols-7">
              {[
                { label: 'GP', value: player.skaterTotals.gp },
                { label: 'G', value: player.skaterTotals.g },
                { label: 'A', value: player.skaterTotals.a },
                { label: 'PTS', value: player.skaterTotals.pts, accent: true },
                { label: 'PPG', value: player.skaterTotals.ppg },
                { label: 'GWG', value: player.skaterTotals.gwg },
                { label: 'PIM', value: player.skaterTotals.pim },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-center"
                >
                  <div className="text-xs uppercase text-slate-400">
                    {stat.label}
                  </div>
                  <div
                    className={`mt-1 text-xl font-bold ${
                      stat.accent ? 'text-sky-400' : 'text-white'
                    }`}
                  >
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Team</th>
                      <th className="px-4 py-3">Opponent</th>
                      <th className="px-3 py-3 text-right">G</th>
                      <th className="px-3 py-3 text-right">A</th>
                      <th className="px-3 py-3 text-right font-bold text-white">PTS</th>
                      <th className="px-3 py-3 text-right">PIM</th>
                      <th className="px-4 py-3 text-right">Game</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {player.skaterGameLog.map((g) => (
                      <tr key={g.gameId} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 text-slate-300 whitespace-nowrap">
                          {formatDate(g.scheduledAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <Link
                            href={`/teams/${g.teamId}`}
                            className="text-slate-300 hover:text-white"
                          >
                            {g.teamName}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5">
                          {g.opponentId ? (
                            <Link
                              href={`/teams/${g.opponentId}`}
                              className="text-white hover:text-sky-400"
                            >
                              {g.opponentName}
                            </Link>
                          ) : (
                            g.opponentName
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.goals}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.assists}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-sky-400">
                          {g.points}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.pim}</td>
                        <td className="px-4 py-2.5 text-right">
                          <Link
                            href={`/games/${g.gameId}`}
                            className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                          >
                            Box →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* Goalie Season Totals + Game Log */}
        {player.goalieTotals && (
          <section className="space-y-4">
            <h2 className="text-xl font-semibold text-white">Goalie Stats</h2>

            <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {[
                { label: 'GP', value: player.goalieTotals.gp },
                {
                  label: 'W-L-T',
                  value: `${player.goalieTotals.w}-${player.goalieTotals.l}-${player.goalieTotals.t}`,
                },
                { label: 'SA', value: player.goalieTotals.sa },
                { label: 'SV', value: player.goalieTotals.sv },
                {
                  label: 'SV%',
                  value:
                    player.goalieTotals.svPct !== null
                      ? player.goalieTotals.svPct.toFixed(3)
                      : '—',
                  emerald: true,
                },
                {
                  label: 'GAA',
                  value:
                    player.goalieTotals.gaa !== null
                      ? player.goalieTotals.gaa.toFixed(2)
                      : '—',
                  sky: true,
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-center"
                >
                  <div className="text-xs uppercase text-slate-400">
                    {stat.label}
                  </div>
                  <div
                    className={`mt-1 text-xl font-bold ${
                      stat.emerald
                        ? 'text-emerald-400'
                        : stat.sky
                        ? 'text-sky-400'
                        : 'text-white'
                    }`}
                  >
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Team</th>
                      <th className="px-4 py-3">Opponent</th>
                      <th className="px-3 py-3 text-right">DEC</th>
                      <th className="px-3 py-3 text-right">SA</th>
                      <th className="px-3 py-3 text-right">SV</th>
                      <th className="px-3 py-3 text-right">GA</th>
                      <th className="px-3 py-3 text-right">SV%</th>
                      <th className="px-4 py-3 text-right">Game</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {player.goalieGameLog.map((g) => (
                      <tr key={g.gameId} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 text-slate-300 whitespace-nowrap">
                          {formatDate(g.scheduledAt)}
                        </td>
                        <td className="px-4 py-2.5">
                          <Link
                            href={`/teams/${g.teamId}`}
                            className="text-slate-300 hover:text-white"
                          >
                            {g.teamName}
                          </Link>
                          {g.isSub && (
                            <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                              Sub
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          {g.opponentId ? (
                            <Link
                              href={`/teams/${g.opponentId}`}
                              className="text-white hover:text-sky-400"
                            >
                              {g.opponentName}
                            </Link>
                          ) : (
                            g.opponentName
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {g.decision ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {g.shotsAgainst ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {g.saves ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {g.goalsAgainst}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-emerald-400">
                          {g.svPct !== null ? g.svPct.toFixed(3) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <Link
                            href={`/games/${g.gameId}`}
                            className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                          >
                            Box →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}