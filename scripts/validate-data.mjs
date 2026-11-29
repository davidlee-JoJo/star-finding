import fs from 'node:fs/promises';
import path from 'node:path';

const root = 'src/data';

function read(name) {
  return fs.readFile(path.join(root, `${name}.json`), 'utf8').then(JSON.parse);
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

const [dso, stars, constellations, milkyway] = await Promise.all([
  read('dso'),
  read('stars'),
  read('constellations'),
  read('milkyway'),
]);

const byId = new Map(stars.map((star) => [star.id, star]));

// --- DSO sanity ---
const messier = dso.filter((d) => d.m);
const messierNumbers = new Set(messier.map((d) => d.m));
const missing = [];
for (let i = 1; i <= 110; i += 1) if (!messierNumbers.has(i)) missing.push(i);

const badRa = dso.filter((d) => !(d.ra >= 0 && d.ra < 360));
const badDec = dso.filter((d) => !(d.dec >= -90 && d.dec <= 90));
const badMag = dso.filter((d) => d.mag !== null && !(d.mag > -5 && d.mag < 20));
const noCoords = dso.filter((d) => !Number.isFinite(d.ra) || !Number.isFinite(d.dec));

console.log('DSO', dso.length, '| Messier', messier.length, '| missing', missing.join(',') || 'none');
console.log('DSO bad RA', badRa.length, 'bad Dec', badDec.length, 'bad mag', badMag.length, 'no coords', noCoords.length);

// --- Stars sanity ---
const badStars = stars.filter((s) => !(s.ra >= 0 && s.ra < 360) || !(s.dec >= -90 && s.dec <= 90));
const dupStars = stars.length - new Set(stars.map((s) => s.id)).size;
console.log('Stars', stars.length, '| bad', badStars.length, '| dup ids', dupStars);

// --- Constellation integrity ---
let segmentCount = 0;
let missingStars = 0;
for (const line of constellations.lines) {
  for (const segment of line.segments) {
    segmentCount += 1;
    if (!segment.every(Number.isFinite)) missingStars += 1;
  }
}
const labelCodes = new Set(constellations.labels.map((l) => l.code));
const lineCodes = new Set(constellations.lines.map((l) => l.code));
console.log('Constellations', constellations.lines.length, 'lines', segmentCount, 'segments', 'labels', constellations.labels.length);
console.log('codes without lines', [...labelCodes].filter((c) => !lineCodes.has(c)).join(',') || 'none');

// --- Check segments actually match star coordinates (sampling) ---
const sampleLine = constellations.lines.find((l) => l.code === 'Ori');
let mismatch = 0;
for (const [ra1, dec1, ra2, dec2] of sampleLine.segments) {
  const hitA = stars.some((s) => Math.abs(s.ra - ra1) < 0.01 && Math.abs(s.dec - dec1) < 0.01);
  const hitB = stars.some((s) => Math.abs(s.ra - ra2) < 0.01 && Math.abs(s.dec - dec2) < 0.01);
  if (!hitA || !hitB) mismatch += 1;
}
console.log('Orion segments not matching a star:', mismatch, '/', sampleLine.segments.length);

// --- Milky Way bounds ---
let lonMin = Infinity;
let lonMax = -Infinity;
let latMin = Infinity;
let latMax = -Infinity;
for (const ring of milkyway) {
  for (let i = 0; i < ring.length; i += 2) {
    lonMin = Math.min(lonMin, ring[i]);
    lonMax = Math.max(lonMax, ring[i]);
    latMin = Math.min(latMin, ring[i + 1]);
    latMax = Math.max(latMax, ring[i + 1]);
  }
}
console.log('Milky Way rings', milkyway.length, 'lon', round(lonMin, 1), round(lonMax, 1), 'lat', round(latMin, 1), round(latMax, 1));

// --- Messier spot checks ---
for (const number of [31, 42, 51, 101]) {
  const item = dso.find((d) => d.m === number);
  console.log(`M${number}`, item ? `${item.label} ra=${item.ra} dec=${item.dec} mag=${item.mag} size=${item.size}` : 'MISSING');
}

// --- Duplicate labels ---
const labels = new Map();
for (const item of dso) labels.set(item.label, (labels.get(item.label) ?? 0) + 1);
const duplicates = [...labels.entries()].filter(([, count]) => count > 1);
console.log('duplicate labels', duplicates.length ? JSON.stringify(duplicates) : 'none');

void byId;
