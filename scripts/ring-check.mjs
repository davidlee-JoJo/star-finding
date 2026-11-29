import { chromium } from 'playwright-core';

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath, headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

await page.click('[data-sky-view="allsky"]');
await page.waitForTimeout(600);

const result = await page.evaluate(() => {
  const c = document.querySelector('#sky-canvas');
  const ctx = c.getContext('2d');
  const dpr = c.width / c.getBoundingClientRect().width;
  const cx = c.width / 2;
  const cy = c.height / 2;
  const radius = (Math.min(c.width, c.height) / 2 - 40) * dpr;
  const ringR = radius + 14 * dpr;
  const at = (x, y) => {
    const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    return d[0] + d[1] + d[2];
  };
  const scan = [];
  for (let d = -4; d <= 40; d += 2) scan.push({ d, lum: at(cx, cy - ringR - d * dpr) });
  const ringHits = scan.filter((p) => p.lum > 60).length;
  return { dpr, radius: Math.round(radius), ringHits, scan };
});

console.log(JSON.stringify(result, null, 1));
await browser.close();
