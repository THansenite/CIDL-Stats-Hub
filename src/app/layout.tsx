import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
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
  title: 'CIDL Hockey Stats Hub',
  description: 'Standings, schedule, box scores, and player leaderboards for the CIDL draft league.',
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
        <TopNav />
        {children}
      </body>
    </html>
  );
}