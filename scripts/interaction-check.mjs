import { chromium } from 'playwright-core';

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base = process.argv[2] ?? 'http://localhost:4173/';
const browser = await chromium.launch({ executablePath, headless: true });

async function probe(width, height, steps) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);
  const result = { width, height, errors, steps: {} };
  for (const step of steps) {
    result.steps[step.name] = await step.run(page);
  }
  await context.close();
  return result;
}

const inspect = (page) =>
  page.evaluate(() => {
    const de = document.documentElement;
    const filters = document.querySelector('#filters');
    const mapHost = document.querySelector('#map-host');
    const dlg = document.querySelector('#location-dialog');
    return {
      pageOverflowX: de.scrollWidth > de.clientWidth,
      pageOverflowY: de.scrollHeight > de.clientHeight + 1,
      filtersHidden: filters ? filters.hidden : null,
      filtersHeight: filters ? Math.round(filters.getBoundingClientRect().height) : null,
      mapHost: mapHost ? { w: Math.round(mapHost.getBoundingClientRect().width), h: Math.round(mapHost.getBoundingClientRect().height) } : null,
      dialogOpen: dlg ? dlg.open : null,
      leafletVisible: (() => {
        const el = document.querySelector('#leaflet-host');
        return el ? !el.hidden : null;
      })(),
      leafletTiles: document.querySelectorAll('.leaflet-tile-loaded').length,
    };
  });

const desktop = await probe(1440, 900, [
  { name: 'initial', run: inspect },
  {
    name: 'filters-open',
    run: async (page) => {
      await page.click('#btn-filters');
      await page.waitForTimeout(300);
      return inspect(page);
    },
  },
  {
    name: 'filter-count-badge',
    run: async (page) => {
      await page.evaluate(() => {
        const input = document.querySelector('#f-max-mag');
        input.value = '10';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForTimeout(300);
      const badge = await page.evaluate(() => {
        const el = document.querySelector('#filter-count');
        return { hidden: el.hidden, text: el.textContent };
      });
      return { ...(await inspect(page)), badge };
    },
  },
  {
    name: 'location-dialog',
    run: async (page) => {
      await page.click('#btn-location');
      await page.waitForTimeout(1800);
      return inspect(page);
    },
  },
  {
    name: 'map-pick-and-apply',
    run: async (page) => {
      const host = await page.locator('#leaflet-host').boundingBox();
      await page.mouse.click(host.x + host.width * 0.62, host.y + host.height * 0.38);
      await page.waitForTimeout(400);
      const picked = await page.evaluate(() => ({
        lat: document.querySelector('#in-lat').value,
        lon: document.querySelector('#in-lon').value,
        place: document.querySelector('#in-place').value,
      }));
      await page.click('#btn-apply-location');
      await page.waitForTimeout(700);
      const label = await page.textContent('#location-label');
      return { picked, label, ...(await inspect(page)) };
    },
  },
  {
    name: 'svg-map-mode',
    run: async (page) => {
      await page.click('#btn-location');
      await page.waitForTimeout(600);
      await page.click('[data-map-mode="svg"]');
      await page.waitForTimeout(500);
      const state = await inspect(page);
      await page.click('[data-map-zoom="in"]');
      await page.waitForTimeout(250);
      const viewBox = await page.getAttribute('#world-map', 'viewBox');
      await page.click('[data-map-zoom="reset"]');
      await page.waitForTimeout(250);
      const viewBoxReset = await page.getAttribute('#world-map', 'viewBox');
      await page.keyboard.press('Escape');
      return { ...state, viewBox, viewBoxReset };
    },
  },
  {
    name: 'strict-mode',
    run: async (page) => {
      await page.click('[data-score-mode="strict"]');
      await page.waitForTimeout(500);
      const rows = await page.evaluate(() => document.querySelectorAll('#dso-tbody tr[data-id]').length);
      const count = await page.textContent('#list-count');
      await page.click('[data-score-mode="weighted"]');
      return { rows, count };
    },
  },
  {
    name: 'sky-window-view',
    run: async (page) => {
      await page.click('[data-sky-view="window"]');
      await page.waitForTimeout(600);
      const canvas = await page.evaluate(() => {
        const c = document.querySelector('#sky-canvas');
        return { w: c.width, h: c.height };
      });
      await page.click('[data-sky-view="allsky"]');
      return { canvas };
    },
  },
  {
    name: 'solar-tab',
    run: async (page) => {
      await page.click('[data-list-tab="solar"]');
      await page.waitForTimeout(300);
      const rows = await page.evaluate(() => document.querySelectorAll('#solar-tbody tr').length);
      await page.click('[data-list-tab="dso"]');
      return { rows };
    },
  },
]);

const phone = await probe(390, 844, [
  { name: 'initial', run: inspect },
  {
    name: 'filters-open',
    run: async (page) => {
      await page.click('#btn-filters');
      await page.waitForTimeout(300);
      const box = await page.locator('#dso-wrapper').boundingBox();
      return { ...(await inspect(page)), tableBox: { w: Math.round(box.width), h: Math.round(box.height) } };
    },
  },
  {
    name: 'location-dialog',
    run: async (page) => {
      await page.click('#btn-location');
      await page.waitForTimeout(1800);
      const dlg = await page.locator('#location-dialog').boundingBox();
      return { ...(await inspect(page)), dialogBox: { w: Math.round(dlg.width), h: Math.round(dlg.height) } };
    },
  },
  {
    name: 'theme-night',
    run: async (page) => {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      await page.click('[data-theme-mode="night"]');
      await page.waitForTimeout(400);
      return page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        bg: getComputedStyle(document.body).backgroundColor,
      }));
    },
  },
]);

console.log(JSON.stringify({ desktop, phone }, null, 2));
await browser.close();
