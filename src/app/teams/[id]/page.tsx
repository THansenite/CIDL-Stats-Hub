// src/app/teams/[id]/page.tsx
import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getTeamProfile } from '@/lib/profiles';

export default function TeamProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading team profile...</div>
        </main>
      }
    >
      <TeamProfileContent params={params} />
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

async function TeamProfileContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const teamId = Number.parseInt(id, 10);
  if (Number.isNaN(teamId)) notFound();

  const team = await getTeamProfile(teamId);
  if (!team) notFound();

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Header & Team Summary */}
        <header className="space-y-4 border-b border-slate-800 pb-6">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-widest">
            <Link href="/" className="text-sky-400 hover:text-sky-300">
              ← Back to Standings
            </Link>
            <span className="text-slate-400">
              {team.seasonName} • {team.divisionName}
            </span>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <h1 className="text-3xl font-bold tracking-tight text-white">
              {team.name}
            </h1>

            <div className="flex flex-wrap gap-3 text-center">
              <div className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-2">
                <div className="text-xs uppercase text-slate-400">Record</div>
                <div className="text-lg font-bold text-white">
                  {team.record.w}-{team.record.l}-{team.record.t}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-2">
                <div className="text-xs uppercase text-slate-400">PTS</div>
                <div className="text-lg font-bold text-sky-400">
                  {team.record.pts}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-2">
                <div className="text-xs uppercase text-slate-400">GF / GA</div>
                <div className="text-lg font-bold text-white">
                  {team.record.gf} / {team.record.ga}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900 px-4 py-2">
                <div className="text-xs uppercase text-slate-400">DIFF</div>
                <div
                  className={`text-lg font-bold ${
                    team.record.diff > 0
                      ? 'text-emerald-400'
                      : team.record.diff < 0
                      ? 'text-rose-400'
                      : 'text-slate-400'
                  }`}
                >
                  {team.record.diff > 0 ? `+${team.record.diff}` : team.record.diff}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* Skater Roster */}
        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-white">Skater Roster</h2>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Player</th>
                    <th className="px-3 py-3 text-right">GP</th>
                    <th className="px-3 py-3 text-right">G</th>
                    <th className="px-3 py-3 text-right">A</th>
                    <th className="px-3 py-3 text-right font-bold text-white">PTS</th>
                    <th className="px-4 py-3 text-right">PIM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {team.skaters.map((s) => (
                    <tr key={s.personId} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 text-slate-500">
                        {s.jerseyNumber ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 font-medium">
                        <Link
                          href={`/players/${s.personId}`}
                          className="text-white hover:text-sky-400 transition-colors"
                        >
                          {s.name}
                        </Link>
                        {s.role === 'CAPTAIN' && (
                          <span className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                            C
                          </span>
                        )}
                        {s.role === 'ALTERNATE_CAPTAIN' && (
                          <span className="ml-2 rounded bg-slate-700 px-1.5 py-0.5 text-[10px] font-bold text-slate-200">
                            A
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{s.gp}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{s.g}</td>
                      <td className="px-3 py-2.5 text-right text-slate-300">{s.a}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-sky-400">
                        {s.pts}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-300">{s.pim}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Goalies */}
        {team.goalies.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xl font-semibold text-white">Goalies</h2>
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Goalie</th>
                      <th className="px-3 py-3 text-right">GP</th>
                      <th className="px-3 py-3 text-right">W-L-T</th>
                      <th className="px-3 py-3 text-right">SA</th>
                      <th className="px-3 py-3 text-right">SV</th>
                      <th className="px-3 py-3 text-right">GA</th>
                      <th className="px-3 py-3 text-right">SV%</th>
                      <th className="px-4 py-3 text-right">GAA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {team.goalies.map((g) => (
                      <tr key={g.personId} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-medium">
                          <Link
                            href={`/players/${g.personId}`}
                            className="text-white hover:text-sky-400 transition-colors"
                          >
                            {g.name}
                          </Link>
                          {g.isSub && (
                            <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                              Sub
                            </span>
                          )}
                        </td>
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
        )}

        {/* Team Schedule & Game Log */}
        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-white">Schedule &amp; Results</h2>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Opponent</th>
                    <th className="px-3 py-3 text-center">Result</th>
                    <th className="px-4 py-3 text-right">Box Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {team.games.map((g) => (
                    <tr key={g.gameId} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 text-slate-300 whitespace-nowrap">
                        {formatDate(g.scheduledAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="mr-1.5 text-xs text-slate-500">
                          {g.isHome ? 'vs' : '@'}
                        </span>
                        {g.opponentId ? (
                          <Link
                            href={`/teams/${g.opponentId}`}
                            className="font-medium text-white hover:text-sky-400 transition-colors"
                          >
                            {g.opponentName}
                          </Link>
                        ) : (
                          <span className="text-slate-400">{g.opponentName}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {g.status === 'FINAL' ? (
                          <span className="inline-flex items-center gap-2">
                            <span
                              className={`text-xs font-bold ${
                                g.result === 'W'
                                  ? 'text-emerald-400'
                                  : g.result === 'L'
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                              }`}
                            >
                              {g.result}
                            </span>
                            <span className="font-mono text-white">
                              {g.teamScore} - {g.opponentScore}
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs uppercase text-slate-500">
                            {g.status}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {g.status === 'FINAL' ? (
                          <Link
                            href={`/games/${g.gameId}`}
                            className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                          >
                            Box Score →
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-600">—</span>
                        )}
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