const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const UA = 'star-finding/0.1 (https://github.com/davidlee-JoJo/star-finding)';
const outDir = path.join(root, 'public', 'thumbs');
const photosFile = path.join(root, 'src', 'data', 'photos.json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function safeName(label) {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

async function download(url, target) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length < 2000) throw new Error(`too small (${buffer.length} bytes)`);
      fs.writeFileSync(target, buffer);
      return buffer.length;
    } catch (error) {
      if (attempt === 3) throw error;
      await sleep(2000 * (attempt + 1));
    }
  }
  return 0;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const photos = JSON.parse(fs.readFileSync(photosFile, 'utf8'));
  let ok = 0;
  let failed = 0;
  let totalBytes = 0;

  for (const [label, entry] of Object.entries(photos)) {
    const ext = /\.png$/i.test(entry.title) ? 'png' : 'jpg';
    const fileName = `${safeName(label)}.${ext}`;
    const target = path.join(outDir, fileName);
    const local = `./thumbs/${fileName}`;

    if (fs.existsSync(target) && fs.statSync(target).size > 2000) {
      entry.local = local;
      ok += 1;
      continue;
    }

    try {
      const size = await download(entry.thumb, target);
      entry.local = local;
      totalBytes += size;
      ok += 1;
      console.log(`${label} -> ${fileName} (${(size / 1024).toFixed(0)} KB)`);
    } catch (error) {
      failed += 1;
      console.log(`${label} FAILED: ${error.message}`);
    }
    await sleep(350);
  }

  fs.writeFileSync(photosFile, JSON.stringify(photos));
  console.log(`\n${ok} downloaded, ${failed} failed, ${(totalBytes / 1024 / 1024).toFixed(2)} MB new data`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
