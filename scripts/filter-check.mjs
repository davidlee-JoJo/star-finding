import { chromium } from 'playwright-core';

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath, headless: true });

async function run(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 600 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // On phones the list lives in a drawer, so open it before touching filters.
  if (width < 896) {
    await page.click('#btn-targets');
    await page.waitForTimeout(450);
  }

  await page.click('#btn-filters');
  await page.waitForTimeout(250);

  const summaries = page.locator('#filters details > summary');
  const count = await summaries.count();
  for (let i = 0; i < count; i += 1) {
    const group = page.locator('#filters details').nth(i);
    const label = (await summaries.nth(i).textContent()) ?? '';
    const shouldBeOpen = label.includes('高度');
    const isOpen = await group.evaluate((el) => el.open);
    if (isOpen !== shouldBeOpen) await summaries.nth(i).click();
  }
  await page.waitForTimeout(250);

  const state = await page.evaluate(() => {
    const de = document.documentElement;
    const table = document.querySelector('#dso-wrapper');
    const filters = document.querySelector('#filters');
    return {
      pageOverflowY: de.scrollHeight > de.clientHeight + 1,
      pageOverflowX: de.scrollWidth > de.clientWidth,
      filtersHeight: Math.round(filters.getBoundingClientRect().height),
      tableHeight: Math.round(table.getBoundingClientRect().height),
    };
  });

  await context.close();
  return { width, height, errors, ...state };
}

const results = [];
for (const [w, h] of [
  [1440, 900],
  [1280, 720],
  [820, 1180],
  [390, 844],
  [320, 568],
]) {
  results.push(await run(w, h));
}
console.log(JSON.stringify(results, null, 2));
await browser.close();
