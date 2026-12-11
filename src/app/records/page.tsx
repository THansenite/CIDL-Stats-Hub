// src/app/records/page.tsx
import { Suspense } from 'react';
import { getRecordsData } from '@/lib/records';
import RecordsView from '@/components/RecordsView';

async function RecordsContent({
  searchParams,
}: {
  searchParams: Promise<{ division?: string }>;
}) {
  const { division } = await searchParams;
  const data = await getRecordsData(division);
  return <RecordsView data={data} />;
}

export default function RecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ division?: string }>;
}) {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <Suspense
          fallback={
            <p className="text-sm text-slate-400">Loading league records...</p>
          }
        >
          <RecordsContent searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}