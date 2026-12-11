import { Suspense } from 'react';
import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { Analytics } from '@vercel/analytics/next';
import TopNav from '@/components/TopNav';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'Des Moines Adult Hockey Stats Hub',
  description: 'Standings, schedule, box scores, and player leaderboards for the CIDL league.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-screen bg-slate-950 text-slate-100 antialiased`}
      >
        <Suspense
          fallback={
            <nav className="sticky top-0 z-40 h-14 border-b border-slate-800 bg-slate-950/90 backdrop-blur" />
          }
        >
          <TopNav />
        </Suspense>
        {children}
        <Analytics />
      </body>
    </html>
  );
}