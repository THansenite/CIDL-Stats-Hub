// src/app/historic/page.tsx
import { Suspense } from 'react';
import { connection } from 'next/server';
import { getAllTimeStandings } from '@/lib/historic';
import HistoricStandingsTable from '@/components/HistoricStandingsTable';
import HistoricSeasonStandingsTable from '@/components/HistoricSeasonStandingsTable';

export default function HistoricPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading historic standings...</div>
        </main>
      }
    >
      <HistoricContent />
    </Suspense>
  );
}

async function HistoricContent() {
  await connection();
  const { totalSeasons, totalGames, standings, seasonStandings } =
    await getAllTimeStandings();

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-12">
        <header className="border-b border-slate-800 pb-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
            CIDL Hockey Stats Hub
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
            Historic League Data
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            All-time and single-season team records across {totalSeasons} seasons
            and {totalGames} completed games (including the current season).
          </p>
        </header>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">
            All-Time Standings
          </h2>
          <HistoricStandingsTable standings={standings} />
        </section>

        <section className="space-y-4">
          <h2 className="text-xl font-semibold text-white">
            Single-Season Team Records
          </h2>
          <HistoricSeasonStandingsTable seasonStandings={seasonStandings} />
        </section>
      </div>
    </main>
  );
}