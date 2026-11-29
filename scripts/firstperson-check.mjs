import { chromium } from 'playwright-core';

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath, headless: true });

const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});
await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForTimeout(1400);

const canvasBox = await page.locator('#sky-canvas').boundingBox();

// Sample the canvas: with a first-person view facing south and tilted up, the
// horizon line should cross the lower part of the frame.
const before = await page.evaluate(() => {
  const c = document.querySelector('#sky-canvas');
  const ctx = c.getContext('2d');
  const rows = [];
  for (let i = 1; i < 10; i += 1) {
    const y = Math.round((c.height * i) / 10);
    const d = ctx.getImageData(Math.round(c.width / 2), y, 1, 1).data;
    rows.push({ y: Math.round((i / 10) * 100), rgb: [d[0], d[1], d[2]] });
  }
  return rows;
});

// Drag the sky to the right; the azimuth should increase (view turns left).
await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
await page.mouse.down();
await page.mouse.move(canvasBox.x + canvasBox.width / 2 + 180, canvasBox.y + canvasBox.height / 2, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(400);

const afterDrag = await page.evaluate(() => {
  const c = document.querySelector('#sky-canvas');
  const ctx = c.getContext('2d');
  const rows = [];
  for (let i = 1; i < 10; i += 1) {
    const y = Math.round((c.height * i) / 10);
    const d = ctx.getImageData(Math.round(c.width / 2), y, 1, 1).data;
    rows.push({ y: Math.round((i / 10) * 100), rgb: [d[0], d[1], d[2]] });
  }
  return rows;
});

// Switch to the disc and verify the azimuth ring and altitude rings render.
await page.click('[data-sky-view="allsky"]');
await page.waitForTimeout(600);
const discRing = await page.evaluate(() => {
  const c = document.querySelector('#sky-canvas');
  const ctx = c.getContext('2d');
  const cx = c.width / 2;
  const cy = c.height / 2;
  const radius = Math.min(c.width, c.height) / 2 - 40;
  const ringRadius = radius + 14;
  const ringScale = c.width / c.getBoundingClientRect().width;
  const at = (x, y) => {
    const d = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
    return [d[0], d[1], d[2]];
  };
  // Sample the outer azimuth ring at the north tick (top of the circle).
  return {
    radius: Math.round(radius),
    ringNorth: at(cx, cy - (ringRadius + 9) * ringScale),
    inside30: at(cx, cy - radius * (1 - 30 / 90) * ringScale),
    inside60: at(cx, cy - radius * (1 - 60 / 90) * ringScale),
  };
});

// Click a target in the list and confirm the disc centre moved toward it.
await page.click('#dso-tbody tr[data-id] th');
await page.waitForTimeout(500);
const centred = await page.evaluate(() => {
  const active = document.querySelector('#dso-tbody tr.is-active');
  const c = document.querySelector('#sky-canvas');
  const ctx = c.getContext('2d');
  const cx = Math.round(c.width / 2);
  const cy = Math.round(c.height / 2);
  let lit = 0;
  for (let dx = -8; dx <= 8; dx += 1) {
    for (let dy = -8; dy <= 8; dy += 1) {
      const d = ctx.getImageData(cx + dx, cy + dy, 1, 1).data;
      if (d[0] + d[1] + d[2] > 260) lit += 1;
    }
  }
  return { active: active?.dataset.id ?? null, litNearCentre: lit };
});

console.log(JSON.stringify({ errors, before, afterDrag, discRing, centred }, null, 2));
await browser.close();
