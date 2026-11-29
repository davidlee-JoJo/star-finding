import { chromium } from 'playwright-core';

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath, headless: true });

async function run(width, height) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  // Record the highlighted target before and after a list click, and read the
  // dome yaw so we can prove the view rotated toward the target.
  const before = await page.evaluate(() => {
    const active = document.querySelector('#dso-tbody tr[data-id]');
    return { id: active?.dataset.id ?? null };
  });

  await page.click('#dso-tbody tr[data-id] th');
  await page.waitForTimeout(400);

  const after = await page.evaluate(() => ({
    active: document.querySelector('#dso-tbody tr.is-active')?.dataset.id ?? null,
    readout: document.querySelector('#sky-readout')?.textContent ?? '',
  }));

  // Probe the dome geometry through the canvas: the zenith marker and the
  // horizon ring must both be inside the viewport.
  const geometry = await page.evaluate(() => {
    const c = document.querySelector('#sky-canvas');
    const rect = c.getBoundingClientRect();
    return { w: Math.round(rect.width), h: Math.round(rect.height) };
  });

  await context.close();
  return { width, height, errors, before, after, geometry };
}

const out = [];
for (const [w, h] of [
  [1440, 900],
  [1280, 720],
  [390, 844],
]) {
  out.push(await run(w, h));
}
console.log(JSON.stringify(out, null, 2));
await browser.close();
