// scripts/scraper/scrape-schedule.ts
import { chromium } from 'playwright';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { db } from '../../src/prisma/db';

const SEASON_EXTERNAL_ID = '15916';
const SEASON_NAME = '2026-27 CIDL Winter';
const TARGET_URL =
  'https://gamesheetstats.com/seasons/15916/games?filter[division]=86326,90705,90706';

// Flip to false if the left team column on GameSheet is the Home team
const LEFT_IS_AWAY = true;

// Map the division label shown in the UI to your DB Division name & GameSheet ID
const DIVISION_MAP: Record<string, { name: string; externalGameSheetId: string }> = {
  'CIDL - D1': { name: 'D1', externalGameSheetId: '86326' },
  'CIDL - D2': { name: 'D2', externalGameSheetId: '90705' },
  'CIDL - D3': { name: 'D3', externalGameSheetId: '90706' },
};

type GameTypeEnum = 'PRESEASON' | 'REGULAR_SEASON' | 'PLAYOFFS' | 'PRACTICE';
type GameStatusEnum =
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'FINAL'
  | 'FORFEIT'
  | 'ENDED_EARLY'
  | 'CANCELLED';

interface ScrapedGame {
  externalGameSheetId: string;
  gameNumber: string | null;
  dateText: string;
  centerText: string;
  scheduledAt: string | null; // ISO string
  divisionLabel: string;
  divisionName: string;
  divisionExternalId: string | null;
  homeTeamName: string;
  homeTeamLogoUrl: string | null;
  awayTeamName: string;
  awayTeamLogoUrl: string | null;
  homeScore: number | null;
  awayScore: number | null;
  location: string | null;
  gameType: GameTypeEnum;
  status: GameStatusEnum;
  statusNotes: string | null;
}

function cleanTeamName(raw: string): string {
  return raw.replace(/^the\s+/i, '').trim();
}

function parseGameType(raw: string): GameTypeEnum {
  const normalized = raw.trim().toLowerCase();
  if (normalized.includes('playoff')) return 'PLAYOFFS';
  if (normalized.includes('preseason') || normalized.includes('pre-season')) return 'PRESEASON';
  if (normalized.includes('practice')) return 'PRACTICE';
  return 'REGULAR_SEASON';
}

function parseCenterCell(
  centerText: string,
  dateText: string
): {
  status: GameStatusEnum;
  statusNotes: string | null;
  leftScore: number | null;
  rightScore: number | null;
  scheduledAt: string | null;
} {
  const text = centerText.trim();

  // Case 1: Score format like "4-0", "4 - 3 OT", "2-1 SO"
  const scoreMatch = text.match(/^(\d+)\s*-\s*(\d+)(?:\s+(.*))?$/);
  if (scoreMatch) {
    const leftScore = Number(scoreMatch[1]);
    const rightScore = Number(scoreMatch[2]);
    const extra = scoreMatch[3]?.trim() || null;
    const parsedDate = new Date(`${dateText} 12:00:00 CST`);

    return {
      status: 'FINAL',
      statusNotes: extra,
      leftScore,
      rightScore,
      scheduledAt: Number.isNaN(parsedDate.getTime()) ? null : parsedDate.toISOString(),
    };
  }

  // Case 2: Special statuses
  const lower = text.toLowerCase();
  if (lower.includes('forfeit')) {
    return { status: 'FORFEIT', statusNotes: text, leftScore: null, rightScore: null, scheduledAt: null };
  }
  if (lower.includes('cancel')) {
    return { status: 'CANCELLED', statusNotes: text, leftScore: null, rightScore: null, scheduledAt: null };
  }

  // Case 3: Scheduled time like "6:15 PM"
  // Combine dateText ("Dec 5, 2026") + time ("6:15 PM") in Central Time
  const combined = new Date(`${dateText} ${text} CST`);
  return {
    status: 'SCHEDULED',
    statusNotes: null,
    leftScore: null,
    rightScore: null,
    scheduledAt: Number.isNaN(combined.getTime()) ? null : combined.toISOString(),
  };
}

async function scrapeSchedule(): Promise<ScrapedGame[]> {
  console.log(`Launching Chrome for: ${TARGET_URL}`);

  // Persistent profile + stripped automation flags clears Cloudflare's JS challenge
  const userDataDir = path.join(process.cwd(), '.playwright-profile');
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    channel: 'chrome',
    viewport: { width: 1440, height: 900 },
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--disable-blink-features=AutomationControlled'],
  });

  const page = context.pages()[0] ?? (await context.newPage());
  const gamesMap = new Map<string, ScrapedGame>();

  // Watch the pagination endpoint so we can see 200 vs 403 immediately
  page.on('response', (res) => {
    if (res.url().includes('/api/unified-games/')) {
      console.log(`  [PAGINATION ${res.status()}] ${res.url()}`);
    }
  });

  try {
    await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.locator('[role="row"][data-slot="virtual-table-row"]').first().waitFor({
      timeout: 30_000,
    });

    await page.waitForTimeout(1500);

    // GameSheet auto-scrolls to today's date on load—jump back to the very top first
    await page.evaluate(() => {
      const firstRow = document.querySelector('[role="row"][data-slot="virtual-table-row"]');
      let el: HTMLElement | null = firstRow?.parentElement ?? null;
      while (el && el !== document.body) {
        const style = window.getComputedStyle(el);
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight
        ) {
          el.scrollTop = 0;
          return;
        }
        el = el.parentElement;
      }
      window.scrollTo(0, 0);
    });

    // Give the virtual table a moment to mount the top rows (games 1–10)
    await page.waitForTimeout(800);

    let stagnantPasses = 0;
    const MAX_STAGNANT_PASSES = 10; // Extra buffer while waiting for offset=25/50/etc.

    while (stagnantPasses < MAX_STAGNANT_PASSES) {
      const beforeCount = gamesMap.size;

      const visibleRows = await page.evaluate(() => {
        const rows = Array.from(
          document.querySelectorAll('[role="row"][data-slot="virtual-table-row"]')
        );

        return rows.map((row) => {
          const cells = Array.from(
            row.querySelectorAll('[role="cell"][data-slot="virtual-table-cell"]')
          );

          const link = cells[0]?.querySelector('a');
          const href = link?.getAttribute('href') ?? '';
          const gameIdMatch = href.match(/\/games\/(\d+)/);
          const externalGameSheetId = gameIdMatch?.[1] ?? '';
          const dateText = link?.textContent?.trim() ?? '';

          const leftSpans = cells[1]?.querySelectorAll('span') ?? [];
          const leftTeamName = leftSpans[0]?.textContent?.trim() ?? '';
          const leftDivision = leftSpans[1]?.textContent?.trim() ?? '';
          const leftLogo = cells[1]?.querySelector('img')?.getAttribute('src') ?? null;

          const centerText = cells[2]?.textContent?.trim() ?? '';

          const rightSpans = cells[3]?.querySelectorAll('span') ?? [];
          const rightTeamName = rightSpans[0]?.textContent?.trim() ?? '';
          const rightDivision = rightSpans[1]?.textContent?.trim() ?? '';
          const rightLogo = cells[3]?.querySelector('img')?.getAttribute('src') ?? null;

          const location = cells[4]?.textContent?.trim() || null;
          const gameNumber = cells[5]?.textContent?.trim() || null;
          const gameTypeText = cells[6]?.textContent?.trim() ?? 'Regular Season';

          return {
            externalGameSheetId,
            dateText,
            leftTeamName,
            leftDivision,
            leftLogo,
            centerText,
            rightTeamName,
            rightDivision,
            rightLogo,
            location,
            gameNumber,
            gameTypeText,
          };
        });
      });

      for (const r of visibleRows) {
        if (!r.externalGameSheetId) continue;

        const divisionLabel = r.leftDivision || r.rightDivision;
        const mappedDiv = DIVISION_MAP[divisionLabel];
        const parsedCenter = parseCenterCell(r.centerText, r.dateText);

        const homeTeamName = cleanTeamName(
          LEFT_IS_AWAY ? r.rightTeamName : r.leftTeamName
        );
        const homeTeamLogoUrl = LEFT_IS_AWAY ? r.rightLogo : r.leftLogo;
        const awayTeamName = cleanTeamName(
          LEFT_IS_AWAY ? r.leftTeamName : r.rightTeamName
        );
        const awayTeamLogoUrl = LEFT_IS_AWAY ? r.leftLogo : r.rightLogo;

        const homeScore = LEFT_IS_AWAY ? parsedCenter.rightScore : parsedCenter.leftScore;
        const awayScore = LEFT_IS_AWAY ? parsedCenter.leftScore : parsedCenter.rightScore;

        gamesMap.set(r.externalGameSheetId, {
          externalGameSheetId: r.externalGameSheetId,
          gameNumber: r.gameNumber,
          dateText: r.dateText,
          centerText: r.centerText,
          scheduledAt: parsedCenter.scheduledAt,
          divisionLabel,
          divisionName: mappedDiv?.name ?? divisionLabel,
          divisionExternalId: mappedDiv?.externalGameSheetId ?? null,
          homeTeamName,
          homeTeamLogoUrl,
          awayTeamName,
          awayTeamLogoUrl,
          homeScore,
          awayScore,
          location: r.location,
          gameType: parseGameType(r.gameTypeText),
          status: parsedCenter.status,
          statusNotes: parsedCenter.statusNotes,
        });
      }

      if (gamesMap.size === beforeCount) {
        stagnantPasses++;
      } else {
        stagnantPasses = 0;
        console.log(`Collected ${gamesMap.size} unique games so far...`);
      }

      // Scroll the virtual table container (or window) down
      await page.evaluate(() => {
        const firstRow = document.querySelector('[role="row"][data-slot="virtual-table-row"]');
        let el: HTMLElement | null = firstRow?.parentElement ?? null;
        while (el && el !== document.body) {
          const style = window.getComputedStyle(el);
          if (
            (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
            el.scrollHeight > el.clientHeight
          ) {
            el.scrollTop += 600;
            return;
          }
          el = el.parentElement;
        }
        window.scrollBy(0, 600);
      });

      await page.waitForTimeout(700);
    }
  } finally {
    await context.close();
  }

  return Array.from(gamesMap.values());
}

async function syncToNeon(games: ScrapedGame[]) {
  console.log(`\nSyncing ${games.length} games to Neon...`);

  // 1. Ensure Season exists
  let season = await db.orm.public.Season.where({
    externalGameSheetId: SEASON_EXTERNAL_ID,
  }).first();

  if (!season) {
    season = await db.orm.public.Season.where({ name: SEASON_NAME }).first();
  }

  if (!season) {
    season = await db.orm.public.Season.create({
      name: SEASON_NAME,
      externalGameSheetId: SEASON_EXTERNAL_ID,
    });
    console.log(`Created Season: ${season.name} (id=${season.id})`);
  }

  // 2. Ensure Divisions exist
  const divisionIdByName = new Map<string, number>();
  for (const divConfig of Object.values(DIVISION_MAP)) {
    let division = await db.orm.public.Division.where({
      seasonId: season.id,
      name: divConfig.name,
    }).first();

    if (!division) {
      division = await db.orm.public.Division.create({
        seasonId: season.id,
        name: divConfig.name,
        externalGameSheetId: divConfig.externalGameSheetId,
      });
      console.log(`Created Division: ${division.name} (id=${division.id})`);
    }
    divisionIdByName.set(division.name, division.id);
  }

  // 3. Helper to find or create a Team within the season
  const teamIdByName = new Map<string, number>();
  async function getOrCreateTeam(
    teamName: string,
    divisionId: number | null,
    logoUrl: string | null
  ): Promise<number> {
    const cached = teamIdByName.get(teamName);
    if (cached) return cached;

    let team = await db.orm.public.Team.where({
      seasonId: season!.id,
      name: teamName,
    }).first();

    if (!team) {
      team = await db.orm.public.Team.create({
        seasonId: season!.id,
        divisionId,
        name: teamName,
        logoUrl,
      });
      console.log(`Created Team: ${team.name} (id=${team.id})`);
    } else if (logoUrl && !team.logoUrl) {
      await db.orm.public.Team.where({ id: team.id }).update({ logoUrl });
    }

    teamIdByName.set(teamName, team.id);
    return team.id;
  }

  // 4. Upsert Games
  let created = 0;
  let updated = 0;

  for (const g of games) {
    const divisionId = divisionIdByName.get(g.divisionName) ?? null;
    const homeTeamId = g.homeTeamName
      ? await getOrCreateTeam(g.homeTeamName, divisionId, g.homeTeamLogoUrl)
      : null;
    const awayTeamId = g.awayTeamName
      ? await getOrCreateTeam(g.awayTeamName, divisionId, g.awayTeamLogoUrl)
      : null;

    const existing = await db.orm.public.Game.where({
      externalGameSheetId: g.externalGameSheetId,
    }).first();

    const payload = {
      seasonId: season.id,
      divisionId,
      homeTeamId,
      awayTeamId,
      gameType: g.gameType,
      status: g.status,
      statusNotes: g.statusNotes,
      scheduledAt: g.scheduledAt ? new Date(g.scheduledAt) : null,
      location: g.location,
      homeScore: g.homeScore,
      awayScore: g.awayScore,
    };

    if (!existing) {
      await db.orm.public.Game.create({
        ...payload,
        externalGameSheetId: g.externalGameSheetId,
      });
      created++;
    } else {
      await db.orm.public.Game.where({ id: existing.id }).update(payload);
      updated++;
    }
  }

  console.log(`Neon sync complete: ${created} created, ${updated} updated.`);
}

async function main() {
  const isDryRun = process.argv.includes('--dry-run');
  const games = await scrapeSchedule();

  console.log(`\nTotal unique games scraped: ${games.length}`);
  const finalCount = games.filter((g) => g.status === 'FINAL').length;
  const scheduledCount = games.filter((g) => g.status === 'SCHEDULED').length;
  console.log(`  FINAL: ${finalCount} | SCHEDULED: ${scheduledCount}`);

  if (isDryRun) {
    const outPath = path.join(process.cwd(), 'scripts', 'scraper', 'schedule-dry-run.json');
    await fs.writeFile(outPath, JSON.stringify(games, null, 2), 'utf-8');
    console.log(`\nDry run complete. Saved preview to:\n  ${outPath}`);
    return;
  }

  await syncToNeon(games);
}

main()
  .catch((err) => {
    console.error('Schedule scraper failed:', err);
    process.exitCode = 1;
  })
  .finally(() => {
    // Ensure Neon connection pool doesn't keep Node open
    process.exit();
  });