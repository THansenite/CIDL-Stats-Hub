// src/app/games/[id]/page.tsx
import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import {
  getGameBoxScore,
  type BoxScoreGoalie,
  type BoxScoreSkater,
} from '@/lib/games';

export default function GameBoxScorePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading box score...</div>
        </main>
      }
    >
      <BoxScoreContent params={params} />
    </Suspense>
  );
}

function formatPeriod(p: number): string {
  if (p === 1) return '1st';
  if (p === 2) return '2nd';
  if (p === 3) return '3rd';
  if (p === 4) return 'OT';
  if (p === 5) return 'SO';
  return `P${p}`;
}

function SkaterTable({
  teamName,
  skaters,
}: {
  teamName: string;
  skaters: BoxScoreSkater[];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
      <div className="border-b border-slate-800 bg-slate-900 px-4 py-3">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
          {teamName} — Skaters
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2.5">#</th>
              <th className="px-3 py-2.5">Player</th>
              <th className="px-2.5 py-2.5 text-right">G</th>
              <th className="px-2.5 py-2.5 text-right">A</th>
              <th className="px-2.5 py-2.5 text-right font-bold text-white">PTS</th>
              <th className="px-3 py-2.5 text-right">PIM</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {skaters.map((s) => (
              <tr key={s.id} className="hover:bg-slate-800/40">
                <td className="px-3 py-2 text-slate-500">{s.jerseyNumber ?? '—'}</td>
                <td className="px-3 py-2 font-medium text-white">
                  <Link
                    className="hover:text-sky-400 transition-colors"
                    href={`/players/${s.personId}`}
                  >
                    {s.name}
                  </Link>
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">{s.goals}</td>
                <td className="px-2.5 py-2 text-right text-slate-300">{s.assists}</td>
                <td className="px-2.5 py-2 text-right font-bold text-sky-400">
                  {s.points}
                </td>
                <td className="px-3 py-2 text-right text-slate-300">{s.pim}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function GoalieTable({
  teamName,
  goalies,
}: {
  teamName: string;
  goalies: BoxScoreGoalie[];
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
      <div className="border-b border-slate-800 bg-slate-900 px-4 py-3">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-emerald-300">
          {teamName} — Goalies
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2.5">Goalie</th>
              <th className="px-2.5 py-2.5 text-right">DEC</th>
              <th className="px-2.5 py-2.5 text-right">MIN</th>
              <th className="px-2.5 py-2.5 text-right">SA</th>
              <th className="px-2.5 py-2.5 text-right">SV</th>
              <th className="px-2.5 py-2.5 text-right">GA</th>
              <th className="px-3 py-2.5 text-right">SV%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {goalies.map((g) => (
              <tr key={g.id} className="hover:bg-slate-800/40">
                <td className="px-3 py-2 font-medium text-white">
                  <Link
                    className="hover:text-sky-400 transition-colors"
                    href={`/players/${g.personId}`}
                  >
                    {g.name}
                  </Link>
                  {g.isSub && (
                    <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                      Sub
                    </span>
                  )}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.decision ?? '—'}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.minutesPlayed !== null ? g.minutesPlayed.toFixed(0) : '—'}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.shotsAgainst ?? '—'}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.saves ?? '—'}
                </td>
                <td className="px-2.5 py-2 text-right text-slate-300">
                  {g.goalsAgainst}
                </td>
                <td className="px-3 py-2 text-right font-bold text-emerald-400">
                  {g.svPct !== null ? g.svPct.toFixed(3) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function BoxScoreContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const gameId = Number.parseInt(id, 10);
  if (Number.isNaN(gameId)) notFound();

  const game = await getGameBoxScore(gameId);
  if (!game) notFound();

  const formattedDate = game.scheduledAt
    ? new Date(game.scheduledAt).toLocaleString('en-US', {
        timeZone: 'America/Chicago',
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : 'Date TBD';

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-10">
        {/* Top Nav + Scoreboard */}
        <header className="space-y-6">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-widest">
            <Link href="/schedule" className="text-sky-400 hover:text-sky-300">
              ← Back to Schedule
            </Link>
            <span className="text-slate-400">
              {game.seasonName} • {game.divisionName}
            </span>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
            <div className="grid grid-cols-3 items-center gap-4 text-center">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Visitor
                </p>
                <h1 className="mt-1 text-xl font-bold text-white sm:text-2xl">
                  <Link href={`/teams/${game.awayTeam.id}`}>
                    {game.awayTeam.name}
                  </Link>
                </h1>
              </div>

              <div>
                <div className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
                  <span>{game.awayTeam.score ?? 0}</span>
                  <span className="mx-3 text-slate-600">-</span>
                  <span>{game.homeTeam.score ?? 0}</span>
                </div>
                <span className="mt-2 inline-block rounded-full bg-slate-800 px-3 py-0.5 text-xs font-semibold uppercase tracking-wider text-sky-400">
                  {game.status}
                </span>
              </div>

              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Home
                </p>
                <h1 className="mt-1 text-xl font-bold text-white sm:text-2xl">
                  <Link href={`/teams/${game.homeTeam.id}`}>
                    {game.homeTeam.name}
                  </Link>
                </h1>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 border-t border-slate-800 pt-4 text-xs text-slate-400">
              <span>{formattedDate}</span>
              {game.location && <span>{game.location}</span>}
              {game.officials.length > 0 && (
                <span>
                  Officials: {game.officials.map((o) => o.name).join(', ')}
                </span>
              )}
            </div>
          </div>
        </header>

        {/* Scoring Summary */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Scoring Summary</h2>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            {game.goals.length === 0 ? (
              <p className="p-4 text-sm text-slate-400">No goals recorded.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Per</th>
                      <th className="px-3 py-2.5">Time</th>
                      <th className="px-4 py-2.5">Team</th>
                      <th className="px-4 py-2.5">Goal</th>
                      <th className="px-4 py-2.5">Assists</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {game.goals.map((g) => (
                      <tr key={g.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 text-slate-400">
                          {formatPeriod(g.period)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-300">
                          {g.timeInPeriod}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{g.teamName}</td>
                        <td className="px-4 py-2.5 font-medium text-white">
                          {g.scorerName}
                          {g.flags.map((flag) => (
                            <span
                              key={flag}
                              className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300"
                            >
                              {flag}
                            </span>
                          ))}
                        </td>
                        <td className="px-4 py-2.5 text-slate-400">
                          {[g.assist1Name, g.assist2Name]
                            .filter(Boolean)
                            .join(', ') || 'Unassisted'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* Penalty Summary */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Penalty Summary</h2>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            {game.penalties.length === 0 ? (
              <p className="p-4 text-sm text-slate-400">No penalties recorded.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Per</th>
                      <th className="px-3 py-2.5">Time</th>
                      <th className="px-4 py-2.5">Team</th>
                      <th className="px-4 py-2.5">Player</th>
                      <th className="px-4 py-2.5">Infraction</th>
                      <th className="px-4 py-2.5 text-right">Min</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {game.penalties.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 text-slate-400">
                          {formatPeriod(p.period)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-300">
                          {p.timeInPeriod}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{p.teamName}</td>
                        <td className="px-4 py-2.5 font-medium text-white">
                          {p.playerName}
                          {p.servedByName && (
                            <span className="ml-1.5 text-xs text-slate-400">
                              (served by {p.servedByName})
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-slate-300">{p.infraction}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-300">
                          {p.durationMinutes}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* Skater Stats (Side-by-Side on Desktop) */}
        <section className="grid gap-6 lg:grid-cols-2">
          <SkaterTable teamName={game.awayTeam.name} skaters={game.awaySkaters} />
          <SkaterTable teamName={game.homeTeam.name} skaters={game.homeSkaters} />
        </section>

        {/* Goalie Stats (Side-by-Side on Desktop) */}
        <section className="grid gap-6 lg:grid-cols-2">
          <GoalieTable teamName={game.awayTeam.name} goalies={game.awayGoalies} />
          <GoalieTable teamName={game.homeTeam.name} goalies={game.homeGoalies} />
        </section>
      </div>
    </main>
  );
}