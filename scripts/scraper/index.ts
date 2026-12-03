import "dotenv/config";
import { chromium } from "playwright";

async function main() {
  const url = process.env["GAMESHEET_URL"];

  if (!url) {
    throw new Error("Set GAMESHEET_URL in .env before running the scraper.");
  }

  const browser = await chromium.launch({ headless: true });

  try {
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: "networkidle" });
    console.log(`Loaded ${url}`);
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
