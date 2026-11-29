import { chromium } from 'playwright-core';

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath, headless: true });

async function run(width, height) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  const initial = await page.evaluate(() => {
    const c = document.querySelector('#sky-canvas');
    return {
      view: [...document.querySelectorAll('[data-sky-view]')].find((b) => b.getAttribute('aria-pressed') === 'true')?.dataset.skyView,
      canvas: { w: c.width, h: c.height },
      activeView: document.querySelector('[data-sky-view][aria-pressed="true"]')?.textContent,
    };
  });

  // Sample the canvas: a dome should have a distinct sky band above the
  // horizon and a darker ground band below it.
  const pixels = await page.evaluate(() => {
    const c = document.querySelector('#sky-canvas');
    const ctx = c.getContext('2d');
    const dpr = c.width / c.getBoundingClientRect().width;
    const sample = (fx, fy) => {
      const x = Math.round(c.width * fx);
      const y = Math.round(c.height * fy);
      const d = ctx.getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2]];
    };
    return {
      dpr,
      top: sample(0.5, 0.08),
      middle: sample(0.5, 0.45),
      bottom: sample(0.5, 0.95),
      left: sample(0.04, 0.5),
      right: sample(0.96, 0.5),
    };
  });

  // Click the first DSO row and confirm the highlight moved.
  const beforeClick = await page.evaluate(() => document.querySelector('#dso-tbody tr[data-id]')?.dataset.id);
  await page.click('#dso-tbody tr[data-id] th');
  await page.waitForTimeout(500);
  const afterClick = await page.evaluate(() => ({
    active: document.querySelector('#dso-tbody tr.is-active')?.dataset.id,
    first: document.querySelector('#dso-tbody tr[data-id]')?.dataset.id,
  }));

  const readout = await page.textContent('#sky-readout');

  await context.close();
  return { width, height, errors, initial, pixels, beforeClick, afterClick, readout };
}

const results = [];
for (const [w, h] of [
  [1440, 900],
  [390, 844],
]) {
  results.push(await run(w, h));
}
console.log(JSON.stringify(results, null, 2));
await browser.close();
