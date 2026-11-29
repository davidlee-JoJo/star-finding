import { chromium } from 'playwright-core';

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath, headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForTimeout(1400);

const statusAtStart = await page.evaluate(() => ({
  view: document.querySelector('#status-view')?.textContent,
  azimuth: document.querySelector('#status-azimuth')?.textContent,
  altitude: document.querySelector('#status-altitude')?.textContent,
  fov: document.querySelector('#status-fov')?.textContent,
  cursor: document.querySelector('#status-cursor')?.textContent,
  target: document.querySelector('#status-target')?.textContent,
}));

// Drag right and down: with inverted controls the azimuth should decrease and
// the altitude should increase.
const box = await page.locator('#sky-canvas').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 150, box.y + box.height / 2 + 60, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(350);

const statusAfterDrag = await page.evaluate(() => ({
  azimuth: document.querySelector('#status-azimuth')?.textContent,
  altitude: document.querySelector('#status-altitude')?.textContent,
}));

// Cursor readout over the centre of the canvas.
await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.35);
await page.waitForTimeout(250);
const cursor = await page.textContent('#status-cursor');

// Disc orientation: north at the top means the north label sits above centre.
await page.click('[data-sky-view="allsky"]');
await page.waitForTimeout(700);
const discLabels = await page.evaluate(() => {
  const c = document.querySelector('#sky-canvas');
  const ctx = c.getContext('2d');
  const dpr = c.width / c.getBoundingClientRect().width;
  const cx = c.width / 2;
  const cy = c.height / 2;
  const radius = (Math.min(c.width, c.height) / 2 - 40) * dpr;
  // Count bright pixels in four quadrants of the rim band to confirm marks.
  const band = (x0, y0, x1, y1) => {
    let hits = 0;
    for (let x = x0; x < x1; x += 3) {
      for (let y = y0; y < y1; y += 3) {
        const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
        if (d[0] + d[1] + d[2] > 220) hits += 1;
      }
    }
    return hits;
  };
  return {
    top: band(cx - 90, cy - radius - 60, cx + 90, cy - radius - 24),
    bottom: band(cx - 90, cy + radius + 24, cx + 90, cy + radius + 60),
    left: band(cx - radius - 30, cy - 60, cx - radius - 2, cy + 60),
    right: band(cx + radius + 2, cy - 60, cx + radius + 30, cy + 60),
  };
});

// Selecting a target centres the disc.
await page.click('#dso-tbody tr[data-id] th');
await page.waitForTimeout(500);
const centred = await page.evaluate(() => {
  const c = document.querySelector('#sky-canvas');
  const ctx = c.getContext('2d');
  const cx = Math.round(c.width / 2);
  const cy = Math.round(c.height / 2);
  let lit = 0;
  for (let dx = -10; dx <= 10; dx += 1) {
    for (let dy = -10; dy <= 10; dy += 1) {
      const d = ctx.getImageData(cx + dx, cy + dy, 1, 1).data;
      if (d[0] + d[1] + d[2] > 260) lit += 1;
    }
  }
  return { active: document.querySelector('#dso-tbody tr.is-active')?.dataset.id ?? null, lit };
});

console.log(
  JSON.stringify({ errors, statusAtStart, statusAfterDrag, cursor, discLabels, centred }, null, 2),
);
await browser.close();
