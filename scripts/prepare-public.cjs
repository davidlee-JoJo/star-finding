const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const srcData = path.join(root, 'src', 'data');
const publicData = path.join(root, 'public', 'data');

fs.mkdirSync(publicData, { recursive: true });
for (const file of fs.readdirSync(srcData)) {
  if (!file.endsWith('.json')) continue;
  fs.copyFileSync(path.join(srcData, file), path.join(publicData, file));
  console.log(`copied ${file}`);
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
