import { Suspense } from 'react';
import { connection } from 'next/server';
import { getHistoricGoalieLeaders } from '@/lib/historic-leaders';
import { HistoricSubNav } from '@/components/HistoricSubNav';
import { HistoricGoalieLeadersTabs } from '@/components/HistoricGoalieLeadersTabs';

async function GoalieLeadersContent() {
  await connection();
  const { allTimeRows, singleSeasonRows, seasonOptions } = await getHistoricGoalieLeaders();

  return (
    <HistoricGoalieLeadersTabs
      allTimeRows={allTimeRows}
      singleSeasonRows={singleSeasonRows}
      seasonOptions={seasonOptions}
    />
  );
}

export default function HistoricGoaliesPage() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <h1 className="mb-4 text-2xl font-bold text-white">Historic Goalie Leaders</h1>
        <HistoricSubNav />
        <Suspense fallback={<p className="text-sm text-slate-400">Loading goalie leaders...</p>}>
          <GoalieLeadersContent />
        </Suspense>
      </div>
    </main>
  );
}