'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type {
  AllTimeTeamStanding,
  SingleSeasonTeamStanding,
} from '@/lib/historic';
import HistoricStandingsTable from '@/components/HistoricStandingsTable';
import HistoricSeasonStandingsTable from '@/components/HistoricSeasonStandingsTable';

type HistoricTab = 'all-time' | 'single-season';

interface HistoricTabsProps {
  standings: AllTimeTeamStanding[];
  seasonStandings: SingleSeasonTeamStanding[];
}

export default function HistoricTabs({
  standings,
  seasonStandings,
}: HistoricTabsProps) {
  const searchParams = useSearchParams();
  const initialTab: HistoricTab =
    searchParams.get('tab') === 'single-season' ? 'single-season' : 'all-time';

  const [activeTab, setActiveTab] = useState<HistoricTab>(initialTab);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-4">
        <button
          type="button"
          onClick={() => setActiveTab('all-time')}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'all-time'
              ? 'bg-sky-500 text-slate-950'
              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
          }`}
        >
          All-Time Standings
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('single-season')}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            activeTab === 'single-season'
              ? 'bg-sky-500 text-slate-950'
              : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
          }`}
        >
          Single-Season Records
        </button>
      </div>

      {activeTab === 'all-time' ? (
        <div className="space-y-4">
          <h2 className="text-xl font-semibold text-white">
            All-Time Standings
          </h2>
          <HistoricStandingsTable standings={standings} />
        </div>
      ) : (
        <div className="space-y-4">
          <h2 className="text-xl font-semibold text-white">
            Single-Season Team Records
          </h2>
          <HistoricSeasonStandingsTable seasonStandings={seasonStandings} />
        </div>
      )}
    </section>
  );
}