import type {
  Filters,
  Layers,
  ListTab,
  MapMode,
  ObservingLocation,
  ScoreMode,
  Settings,
  SkyView,
  ThemeMode,
  Weights,
} from './types';
import {
  DEFAULT_FILTERS,
  DEFAULT_LAYERS,
  DEFAULT_SETTINGS,
  DEFAULT_STRICT,
  DEFAULT_WEIGHTS,
} from './score';

const STORAGE_KEY = 'star-finding/v1';

export interface PersistedState {
  location: ObservingLocation;
  settings: Settings;
  filters: Filters;
  skyView: SkyView;
  mapMode: MapMode;
  listTab: ListTab;
}

const DEFAULT_LOCATION: ObservingLocation = {
  name: '台北',
  lat: 25.033,
  lon: 121.5654,
  height: 10,
};

type Listener = (state: PersistedState) => void;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sanitizeWeights(raw: Partial<Weights> | undefined): Weights {
  const merged = { ...DEFAULT_WEIGHTS, ...(raw ?? {}) };
  return {
    alt: Number.isFinite(merged.alt) ? merged.alt : DEFAULT_WEIGHTS.alt,
    mag: Number.isFinite(merged.mag) ? merged.mag : DEFAULT_WEIGHTS.mag,
    sb: Number.isFinite(merged.sb) ? merged.sb : DEFAULT_WEIGHTS.sb,
    size: Number.isFinite(merged.size) ? merged.size : DEFAULT_WEIGHTS.size,
    moon: Number.isFinite(merged.moon) ? merged.moon : DEFAULT_WEIGHTS.moon,
  };
}

function sanitizeSettings(raw: Partial<Settings> | undefined): Settings {
  const layers: Partial<Layers> = raw?.layers ?? {};
  return {
    weights: sanitizeWeights(raw?.weights),
    strict: { ...DEFAULT_STRICT, ...(raw?.strict ?? {}) },
    fov: Number.isFinite(raw?.fov) ? Number(raw?.fov) : DEFAULT_SETTINGS.fov,
    layers: { ...DEFAULT_LAYERS, ...layers },
    theme: raw?.theme === 'night' || raw?.theme === 'system' ? raw.theme : 'dark',
    scoreMode: raw?.scoreMode === 'strict' ? 'strict' : 'weighted',
  };
}

function sanitizeFilters(raw: Partial<Filters> | undefined): Filters {
  const merged = { ...DEFAULT_FILTERS, ...(raw ?? {}) };
  return {
    ...merged,
    types: Array.isArray(merged.types) ? merged.types : [],
  };
}

function sanitizeLocation(raw: Partial<ObservingLocation> | undefined): ObservingLocation {
  const lat = Number(raw?.lat);
  const lon = Number(raw?.lon);
  return {
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 60) : '自訂地點',
    lat: Number.isFinite(lat) ? Math.max(-90, Math.min(90, lat)) : DEFAULT_LOCATION.lat,
    lon: Number.isFinite(lon) ? Math.max(-180, Math.min(180, lon)) : DEFAULT_LOCATION.lon,
    height: Number.isFinite(Number(raw?.height)) ? Math.max(0, Math.min(6000, Number(raw?.height))) : 0,
  };
}

function load(): PersistedState {
  const base: PersistedState = {
    location: clone(DEFAULT_LOCATION),
    settings: clone(DEFAULT_SETTINGS),
    filters: clone(DEFAULT_FILTERS),
    skyView: 'dome',
    mapMode: 'leaflet',
    listTab: 'dso',
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      location: sanitizeLocation(parsed.location),
      settings: sanitizeSettings(parsed.settings),
      filters: sanitizeFilters(parsed.filters),
      skyView: parsed.skyView === 'allsky' || parsed.skyView === 'window' ? parsed.skyView : 'dome',
      mapMode: parsed.mapMode === 'svg' ? 'svg' : 'leaflet',
      listTab: parsed.listTab === 'solar' ? 'solar' : 'dso',
    };
  } catch {
    return base;
  }
}

export class Store {
  private state: PersistedState;
  private listeners = new Set<Listener>();

  constructor() {
    this.state = load();
  }

  get(): PersistedState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  update(patch: Partial<PersistedState>): void {
    this.state = {
      ...this.state,
      ...patch,
      location: patch.location ? sanitizeLocation(patch.location) : this.state.location,
      settings: patch.settings ? sanitizeSettings(patch.settings) : this.state.settings,
      filters: patch.filters ? sanitizeFilters(patch.filters) : this.state.filters,
    };
    this.persist();
    for (const listener of this.listeners) listener(this.state);
  }

  setLocation(location: ObservingLocation): void {
    this.update({ location });
  }

  setSettings(settings: Settings): void {
    this.update({ settings });
  }

  setTheme(theme: ThemeMode): void {
    this.update({ settings: { ...this.state.settings, theme } });
  }

  setScoreMode(mode: ScoreMode): void {
    this.update({ settings: { ...this.state.settings, scoreMode: mode } });
  }

  setSkyView(view: SkyView): void {
    this.update({ skyView: view });
  }

  setMapMode(mode: MapMode): void {
    this.update({ mapMode: mode });
  }

  setListTab(tab: ListTab): void {
    this.update({ listTab: tab });
  }

  setFilters(filters: Filters): void {
    this.update({ filters });
  }

  resetSettings(): void {
    this.update({ settings: clone(DEFAULT_SETTINGS) });
  }

  resetFilters(): void {
    this.update({ filters: clone(DEFAULT_FILTERS) });
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Storage can be unavailable (private mode, quota). The app keeps working in memory.
    }
  }
}
