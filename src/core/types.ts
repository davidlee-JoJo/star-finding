export type DsoType =
  | 'galaxy'
  | 'open-cluster'
  | 'globular-cluster'
  | 'planetary-nebula'
  | 'nebula'
  | 'supernova-remnant';

export interface Dso {
  id: string;
  m: number;
  label: string;
  type: DsoType;
  ra: number;
  dec: number;
  mag: number | null;
  size: number | null;
  sizeMinor: number | null;
  sb: number | null;
  con: string;
  common: string[];
  aliases: string[];
  photo: DsoPhoto | null;
}

export interface DsoPhoto {
  title: string;
  thumb: string;
  local: string;
  page: string;
  license: string;
  artist: string;
}

export interface Star {
  id: number;
  ra: number;
  dec: number;
  mag: number;
  bv: number | null;
}

export interface ConstellationLine {
  code: string;
  name: string;
  segments: [number, number, number, number][];
}

export interface ConstellationLabel {
  code: string;
  ra: number;
  dec: number;
}

export interface ConstellationBorder {
  code: string;
  segment: [number, number, number, number];
}

export interface Constellations {
  lines: ConstellationLine[];
  labels: ConstellationLabel[];
  borders: ConstellationBorder[];
}

export interface ObservingLocation {
  name: string;
  lat: number;
  lon: number;
  height: number;
}

export type ThemeMode = 'dark' | 'night' | 'system';
export type ScoreMode = 'weighted' | 'strict';
export type SkyView = 'dome' | 'allsky';
export type ListTab = 'dso' | 'solar';

export interface Weights {
  alt: number;
  mag: number;
  sb: number;
  size: number;
  moon: number;
}

export interface StrictThresholds {
  alt: number;
  mag: number;
  moon: number;
}

export interface Filters {
  types: DsoType[];
  minAlt: number;
  maxMag: number;
  maxSb: number;
  minSizeRatio: number;
  maxMoon: number;
  onlyMessier: boolean;
  onlyVisible: boolean;
}

export interface Layers {
  constellations: boolean;
  milkyway: boolean;
  planets: boolean;
  dso: boolean;
  labels: boolean;
  grid: boolean;
}

export interface Settings {
  weights: Weights;
  strict: StrictThresholds;
  fov: number;
  layers: Layers;
  theme: ThemeMode;
  scoreMode: ScoreMode;
}

export interface SkyConditions {
  moonAlt: number;
  moonAz: number;
  moonRa: number;
  moonDec: number;
  moonPhase: number;
  moonMag: number;
  sunAlt: number;
}

export interface ScoredDso {
  dso: Dso;
  alt: number;
  az: number;
  score: number;
  moonPenalty: number;
  parts: {
    alt: number;
    mag: number;
    sb: number;
    size: number;
    moon: number;
  };
  rejected: boolean;
}

export interface SolarBody {
  key: string;
  name: string;
  symbol: string;
  ra: number;
  dec: number;
  alt: number;
  az: number;
  mag: number;
  diameter: number;
  phase: number;
  ringTilt: number | null;
}
