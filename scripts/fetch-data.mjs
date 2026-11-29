import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const cacheDir = path.join(here, '.cache');
const dataDir = path.join(root, 'src', 'data');

const SOURCES = {
  openngc: 'https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv',
  stars: 'https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/stars.6.json',
  constellations: 'https://raw.githubusercontent.com/Stellarium/stellarium/master/skycultures/modern_st/index.json',
  milkyway: 'https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/mw.json',
  land: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson',
  borders:
    'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_boundary_lines_land.geojson',
};

const DSO_TYPES = new Set(['G', 'OCl', 'GCl', 'PN', 'Neb', 'HII', 'Cl+N', 'RfN', 'SNR', 'EmN']);
const NGC_MAX_MAG = 11.0;

const TYPE_LABELS = {
  G: 'galaxy',
  OCl: 'open-cluster',
  GCl: 'globular-cluster',
  PN: 'planetary-nebula',
  Neb: 'nebula',
  HII: 'nebula',
  'Cl+N': 'nebula',
  RfN: 'nebula',
  SNR: 'supernova-remnant',
  EmN: 'nebula',
};

async function readSource(key) {
  const cached = path.join(cacheDir, `${key}${key === 'openngc' ? '.csv' : '.json'}`);
  try {
    return await fs.readFile(cached, 'utf8');
  } catch {
    const response = await fetch(SOURCES[key]);
    if (!response.ok) throw new Error(`${key}: HTTP ${response.status}`);
    const text = await response.text();
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(cached, text);
    console.log(`  downloaded ${key} (${(text.length / 1024).toFixed(0)} KB)`);
    return text;
  }
}

function parseRa(text) {
  const [h, m, s] = text.split(':').map(Number);
  return (h + m / 60 + s / 3600) * 15;
}

function parseDec(text) {
  const sign = text.trim().startsWith('-') ? -1 : 1;
  const [d, m, s] = text.replace(/^[+-]/, '').split(':').map(Number);
  return sign * (d + m / 60 + s / 3600);
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function buildDso(csv) {
  const lines = csv.split(/\r?\n/);
  const out = [];

  for (const line of lines) {
    const cols = line.split(';');
    if (cols.length < 32) continue;
    const [name, type, ra, dec, constellation, majAx, minAx, , bMag, vMag, , , , surfBr, , , , , , , , , , messier] =
      cols;
    if (!DSO_TYPES.has(type)) continue;
    if (!/^NGC\d{4}$/.test(name)) continue;

    const isMessier = messier !== '';
    const v = vMag !== '' ? Number(vMag) : null;
    const b = bMag !== '' ? Number(bMag) : null;
    const mag = v ?? b;
    if (!isMessier && (mag === null || mag > NGC_MAX_MAG)) continue;

    const common = cols[28] ?? '';
    const mNumber = isMessier ? Number(messier) : 0;
    const label = isMessier ? `M${mNumber}` : name.replace(/^NGC0*/, 'NGC ');

    out.push({
      id: name,
      m: mNumber,
      label,
      type: TYPE_LABELS[type],
      ra: round(parseRa(ra), 3),
      dec: round(parseDec(dec), 3),
      mag: mag === null ? null : round(mag, 2),
      size: majAx === '' ? null : round(Number(majAx), 2),
      sizeMinor: minAx === '' ? null : round(Number(minAx), 2),
      sb: surfBr === '' ? null : round(Number(surfBr), 2),
      con: constellation,
      common: common.split(',').filter(Boolean).slice(0, 3),
    });
  }

  out.sort((a, b) => (b.m ? 1 : 0) - (a.m ? 1 : 0) || a.label.localeCompare(b.label));
  return out;
}

function buildStars(json) {
  const collection = JSON.parse(json);
  return collection.features.map((f) => {
    const lon = f.geometry.coordinates[0];
    return {
      id: f.id,
      ra: round(lon < 0 ? lon + 360 : lon, 4),
      dec: round(f.geometry.coordinates[1], 4),
      mag: f.properties.mag,
      bv: f.properties.bv !== undefined && f.properties.bv !== '' ? Number(f.properties.bv) : null,
    };
  });
}

const CONSTELLATION_CODES = [
  'And', 'Ant', 'Aps', 'Aql', 'Aqr', 'Ara', 'Ari', 'Aur', 'Boo', 'CMa', 'CMi', 'CVn', 'Cae', 'Cam', 'Cap', 'Car',
  'Cas', 'Cen', 'Cep', 'Cet', 'Cha', 'Cir', 'Cnc', 'Col', 'Com', 'CrA', 'CrB', 'Crt', 'Cru', 'Crv', 'Cyg', 'Del',
  'Dor', 'Dra', 'Equ', 'Eri', 'For', 'Gem', 'Gru', 'Her', 'Hor', 'Hya', 'Hyi', 'Ind', 'LMi', 'Lac', 'Leo', 'Lep',
  'Lib', 'Lup', 'Lyn', 'Lyr', 'Men', 'Mic', 'Mon', 'Mus', 'Nor', 'Oct', 'Oph', 'Ori', 'Pav', 'Peg', 'Per', 'Phe',
  'Pic', 'PsA', 'Psc', 'Pup', 'Pyx', 'Ret', 'Scl', 'Sco', 'Sct', 'Ser', 'Sex', 'Sge', 'Sgr', 'Tau', 'Tel', 'TrA',
  'Tri', 'Tuc', 'UMa', 'UMi', 'Vel', 'Vir', 'Vol', 'Vul',
];

const CONSTELLATION_NAMES = {
  And: 'Andromeda', Ant: 'Antlia', Aps: 'Apus', Aql: 'Aquila', Aqr: 'Aquarius', Ara: 'Ara', Ari: 'Aries',
  Aur: 'Auriga', Boo: 'Boötes', CMa: 'Canis Major', CMi: 'Canis Minor', CVn: 'Canes Venatici', Cae: 'Caelum',
  Cam: 'Camelopardalis', Cap: 'Capricornus', Car: 'Carina', Cas: 'Cassiopeia', Cen: 'Centaurus', Cep: 'Cepheus',
  Cet: 'Cetus', Cha: 'Chamaeleon', Cir: 'Circinus', Cnc: 'Cancer', Col: 'Columba', Com: 'Coma Berenices',
  CrA: 'Corona Australis', CrB: 'Corona Borealis', Crt: 'Crater', Cru: 'Crux', Crv: 'Corvus', Cyg: 'Cygnus',
  Del: 'Delphinus', Dor: 'Dorado', Dra: 'Draco', Equ: 'Equuleus', Eri: 'Eridanus', For: 'Fornax', Gem: 'Gemini',
  Gru: 'Grus', Her: 'Hercules', Hor: 'Horologium', Hya: 'Hydra', Hyi: 'Hydrus', Ind: 'Indus', LMi: 'Leo Minor',
  Lac: 'Lacerta', Leo: 'Leo', Lep: 'Lepus', Lib: 'Libra', Lup: 'Lupus', Lyn: 'Lynx', Lyr: 'Lyra', Men: 'Mensa',
  Mic: 'Microscopium', Mon: 'Monoceros', Mus: 'Musca', Nor: 'Norma', Oct: 'Octans', Oph: 'Ophiuchus',
  Ori: 'Orion', Pav: 'Pavo', Peg: 'Pegasus', Per: 'Perseus', Phe: 'Phoenix', Pic: 'Pictor', PsA: 'Piscis Austrinus',
  Psc: 'Pisces', Pup: 'Puppis', Pyx: 'Pyxis', Ret: 'Reticulum', Scl: 'Sculptor', Sco: 'Scorpius', Sct: 'Scutum',
  Ser1: 'Serpens Caput', Ser2: 'Serpens Cauda', Sex: 'Sextans', Sge: 'Sagitta', Sgr: 'Sagittarius', Tau: 'Taurus',
  Tel: 'Telescopium', TrA: 'Triangulum Australe', Tri: 'Triangulum', Tuc: 'Tucana', UMa: 'Ursa Major',
  UMi: 'Ursa Minor', Vel: 'Vela', Vir: 'Virgo', Vol: 'Volans', Vul: 'Vulpecula',
};

function buildConstellations(json, stars) {
  const culture = JSON.parse(json);
  const byId = new Map(stars.map((s) => [s.id, s]));

  const lines = [];
  for (const constellation of culture.constellations) {
    const code = constellation.id.split(' ').pop();
    const segments = [];
    for (const polyline of constellation.lines) {
      let previous = null;
      for (const hip of polyline) {
        const star = byId.get(hip);
        if (!star) {
          previous = null;
          continue;
        }
        if (previous) segments.push([previous.ra, previous.dec, star.ra, star.dec]);
        previous = star;
      }
    }
    if (segments.length) lines.push({ code, name: CONSTELLATION_NAMES[code] ?? code, segments });
  }

  const labels = [];
  for (const constellation of culture.constellations) {
    const code = constellation.id.split(' ').pop();
    const points = constellation.lines.flat().map((hip) => byId.get(hip)).filter(Boolean);
    if (!points.length) continue;
    const x = points.reduce((sum, s) => sum + s.ra, 0) / points.length;
    const y = points.reduce((sum, s) => sum + s.dec, 0) / points.length;
    labels.push({ code, ra: round(x, 2), dec: round(y, 2) });
  }

  const borders = [];
  for (const edge of culture.edges) {
    const fields = edge.split(' ').filter(Boolean);
    if (fields.length < 8) continue;
    const [pair, , start, , end, , rawA, rawB] = fields;
    if (pair > pair.split(':').reverse().join(':')) continue;
    const [codeA, codeB] = [rawA, rawB].map((raw) => raw[0] + raw.slice(1).toLowerCase());
    const first = CONSTELLATION_CODES.includes(codeA) ? codeA : CONSTELLATION_CODES.includes(codeB) ? codeB : null;
    if (!first) continue;
    borders.push({
      code: first,
      segment: [
        Number(start.slice(0, 2)) * 15,
        Number(start.slice(0, 3)),
        Number(end.slice(0, 2)) * 15,
        Number(end.slice(0, 3)),
      ],
    });
  }

  return { lines, labels, borders };
}

function perpendicularDistance(point, start, end) {
  const [x, y] = point;
  const [x1, y1] = start;
  const [x2, y2] = end;
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (dx === 0 && dy === 0) return Math.hypot(x - x1, y - y1);
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

function simplify(points, tolerance) {
  if (points.length < 3) return points;
  let maxDistance = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = perpendicularDistance(points[i], points[0], points[points.length - 1]);
    if (distance > maxDistance) {
      maxDistance = distance;
      index = i;
    }
  }
  if (maxDistance > tolerance) {
    const left = simplify(points.slice(0, index + 1), tolerance);
    const right = simplify(points.slice(index), tolerance);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[points.length - 1]];
}

function buildMilkyWay(json) {
  const collection = JSON.parse(json);
  const rings = [];
  for (const feature of collection.features) {
    for (const polygon of feature.geometry.coordinates) {
      for (const ring of polygon) {
        const simplified = simplify(
          ring.map(([lon, lat]) => [round(lon, 2), round(lat, 2)]),
          0.6,
        );
        if (simplified.length > 3) rings.push(simplified.flat());
      }
    }
  }
  return rings;
}

function buildWorldMap(landJson, borderJson) {
  const land = JSON.parse(landJson);
  const borders = JSON.parse(borderJson);

  const polygons = [];
  for (const feature of land.features) {
    const rings =
      feature.geometry.type === 'Polygon' ? feature.geometry.coordinates : feature.geometry.coordinates.flat();
    for (const ring of rings) {
      const simplified = simplify(ring.map(([lon, lat]) => [round(lon, 1), round(lat, 1)]), 0.35);
      if (simplified.length > 3) polygons.push(simplified.flat());
    }
  }

  const lines = [];
  for (const feature of borders.features) {
    const geometry = feature.geometry;
    const paths = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
    for (const line of paths) {
      const simplified = simplify(line.map(([lon, lat]) => [round(lon, 1), round(lat, 1)]), 0.4);
      if (simplified.length > 2) lines.push(simplified.flat());
    }
  }

  return { polygons, lines };
}

async function writeJson(name, value) {
  const file = path.join(dataDir, `${name}.json`);
  await fs.mkdir(dataDir, { recursive: true });
  await fs.writeFile(file, JSON.stringify(value));
  const size = (await fs.stat(file)).size;
  console.log(`  wrote ${name}.json (${(size / 1024).toFixed(0)} KB)`);
}

async function main() {
  console.log('Fetching source catalogues…');
  const [openngc, starsJson, constellationJson, milkywayJson, landJson, borderJson] = await Promise.all([
    readSource('openngc'),
    readSource('stars'),
    readSource('constellations'),
    readSource('milkyway'),
    readSource('land'),
    readSource('borders'),
  ]);

  console.log('Building data files…');
  const stars = buildStars(starsJson);
  const dso = buildDso(openngc);
  const constellations = buildConstellations(constellationJson, stars);

  await writeJson('stars', stars);
  await writeJson('dso', dso);
  await writeJson('constellations', constellations);
  await writeJson('milkyway', buildMilkyWay(milkywayJson));
  await writeJson('worldmap', buildWorldMap(landJson, borderJson));

  const messier = dso.filter((d) => d.m).length;
  console.log(
    `Done. ${stars.length} stars, ${dso.length} DSO (${messier} Messier, ${dso.length - messier} NGC), ` +
      `${constellations.lines.length} constellations, ${constellations.borders.length} borders.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
