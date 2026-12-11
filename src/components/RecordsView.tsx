'use client';

import { useState } from 'react';
import Link from 'next/link';
import type {
  MilestoneGroup,
  MilestoneTier,
  RecordCardData,
  RecordsPageData,
} from '@/lib/records';

const DIVISION_FILTERS = ['ALL', 'D1', 'D2', 'D3', 'Int', 'Nov'] as const;

function RecordCard({ card }: { card: RecordCardData }) {
  return (
    <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <div>
        <div className="mb-3 flex items-baseline justify-between gap-2 border-b border-slate-800 pb-2">
          <h4 className="text-sm font-semibold text-white">{card.title}</h4>
          {card.note && (
            <span className="text-[11px] text-slate-400">{card.note}</span>
          )}
        </div>

        {card.entries.length === 0 ? (
          <p className="py-3 text-xs text-slate-500">No qualifying records yet.</p>
        ) : (
          <ul className="space-y-1.5">
            {card.entries.map((entry, idx) => (
              <li
                key={`${entry.id}-${idx}`}
                className={`flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm ${
                  entry.isActive
                    ? 'border-l-2 border-sky-400 bg-sky-500/10'
                    : 'bg-slate-950/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-100">
                    {entry.href ? (
                      <Link
                        href={entry.href}
                        className="hover:text-sky-300 hover:underline"
                      >
                        {entry.name}
                      </Link>
                    ) : (
                      entry.name
                    )}
                  </div>
                  {entry.subtitle && (
                    <div className="truncate text-[11px] text-slate-400">
                      {entry.subtitle}
                    </div>
                  )}
                </div>
                <span className="shrink-0 font-mono font-bold text-sky-400">
                  {entry.displayValue}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-3 border-t border-slate-800/80 pt-2.5 text-right">
        <Link
          href={card.fullListHref}
          className="text-xs font-semibold text-sky-400 hover:text-sky-300"
        >
          Full List →
        </Link>
      </div>
    </div>
  );
}

function MilestoneTierBlock({ tier }: { tier: MilestoneTier }) {
  const [expanded, setExpanded] = useState(false);
  const needsCollapse = tier.entries.length > 7;
  const visible =
    needsCollapse && !expanded ? tier.entries.slice(0, 7) : tier.entries;

  return (
    <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-sky-300">
          {tier.label}
        </span>
        <span className="text-xs text-slate-500">{tier.entries.length}</span>
      </div>

      {tier.entries.length === 0 ? (
        <p className="text-xs text-slate-500">None yet</p>
      ) : (
        <>
          <ul className="space-y-1">
            {visible.map((e, idx) => (
              <li
                key={`${e.id}-${idx}`}
                className={`flex items-center justify-between gap-2 rounded px-2 py-1 text-xs ${
                  e.isActive
                    ? 'border-l-2 border-sky-400 bg-sky-500/10 text-slate-100'
                    : 'text-slate-200'
                }`}
              >
                <div className="min-w-0 truncate">
                  {e.href ? (
                    <Link href={e.href} className="hover:text-sky-300 hover:underline">
                      {e.name}
                    </Link>
                  ) : (
                    e.name
                  )}
                  {e.subtitle && (
                    <span className="ml-1.5 text-[11px] text-slate-400">
                      ({e.subtitle})
                    </span>
                  )}
                </div>
                <span className="shrink-0 font-mono font-semibold text-sky-400">
                  {e.displayValue}
                </span>
              </li>
            ))}
          </ul>

          {needsCollapse && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="mt-2 w-full rounded bg-slate-800/80 px-2 py-1 text-center text-xs font-medium text-sky-300 hover:bg-slate-800"
            >
              {expanded
                ? 'Show fewer'
                : `Click to see all ${tier.entries.length} at this level`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function MilestoneGroupCard({ group }: { group: MilestoneGroup }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
      <h4 className="border-b border-slate-800 pb-2 text-sm font-semibold text-white">
        {group.title}
      </h4>
      <div className="space-y-2.5">
        {group.tiers.map((tier) => (
          <MilestoneTierBlock key={tier.label} tier={tier} />
        ))}
      </div>
    </div>
  );
}

export default function RecordsView({ data }: { data: RecordsPageData }) {
  return (
    <div className="space-y-12">
      {/* Header + Division Filter */}
      <header className="space-y-4 border-b border-slate-800 pb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-sky-400">
              CIDL Hockey Stats Hub
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">
              League Records &amp; Milestones
            </h1>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DIVISION_FILTERS.map((div) => {
              const active = data.division === div;
              const label = div === 'ALL' ? 'All' : div;
              return (
                <Link
                  key={div}
                  href={div === 'ALL' ? '/records' : `/records?division=${div}`}
                  className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-sky-500 text-slate-950'
                      : 'border border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </div>
        </div>

        <p className="rounded-lg border border-slate-800 bg-slate-900/70 px-4 py-3 text-xs text-slate-300">
          Note: These records are based on the stats that have been received so far. We
          will continue to improve their accuracy as additional information about past
          seasons is found. Highlighted rows indicate active players, goalies, or teams
          (2026-27 season).
        </p>
      </header>

      {/* 1. PLAYER RECORDS */}
      <section id="player-records" className="space-y-6">
        <h2 className="text-2xl font-bold text-white">Player Records</h2>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-400">
            All-Time Records
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.playerAllTime.map((c) => (
              <RecordCard key={c.id} card={c} />
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-400">
            Single-Season Records
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.playerSingleSeason.map((c) => (
              <RecordCard key={c.id} card={c} />
            ))}
          </div>
        </div>
      </section>

      {/* 2. GOALIE RECORDS */}
      <section id="goalie-records" className="space-y-6 border-t border-slate-800 pt-10">
        <h2 className="text-2xl font-bold text-white">Goalie Records</h2>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-emerald-400">
            All-Time Records
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.goalieAllTime.map((c) => (
              <RecordCard key={c.id} card={c} />
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-emerald-400">
            Single-Season Records
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.goalieSingleSeason.map((c) => (
              <RecordCard key={c.id} card={c} />
            ))}
          </div>
        </div>
      </section>

      {/* 3. TEAM RECORDS */}
      <section id="team-records" className="space-y-6 border-t border-slate-800 pt-10">
        <h2 className="text-2xl font-bold text-white">Team Records</h2>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-amber-400">
            All-Time Records
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.teamAllTime.map((c) => (
              <RecordCard key={c.id} card={c} />
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-amber-400">
            Single-Season Records
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.teamSingleSeason.map((c) => (
              <RecordCard key={c.id} card={c} />
            ))}
          </div>
        </div>
      </section>

      {/* 4. MILESTONES */}
      <section id="milestones" className="space-y-8 border-t border-slate-800 pt-10">
        <h2 className="text-2xl font-bold text-white">Milestones</h2>

        <div className="space-y-6">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-400">
            All-Time Milestones
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ...data.milestonesAllTime.players,
              ...data.milestonesAllTime.goalies,
              ...data.milestonesAllTime.teams,
            ].map((g) => (
              <MilestoneGroupCard key={g.id} group={g} />
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-sky-400">
            Single-Season Milestones
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ...data.milestonesSingleSeason.players,
              ...data.milestonesSingleSeason.goalies,
              ...data.milestonesSingleSeason.teams,
            ].map((g) => (
              <MilestoneGroupCard key={g.id} group={g} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}