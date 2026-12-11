'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const NAV_ITEMS = [
  { href: '/', label: 'Standings & Leaders', match: (p: string) => p === '/' },
  {
    href: '/schedule',
    label: 'Schedule',
    match: (p: string) => p.startsWith('/schedule') || p.startsWith('/games'),
  },
  {
    href: '/records',
    label: 'Records',
    match: (p: string) => p.startsWith('/records'),
  },
  {
    href: '/historic',
    label: 'Historic',
    match: (p: string) => p.startsWith('/historic'),
  },
];

export default function TopNav() {
  const pathname = usePathname();

  return (
    <nav className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-8">
        <Link
          href="/"
          className="flex items-center gap-2 text-sm font-bold tracking-tight text-white hover:text-sky-400 transition-colors"
        >
          <span className="inline-block h-2 w-2 rounded-full bg-sky-400" />
          DMAHockey Stats Hub
        </Link>

        <div className="flex items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const isActive = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-slate-800 text-sky-400'
                    : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}