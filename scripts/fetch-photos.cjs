const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const UA = 'star-finding/0.1 (https://github.com/davidlee-JoJo/star-finding)';
const API = 'https://commons.wikimedia.org/w/api.php';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(params) {
  const url = API + '?' + new URLSearchParams({ ...params, format: 'json', origin: '*' });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    const text = await res.text();
    if (text.startsWith('{')) return JSON.parse(text);
    await sleep(4000 * (attempt + 1));
  }
  throw new Error('rate limited');
}

function stripHtml(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

// Read the candidate file names from the sibling script so there is one list.
const candidateSource = fs.readFileSync(path.join(__dirname, 'photo-candidates.cjs'), 'utf8');
const match = candidateSource.match(/const files = (\{[\s\S]*?\n\});/);
if (!match) throw new Error('candidate list not found');
const candidates = eval('(' + match[1] + ')');

const ALLOWED = /^(public domain|pd|cc0|cc[ -]by(-sa)?[ -]?[\d.]*)$/i;

async function resolveOne(label, fileName) {
  const title = `File:${fileName}`;
  const j = await api({
    action: 'query',
    titles: title,
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiurlwidth: '320',
  });
  const page = Object.values(j.query?.pages ?? {})[0];
  if (!page || page.missing !== undefined || !page.imageinfo?.[0]) return null;
  const info = page.imageinfo[0];
  const meta = info.extmetadata ?? {};
  const license = stripHtml(meta.LicenseShortName?.value);
  if (!ALLOWED.test(license)) return { rejected: true, title, license };
  return {
    title,
    thumb: info.thumburl,
    page: info.descriptionurl,
    license,
    artist: stripHtml(meta.Artist?.value).slice(0, 80),
  };
}

async function main() {
  const out = {};
  const rejected = [];
  const missing = [];
  const labels = Object.keys(candidates);
  let done = 0;

  for (const label of labels) {
    const result = await resolveOne(label, candidates[label]);
    if (!result) missing.push(label);
    else if (result.rejected) rejected.push(`${label} (${result.license})`);
    else out[label] = result;
    done += 1;
    if (done % 10 === 0) console.log(`  ${done}/${labels.length}…`);
    await sleep(700);
  }

  const file = path.join(root, 'src', 'data', 'photos.json');
  fs.writeFileSync(file, JSON.stringify(out));
  console.log(`wrote photos.json with ${Object.keys(out).length} entries`);
  if (missing.length) console.log('missing on Commons:', missing.join(', '));
  if (rejected.length) console.log('rejected for licence:', rejected.join(', '));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
