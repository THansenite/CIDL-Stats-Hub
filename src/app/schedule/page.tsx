// src/app/schedule/page.tsx
import { Suspense } from 'react';
import { connection } from 'next/server';
import { getScheduleData } from '@/lib/games';
import ScheduleView from '@/components/ScheduleView';

export default function SchedulePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-950 text-slate-400 px-4 py-8 sm:px-8">
          <div className="mx-auto max-w-6xl">Loading CIDL schedule...</div>
        </main>
      }
    >
      <ScheduleContent />
    </Suspense>
  );
}

async function ScheduleContent() {
  await connection();
  const data = await getScheduleData();
  return <ScheduleView {...data} />;
}