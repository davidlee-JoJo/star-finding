import type {
  Dso,
  Filters,
  Layers,
  ObservingLocation,
  ScoredDso,
  Settings,
  SkyConditions,
  StrictThresholds,
  ThemeMode,
  Weights,
} from './types';
import { clamp } from './math';
import { bodyAltAz, moonSeparation, skyConditions } from './astro';

export const DEFAULT_WEIGHTS: Weights = { alt: 0.4, mag: 0.3, sb: 0.1, size: 0.1, moon: 0.1 };
export const DEFAULT_STRICT: StrictThresholds = { alt: 30, mag: 11, moon: 2 };
export const DEFAULT_FILTERS: Filters = {
  types: [],
  minAlt: 10,
  maxMag: 13,
  maxSb: 24,
  minSizeRatio: 0,
  maxMoon: 10,
  onlyMessier: false,
  onlyVisible: true,
};
export const DEFAULT_LAYERS: Layers = {
  constellations: true,
  milkyway: true,
  planets: true,
  dso: true,
  labels: true,
  grid: true,
};
export const DEFAULT_SETTINGS: Settings = {
  weights: DEFAULT_WEIGHTS,
  strict: DEFAULT_STRICT,
  fov: 1.5,
  layers: DEFAULT_LAYERS,
  theme: 'dark',
  scoreMode: 'weighted',
};

export const SB_NEUTRAL = 60;

function altitudeScore(alt: number): number {
  if (alt <= 10) return 0;
  return clamp((alt - 10) / 70, 0, 1) * 100;
}

function magnitudeScore(mag: number): number {
  return clamp((13 - mag) / 9, 0, 1) * 100;
}

function surfaceBrightnessScore(sb: number | null): number {
  if (sb === null) return SB_NEUTRAL;
  return clamp((24 - sb) / 6, 0, 1) * 100;
}

function sizeScore(size: number | null, fov: number): number {
  if (size === null || fov <= 0) return SB_NEUTRAL;
  return clamp(size / fov, 0, 1) * 100;
}

export function moonPenalty(conditions: SkyConditions, separationDeg: number, weight = 1): number {
  if (conditions.moonAlt <= 0 || conditions.moonPhase < 0.02) return 0;
  const impact = 10 ** (-0.4 * (conditions.moonMag - 22.5));
  const heightFactor = 1 + 0.5 * Math.sin((conditions.moonAlt * Math.PI) / 180);
  const proximity = 1 + 3 * Math.exp(-separationDeg / 20);
  return impact * conditions.moonPhase * heightFactor * proximity * weight;
}

export function moonScore(penalty: number): number {
  return 100 / (1 + penalty);
}

export interface ScoreInput {
  dso: Dso;
  alt: number;
  separation: number;
  conditions: SkyConditions;
  weights: Weights;
  fov: number;
}

export function scoreDso({ dso, alt, separation, conditions, weights, fov }: ScoreInput): ScoredDso {
  const penalty = moonPenalty(conditions, separation);
  const parts = {
    alt: altitudeScore(alt),
    mag: magnitudeScore(dso.mag ?? 14),
    sb: surfaceBrightnessScore(dso.sb),
    size: sizeScore(dso.size, fov),
    moon: moonScore(penalty),
  };
  const total = weights.alt + weights.mag + weights.sb + weights.size + weights.moon;
  const score =
    total > 0
      ? (weights.alt * parts.alt +
          weights.mag * parts.mag +
          weights.sb * parts.sb +
          weights.size * parts.size +
          weights.moon * parts.moon) /
        total
      : 0;

  return {
    dso,
    alt,
    az: 0,
    score,
    moonPenalty: penalty,
    parts,
    rejected: false,
  };
}

function isRejectedStrict(item: ScoredDso, strict: StrictThresholds): boolean {
  if (item.alt < strict.alt) return true;
  if (item.dso.mag !== null && item.dso.mag > strict.mag) return true;
  if (item.moonPenalty > strict.moon) return true;
  return false;
}

function passesFilters(item: ScoredDso, filters: Filters, fov: number): boolean {
  if (filters.onlyMessier && !item.dso.m) return false;
  if (filters.onlyVisible && item.alt <= 0) return false;
  if (filters.types.length && !filters.types.includes(item.dso.type)) return false;
  if (item.alt < filters.minAlt) return false;
  if (item.dso.mag !== null && item.dso.mag > filters.maxMag) return false;
  if (item.dso.sb !== null && item.dso.sb > filters.maxSb) return false;
  if (filters.minSizeRatio > 0) {
    const ratio = item.dso.size === null ? 0 : item.dso.size / fov;
    if (ratio < filters.minSizeRatio) return false;
  }
  if (item.moonPenalty > filters.maxMoon) return false;
  return true;
}

export interface EvaluateOptions {
  date: Date;
  location: ObservingLocation;
  dsos: Dso[];
  settings: Settings;
  filters: Filters;
}

export interface EvaluateResult {
  items: ScoredDso[];
  conditions: SkyConditions;
}

export function evaluateTargets({ date, location, dsos, settings, filters }: EvaluateOptions): EvaluateResult {
  const conditions = skyConditions(date, location);
  const fov = settings.fov;
  const scored: ScoredDso[] = dsos.map((dso) => {
    const { alt, az } = bodyAltAz(date, location, dso.ra, dso.dec);
    const separation = moonSeparation(date, location, dso.ra, dso.dec);
    const item = scoreDso({ dso, alt, separation, conditions, weights: settings.weights, fov });
    item.az = az;
    return item;
  });

  let items = scored.filter((item) => passesFilters(item, filters, fov));

  if (settings.scoreMode === 'strict') {
    items = items.filter((item) => !isRejectedStrict(item, settings.strict));
    items.sort((a, b) => b.alt - a.alt || (a.dso.mag ?? 99) - (b.dso.mag ?? 99));
  } else {
    items.sort((a, b) => b.score - a.score || b.alt - a.alt);
  }

  return { items, conditions };
}

export function isNightTheme(theme: ThemeMode): boolean {
  return theme === 'night';
}
