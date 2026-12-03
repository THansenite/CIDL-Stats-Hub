// scripts/scraper/inspect.ts
import { chromium, type Frame, type Page } from 'playwright';
import * as readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

const TARGET_URL =
  process.argv[2] ?? 'https://www.dmyha.com/about/game-center/68500';

async function printTables(context: Page | Frame, label: string) {
  const tables = context.locator('table');
  const count = await tables.count();

  if (count === 0) return;

  console.log(`\n=== Found ${count} table(s) in [${label}] ===`);

  for (let i = 0; i < count; i++) {
    const table = tables.nth(i);

    // Try <thead> <th> first; fall back to the first row's cells
    let headers = await table.locator('thead th').allInnerTexts();
    if (headers.length === 0) {
      headers = await table.locator('tr').first().locator('th, td').allInnerTexts();
    }

    const cleaned = headers.map((h) => h.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const rowCount = await table.locator('tbody tr').count();

    console.log(`  Table #${i + 1} (${rowCount} body rows):`, cleaned);
  }
}

async function main() {
  console.log(`Opening: ${TARGET_URL}`);
  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

  // 1. Log any JSON XHR/Fetch responses (keeps running while you click around)
  page.on('response', async (res) => {
    const contentType = res.headers()['content-type'] ?? '';
    const resourceType = res.request().resourceType();

    if (
      contentType.includes('application/json') ||
      (resourceType === 'fetch' || resourceType === 'xhr')
    ) {
      let summary = '';
      if (contentType.includes('application/json')) {
        try {
          const data = await res.json();
          summary = Array.isArray(data)
            ? ` [Array(${data.length})]`
            : ` [Keys: ${Object.keys(data).slice(0, 6).join(', ')}]`;
        } catch {
          summary = ' [Unparseable JSON]';
        }
      }
      console.log(`[NET ${res.status()}] (${resourceType}) ${res.url()}${summary}`);
    }
  });

  // 2. Navigate and wait for initial dynamic content
  await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForLoadState('networkidle').catch(() => {
    // Some widgets keep polling; safe to continue
  });

  // 3. List any iframes (handy if you passed the DMYHA wrapper page)
  const frames = page.frames();
  if (frames.length > 1) {
    console.log('\n=== Detected iframes ===');
    for (const frame of frames) {
      if (frame !== page.mainFrame() && frame.url() && frame.url() !== 'about:blank') {
        console.log(`  -> ${frame.url()}`);
      }
    }
  }

  // 4. Inspect tables on the main page and inside any iframes
  await printTables(page, 'main');
  for (const frame of frames) {
    if (frame !== page.mainFrame()) {
      await printTables(frame, frame.url() || 'iframe');
    }
  }

  // 5. Keep the browser open so you can click into a division or box score
  const rl = readline.createInterface({ input, output });
  console.log(
    '\nBrowser is open. Click into a division or box score to watch [NET] logs.'
  );
  await rl.question('Press [Enter] here when you want to re-scan tables and exit...');
  rl.close();

  // Re-scan tables after manual navigation
  console.log('\n--- Re-scanning tables after interaction ---');
  await printTables(page, 'main');
  for (const frame of page.frames()) {
    if (frame !== page.mainFrame()) {
      await printTables(frame, frame.url() || 'iframe');
    }
  }

  await browser.close();
}

main().catch((err) => {
  console.error('Inspect script failed:', err);
  process.exit(1);
});