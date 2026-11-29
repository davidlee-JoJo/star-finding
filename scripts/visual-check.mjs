import { chromium } from 'playwright-core';

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] ?? 'http://localhost:4173/';
const outDir = process.argv[3] ?? '.';

const viewports = [
  { name: 'desktop-1440', width: 1440, height: 900 },
  { name: 'laptop-1280', width: 1280, height: 720 },
  { name: 'tablet-820', width: 820, height: 1180 },
  { name: 'phone-390', width: 390, height: 844 },
  { name: 'phone-320', width: 320, height: 568 },
];

const browser = await chromium.launch({ executablePath, headless: true });

for (const viewport of viewports) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);

  const metrics = await page.evaluate(() => {
    const de = document.documentElement;
    const canvas = document.querySelector('#sky-canvas');
    const stage = document.querySelector('#sky-stage');
    const table = document.querySelector('#dso-wrapper');
    const canvasRect = canvas ? canvas.getBoundingClientRect() : null;
    const stageRect = stage ? stage.getBoundingClientRect() : null;
    return {
      scrollWidth: de.scrollWidth,
      clientWidth: de.clientWidth,
      scrollHeight: de.scrollHeight,
      clientHeight: de.clientHeight,
      canvas: canvasRect ? { w: Math.round(canvasRect.width), h: Math.round(canvasRect.height) } : null,
      canvasPixels: canvas ? { w: canvas.width, h: canvas.height } : null,
      stage: stageRect ? { w: Math.round(stageRect.width), h: Math.round(stageRect.height) } : null,
      rows: document.querySelectorAll('#dso-tbody tr[data-id]').length,
      tableScroll: table ? { sh: table.scrollHeight, ch: table.clientHeight } : null,
      count: document.querySelector('#list-count')?.textContent,
      readout: document.querySelector('#sky-readout')?.textContent,
    };
  });

  await page.screenshot({ path: `${outDir}/shot-${viewport.name}.png`, fullPage: false });

  const horizontalOverflow = metrics.scrollWidth > metrics.clientWidth;
  const verticalOverflow = metrics.scrollHeight > metrics.clientHeight + 1;
  const canvasBlank = !metrics.canvas || metrics.canvas.w < 40 || metrics.canvas.h < 40;
  console.log(
    JSON.stringify({
      viewport: viewport.name,
      horizontalOverflow,
      verticalOverflow,
      canvasBlank,
      errors,
      ...metrics,
    }),
  );

  await context.close();
}

await browser.close();
