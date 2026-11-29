const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const srcData = path.join(root, 'src', 'data');
const publicData = path.join(root, 'public', 'data');

fs.mkdirSync(publicData, { recursive: true });

// The browser build only needs stars bright enough to be visible on a night
// chart. Trimming here keeps the first load under ~100 KB instead of ~320 KB.
const STAR_LIMIT = 4.9;

// worldmap.json only fed the offline SVG map, which the location dialog no
// longer uses. Skipping it keeps a needless 33 KB out of the deploy.
const SKIP = new Set(['worldmap.json']);

for (const file of fs.readdirSync(srcData)) {
  if (!file.endsWith('.json')) continue;
  if (SKIP.has(file)) continue;
  const from = path.join(srcData, file);
  const to = path.join(publicData, file);
  if (file === 'stars.json') {
    const stars = JSON.parse(fs.readFileSync(from, 'utf8')).filter((star) => star.mag <= STAR_LIMIT);
    fs.writeFileSync(to, JSON.stringify(stars));
    console.log(`copied ${file} (trimmed to ${stars.length} stars)`);
  } else {
    fs.copyFileSync(from, to);
    console.log(`copied ${file}`);
  }
}

const stale = path.join(publicData, 'worldmap.json');
if (fs.existsSync(stale)) {
  fs.rmSync(stale);
  console.log('removed stale worldmap.json');
}

for (const file of ['icon.svg']) {
  const from = path.join(root, file);
  if (fs.existsSync(from)) {
    fs.copyFileSync(from, path.join(root, 'public', file));
    console.log(`copied ${file}`);
  }
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
manifest.icons = [{ src: './icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }];
fs.writeFileSync(path.join(root, 'public', 'manifest.webmanifest'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log('wrote public/manifest.webmanifest');
