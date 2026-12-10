// src/app/players/[id]/page.tsx
import { Suspense } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getPlayerProfile, type TeamGameSummary } from '@/lib/profiles';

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

function formatDateTime(iso: string | null): string {
  if (!iso) return 'TBD';
  return new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDate(iso: string | null): string {
  if (!iso) return 'TBD';
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone: 'America/Chicago',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function GameCard({
  label,
  game,
  isPrevious,
}: {
  label: string;
  game: TeamGameSummary | null;
  isPrevious: boolean;
}) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        {label}
      </div>
      {!game ? (
        <p className="mt-2 text-sm text-slate-500">
          {isPrevious ? 'No completed games yet.' : 'No upcoming games scheduled.'}
        </p>
      ) : (
        <div className="mt-2 flex items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-sm font-medium text-white">
              <span className="mr-1.5 text-xs text-slate-400">
                {game.isHome ? 'vs' : '@'}
              </span>
              {game.opponentId ? (
                <Link
                  href={`/teams/${game.opponentId}`}
                  className="hover:text-sky-400 transition-colors"
                >
                  {game.opponentName}
                </Link>
              ) : (
                game.opponentName
              )}
            </div>
            <div className="text-xs text-slate-400">
              {isPrevious ? formatDate(game.scheduledAt) : formatDateTime(game.scheduledAt)}
              {!isPrevious && game.location ? ` • ${game.location}` : ''}
            </div>
          </div>

          {isPrevious && (
            <div className="text-right">
              <div className="inline-flex items-center gap-2">
                <span
                  className={`text-xs font-bold ${
                    game.result === 'W'
                      ? 'text-emerald-400'
                      : game.result === 'L'
                      ? 'text-rose-400'
                      : 'text-slate-400'
                  }`}
                >
                  {game.result}
                </span>
                <span className="font-mono text-sm font-bold text-white">
                  {game.teamScore} - {game.opponentScore}
                </span>
              </div>
              <div>
                <Link
                  href={`/games/${game.gameId}`}
                  className="text-xs font-semibold text-sky-400 hover:text-sky-300"
                >
                  Box Score →
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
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

  const hasCurrentSeasonStats =
    Boolean(player.currentSeasonSkater) || Boolean(player.currentSeasonGoalie);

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
                {player.activeTeams.map((t) => (
                  <Link
                    key={t.teamId}
                    href={`/teams/${t.teamId}`}
                    className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-slate-300 hover:border-sky-500/50 hover:text-white transition-colors"
                  >
                    {t.jerseyNumber ? `#${t.jerseyNumber} ` : ''}
                    {t.teamName} ({t.divisionName} • {t.role === 'GOALIE' ? 'Goalie' : 'Skater'})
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

        {/* Previous & Next Game (Active Players Only, per Active Team) */}
        {player.activeTeams.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xl font-semibold text-white">
              Previous &amp; Next Game
            </h2>
            <div className="space-y-4">
              {player.activeTeams.map((team) => (
                <div
                  key={team.teamId}
                  className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <Link
                      href={`/teams/${team.teamId}`}
                      className="text-sm font-semibold text-sky-300 hover:text-sky-200"
                    >
                      {team.teamName} ({team.divisionName})
                    </Link>
                    <span className="text-xs uppercase tracking-wider text-slate-400">
                      {team.role === 'GOALIE' ? 'Goalie' : 'Skater'}
                    </span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <GameCard label="Previous Game" game={team.previousGame} isPrevious />
                    <GameCard label="Next Game" game={team.nextGame} isPrevious={false} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Current Season Stats (Omitted if Not Playing This Season) */}
        {hasCurrentSeasonStats && (
          <section className="space-y-6">
            <h2 className="text-xl font-semibold text-white">
              Current Season Stats{' '}
              {player.activeSeasonName && (
                <span className="text-sm font-normal text-slate-400">
                  ({player.activeSeasonName})
                </span>
              )}
            </h2>

            {player.currentSeasonSkater && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-300">
                  Skater — {player.currentSeasonSkater.teamNames}
                </h3>
                <div className="grid grid-cols-4 gap-3 sm:grid-cols-8">
                  {[
                    { label: 'GP', value: player.currentSeasonSkater.gp },
                    { label: 'G', value: player.currentSeasonSkater.goals },
                    { label: 'A', value: player.currentSeasonSkater.assists },
                    { label: 'PTS', value: player.currentSeasonSkater.points, accent: true },
                    { label: 'P/G', value: player.currentSeasonSkater.ptsPerGame.toFixed(2) },
                    { label: 'PPG', value: player.currentSeasonSkater.ppGoals },
                    { label: 'GWG', value: player.currentSeasonSkater.gwg },
                    { label: 'PIM', value: player.currentSeasonSkater.pim },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-center"
                    >
                      <div className="text-xs uppercase text-slate-400">{stat.label}</div>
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
              </div>
            )}

            {player.currentSeasonGoalie && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-emerald-300">
                  Goalie — {player.currentSeasonGoalie.teamNames}
                </h3>
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-7">
                  {[
                    { label: 'GP', value: player.currentSeasonGoalie.gp },
                    {
                      label: 'W-L-T',
                      value: `${player.currentSeasonGoalie.wins}-${player.currentSeasonGoalie.losses}-${player.currentSeasonGoalie.ties}`,
                    },
                    { label: 'SA', value: player.currentSeasonGoalie.shotsAgainst },
                    { label: 'SV', value: player.currentSeasonGoalie.saves },
                    { label: 'GA', value: player.currentSeasonGoalie.goalsAgainst },
                    {
                      label: 'SV%',
                      value:
                        player.currentSeasonGoalie.svPct !== null
                          ? player.currentSeasonGoalie.svPct.toFixed(3)
                          : '—',
                      emerald: true,
                    },
                    {
                      label: 'GAA',
                      value: player.currentSeasonGoalie.gaa.toFixed(2),
                      sky: true,
                    },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-center"
                    >
                      <div className="text-xs uppercase text-slate-400">{stat.label}</div>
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
              </div>
            )}
          </section>
        )}

        {/* Career Skater Stats by Season (Oldest -> Newest + Career Totals) */}
        {player.skaterSeasons.length > 0 && player.skaterCareerTotals && (
          <section className="space-y-3">
            <h2 className="text-xl font-semibold text-white">
              Skater Career Stats by Season
            </h2>
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Season</th>
                      <th className="px-4 py-3">Team</th>
                      <th className="px-3 py-3 text-right">GP</th>
                      <th className="px-3 py-3 text-right">G</th>
                      <th className="px-3 py-3 text-right">A</th>
                      <th className="px-3 py-3 text-right font-bold text-white">PTS</th>
                      <th className="px-3 py-3 text-right">P/G</th>
                      <th className="px-3 py-3 text-right">PPG</th>
                      <th className="px-3 py-3 text-right">SHG</th>
                      <th className="px-3 py-3 text-right">GWG</th>
                      <th className="px-4 py-3 text-right">PIM</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {player.skaterSeasons.map((s) => (
                      <tr
                        key={s.seasonId}
                        className={
                          s.isCurrentSeason
                            ? 'bg-sky-500/10 hover:bg-sky-500/15'
                            : 'hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-200">
                            {s.seasonLabel}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-200">{s.teamNames}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{s.gp}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{s.goals}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{s.assists}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-sky-400">{s.points}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {s.ptsPerGame.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-400">{s.ppGoals}</td>
                        <td className="px-3 py-2.5 text-right text-slate-400">{s.shGoals}</td>
                        <td className="px-3 py-2.5 text-right text-slate-400">{s.gwg}</td>
                        <td className="px-4 py-2.5 text-right text-slate-300">{s.pim}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-700 bg-slate-900 font-semibold text-white">
                    <tr>
                      <td className="px-4 py-3" colSpan={2}>
                        Career Totals ({player.skaterSeasons.length}{' '}
                        {player.skaterSeasons.length === 1 ? 'Season' : 'Seasons'})
                      </td>
                      <td className="px-3 py-3 text-right">{player.skaterCareerTotals.gp}</td>
                      <td className="px-3 py-3 text-right">{player.skaterCareerTotals.goals}</td>
                      <td className="px-3 py-3 text-right">{player.skaterCareerTotals.assists}</td>
                      <td className="px-3 py-3 text-right font-bold text-sky-400">
                        {player.skaterCareerTotals.points}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {player.skaterCareerTotals.ptsPerGame.toFixed(2)}
                      </td>
                      <td className="px-3 py-3 text-right">{player.skaterCareerTotals.ppGoals}</td>
                      <td className="px-3 py-3 text-right">{player.skaterCareerTotals.shGoals}</td>
                      <td className="px-3 py-3 text-right">{player.skaterCareerTotals.gwg}</td>
                      <td className="px-4 py-3 text-right">{player.skaterCareerTotals.pim}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* Career Goalie Stats by Season (Oldest -> Newest + Career Totals) */}
        {player.goalieSeasons.length > 0 && player.goalieCareerTotals && (
          <section className="space-y-3">
            <h2 className="text-xl font-semibold text-white">
              Goalie Career Stats by Season
            </h2>
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-900 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Season</th>
                      <th className="px-4 py-3">Team</th>
                      <th className="px-3 py-3 text-right">GP</th>
                      <th className="px-3 py-3 text-right">W</th>
                      <th className="px-3 py-3 text-right">L</th>
                      <th className="px-3 py-3 text-right">T</th>
                      <th className="px-3 py-3 text-right">WIN%</th>
                      <th className="px-3 py-3 text-right">SA</th>
                      <th className="px-3 py-3 text-right">SV</th>
                      <th className="px-3 py-3 text-right">GA</th>
                      <th className="px-3 py-3 text-right">GAA</th>
                      <th className="px-3 py-3 text-right">SV%</th>
                      <th className="px-4 py-3 text-right">SO</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {player.goalieSeasons.map((g) => (
                      <tr
                        key={g.seasonId}
                        className={
                          g.isCurrentSeason
                            ? 'bg-sky-500/10 hover:bg-sky-500/15'
                            : 'hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-200">
                            {g.seasonLabel}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-200">{g.teamNames}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.gp}</td>
                        <td className="px-3 py-2.5 text-right font-semibold text-white">{g.wins}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.losses}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.ties}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">
                          {(g.winPct * 100).toFixed(1)}%
                        </td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.shotsAgainst}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.saves}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300">{g.goalsAgainst}</td>
                        <td className="px-3 py-2.5 text-right text-sky-400 font-medium">
                          {g.gaa.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-emerald-400 font-medium">
                          {g.svPct !== null ? g.svPct.toFixed(3) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-300">{g.shutouts}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 border-slate-700 bg-slate-900 font-semibold text-white">
                    <tr>
                      <td className="px-4 py-3" colSpan={2}>
                        Career Totals ({player.goalieSeasons.length}{' '}
                        {player.goalieSeasons.length === 1 ? 'Season' : 'Seasons'})
                      </td>
                      <td className="px-3 py-3 text-right">{player.goalieCareerTotals.gp}</td>
                      <td className="px-3 py-3 text-right">{player.goalieCareerTotals.wins}</td>
                      <td className="px-3 py-3 text-right">{player.goalieCareerTotals.losses}</td>
                      <td className="px-3 py-3 text-right">{player.goalieCareerTotals.ties}</td>
                      <td className="px-3 py-3 text-right">
                        {(player.goalieCareerTotals.winPct * 100).toFixed(1)}%
                      </td>
                      <td className="px-3 py-3 text-right">
                        {player.goalieCareerTotals.shotsAgainst}
                      </td>
                      <td className="px-3 py-3 text-right">{player.goalieCareerTotals.saves}</td>
                      <td className="px-3 py-3 text-right">
                        {player.goalieCareerTotals.goalsAgainst}
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-sky-400">
                        {player.goalieCareerTotals.gaa.toFixed(2)}
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-emerald-400">
                        {player.goalieCareerTotals.svPct !== null
                          ? player.goalieCareerTotals.svPct.toFixed(3)
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {player.goalieCareerTotals.shutouts}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}