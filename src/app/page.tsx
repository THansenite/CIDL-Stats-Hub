// src/app/page.tsx
import { Suspense } from 'react';
import { connection } from 'next/server';
import { getLeagueDashboardData } from '@/lib/stats';
import LeagueDashboard from '@/components/LeagueDashboard';

export default function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ season?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading CIDL stats...</div>
        </main>
      }
    >
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}

async function DashboardContent({
  searchParams,
}: {
  searchParams: Promise<{ season?: string }>;
}) {
  await connection();
  const { season } = await searchParams;
  const parsedSeasonId = season ? Number.parseInt(season, 10) : undefined;
  const seasonId =
    parsedSeasonId && !Number.isNaN(parsedSeasonId) ? parsedSeasonId : undefined;

  const data = await getLeagueDashboardData(seasonId);
  return <LeagueDashboard {...data} />;
}