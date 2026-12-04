// src/app/page.tsx
import { Suspense } from 'react';
import { connection } from 'next/server';
import { getLeagueDashboardData } from '@/lib/stats';
import LeagueDashboard from '@/components/LeagueDashboard';

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">
            Loading CIDL standings and leaderboards...
          </div>
        </main>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  await connection();
  const data = await getLeagueDashboardData();
  return <LeagueDashboard {...data} />;
}