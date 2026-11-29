import type {
  Constellations,
  Dso,
  Filters,
  ObservingLocation,
  ScoreMode,
  Settings,
  SkyView,
  SolarBody,
  Star,
  ThemeMode,
} from './core/types';
import { Store } from './core/store';
import { DEFAULT_FILTERS, evaluateTargets, isNightTheme } from './core/score';
import { computeNightWindow, todayISO, type NightWindow } from './core/night';
import { bodyAltAz, moonPosition, planets, sunPosition } from './core/astro';
import { compassLabel, degToRad, formatClock } from './core/math';
import { SkyRenderer, type SkyData } from './ui/sky';
import {
  DOME_DEFAULT_ALTITUDE,
  DOME_DEFAULT_AZIMUTH,
  DOME_DEFAULT_FOV,
  type ViewState,
} from './ui/projection';
import { Timeline } from './ui/timeline';
import { DsoList, SolarTable } from './ui/list';
import { LocationDialog } from './ui/location';
import { FilterPanel, SettingsDialog } from './ui/settings';
import { applyTheme, watchSystemTheme } from './ui/theme';

const store = new Store();

async function loadJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

function $<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector}`);
  return element;
}

function setPressed(selector: string, attribute: string, value: string): void {
  document.querySelectorAll<HTMLButtonElement>(selector).forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset[attribute] === value));
  });
}

async function main(): Promise<void> {
  const loading = $('#loading');
  const loadingText = $('#loading-text');

  loadingText.textContent = '載入星表資料…';
  const [stars, dsos, constellations, milkyway] = await Promise.all([
    loadJson<Star[]>('./data/stars.json'),
    loadJson<Dso[]>('./data/dso.json'),
    loadJson<Constellations>('./data/constellations.json'),
    loadJson<number[][]>('./data/milkyway.json'),
  ]);

  const skyData: SkyData = { stars, dsos, constellations, milkyway };

  const state = store.get();
  applyTheme(state.settings.theme);
  watchSystemTheme(() => {
    if (store.get().settings.theme === 'system') applyTheme('system');
  });

  const dateInput = $<HTMLInputElement>('#date-input') as HTMLInputElement;
  dateInput.value = todayISO();

  const renderer = new SkyRenderer($<HTMLCanvasElement>('#sky-canvas') as HTMLCanvasElement);
  renderer.setData(skyData);

  const list = new DsoList({
    table: $<HTMLTableElement>('#dso-table') as HTMLTableElement,
    tbody: $<HTMLTableSectionElement>('#dso-tbody') as HTMLTableSectionElement,
    empty: $('#dso-empty'),
    wrapper: $('#dso-wrapper'),
    status: $('#sort-status'),
    search: $<HTMLInputElement>('#search-input') as HTMLInputElement,
    onSelect: (id) => {
      list.setActive(id);
      centreOnDso(id);
      // On phones the list covers the chart, so close it to reveal the target.
      if (window.matchMedia('(width < 56rem)').matches) setDrawerOpen(false);
    },
    onStatus: () => {},
    photoFor: (id) => dsos.find((item) => item.id === id)?.photo ?? null,
    aliasesFor: (id) => {
      const item = dsos.find((dso) => dso.id === id);
      if (!item) return [];
      return [...item.aliases, ...item.common];
    },
  });

  const solarTable = new SolarTable({
    tbody: $<HTMLTableSectionElement>('#solar-tbody') as HTMLTableSectionElement,
    wrapper: $('#solar-wrapper'),
    readout: $('#solar-caption'),
  });

  const filterPanel = new FilterPanel({
    form: $<HTMLFormElement>('#filters') as HTMLFormElement,
    filters: store.get().filters,
    onChange: (filters) => {
      store.setFilters(filters);
      updateFilterBadge(filters);
      refresh();
    },
  });

  const settingsDialog = new SettingsDialog({
    dialog: $<HTMLDialogElement>('#settings-dialog') as HTMLDialogElement,
    settings: store.get().settings,
    filters: store.get().filters,
    onSettings: (settings) => {
      store.setSettings(settings);
      applyTheme(settings.theme);
      syncModeButtons();
      refresh();
    },
    onFilters: (filters) => {
      store.setFilters(filters);
      filterPanel.setFilters(filters);
      updateFilterBadge(filters);
      refresh();
    },
  });

  const locationDialog = new LocationDialog({
    dialog: $<HTMLDialogElement>('#location-dialog') as HTMLDialogElement,
    location: store.get().location,
    onChange: (location) => {
      store.setLocation(location);
      updateLocationLabel();
      rebuildNight();
      refresh();
    },
  });

  const timeline = new Timeline({
    window: computeNightWindow(dateInput.value, store.get().location),
    slider: $<HTMLInputElement>('#time-slider') as HTMLInputElement,
    band: $<HTMLCanvasElement>('#timeline-band') as HTMLCanvasElement,
    labels: $('#timeline-labels'),
    readout: $<HTMLOutputElement>('#time-readout') as HTMLOutputElement,
    playButton: $('#btn-play') as HTMLButtonElement,
    onTime: () => refresh(),
    onPlayState: (playing) => {
      document.body.classList.toggle('is-playing', playing);
    },
  });

  let nightWindow: NightWindow = computeNightWindow(dateInput.value, store.get().location);
  let viewState: ViewState = {
    kind: 'dome',
    azimuth: DOME_DEFAULT_AZIMUTH,
    altitude: DOME_DEFAULT_ALTITUDE,
    roll: 0,
    fov: DOME_DEFAULT_FOV,
  };
  let highlighted: string | null = null;

  function currentDate(): Date {
    return timeline.currentDate();
  }

  function currentLocation(): ObservingLocation {
    return store.get().location;
  }

  function currentSettings(): Settings {
    return store.get().settings;
  }

  /**
   * Points the current sky view at a target and marks it. The dome turns to
   * face the target's azimuth and tilts to its altitude; the disc moves its
   * centre so the target lands in the middle; the telescope view centres on it.
   */
  function centreOnDso(id: string): void {
    const dso = dsos.find((item) => item.id === id);
    if (!dso) return;
    const { alt, az } = bodyAltAz(currentDate(), currentLocation(), dso.ra, dso.dec);

    if (viewState.kind === 'dome') {
      viewState = {
        ...viewState,
        azimuth: az,
        altitude: Math.max(-10, Math.min(88, alt)),
      };
    } else if (viewState.kind === 'allsky') {
      viewState = centreAllSkyOn(alt, az, viewState);
    }

    highlighted = id;
    updateSky();
  }

  /**
   * Moves the all-sky disc so the given alt/az lands at the centre of the
   * canvas. The disc is a polar projection with the zenith at its centre, so a
   * target at altitude `alt` sits `r` pixels from the disc centre; the offset
   * cancels that distance.
   */
  function centreAllSkyOn(alt: number, az: number, view: ViewState & { kind: 'allsky' }): ViewState {
    const size = renderer.size;
    const radius = (Math.min(size.width, size.height) / 2 - 40) * view.scale;
    const r = radius * (1 - alt / 90);
    const theta = degToRad(az);
    return {
      ...view,
      offsetX: -r * Math.sin(theta),
      offsetY: r * Math.cos(theta),
    };
  }

  function updateLocationLabel(): void {
    const location = currentLocation();
    const label = $('#location-label');
    label.textContent = `${location.name} · ${location.lat.toFixed(2)}, ${location.lon.toFixed(2)}`;
  }

  function updateFilterBadge(filters: Filters): void {
    const badge = $('#filter-count');
    const active =
      (filters.types.length ? 1 : 0) +
      (filters.minAlt !== DEFAULT_FILTERS.minAlt ? 1 : 0) +
      (filters.maxMag !== DEFAULT_FILTERS.maxMag ? 1 : 0) +
      (filters.maxSb !== DEFAULT_FILTERS.maxSb ? 1 : 0) +
      (filters.minSizeRatio !== DEFAULT_FILTERS.minSizeRatio ? 1 : 0) +
      (filters.maxMoon !== DEFAULT_FILTERS.maxMoon ? 1 : 0) +
      (filters.onlyMessier ? 1 : 0) +
      (filters.onlyVisible !== DEFAULT_FILTERS.onlyVisible ? 1 : 0);
    badge.hidden = active === 0;
    badge.textContent = String(active);
  }

  function rebuildNight(): void {
    nightWindow = computeNightWindow(dateInput.value, currentLocation());
    timeline.setWindow(nightWindow);
    timeline.setValue(currentDate());
  }

  function updateSky(): void {
    const date = currentDate();
    const location = currentLocation();
    const settings = currentSettings();
    const solar = buildSolar(date, location);

    renderer.setState({
      date,
      location,
      view: store.get().skyView,
      settings,
      solar,
      highlighted,
      viewState,
    });
    updateStatus();
  }

  /**
   * Keeps the strip above the timeline in sync with the current view: which way
   * the observer is looking, the cursor's own altitude and azimuth, and the
   * selected target.
   */
  function updateStatus(): void {
    if (viewState.kind === 'dome') {
      const az = viewState.azimuth;
      const alt = viewState.altitude;
      $('#status-view').textContent = `${compassLabel(az)} ${alt.toFixed(0)}°`;
      $('#status-azimuth').textContent = `${az.toFixed(0)}° ${compassLabel(az)}`;
      $('#status-altitude').textContent = `${alt.toFixed(0)}°`;
      $('#status-fov').textContent = `${viewState.fov.toFixed(0)}°`;
    } else {
      $('#status-view').textContent = `圓盤 ${viewState.scale.toFixed(1)}×`;
      $('#status-azimuth').textContent = '北 0° 在上';
      $('#status-altitude').textContent = '中心 90°';
      $('#status-fov').textContent = `${viewState.scale.toFixed(1)}×`;
    }

    const target = highlighted ? dsos.find((item) => item.id === highlighted) : null;
    if (target) {
      const { alt, az } = bodyAltAz(currentDate(), currentLocation(), target.ra, target.dec);
      const altitude = alt >= 0 ? `${alt.toFixed(1)}°` : `${alt.toFixed(1)}°（地平線下）`;
      $('#status-target').textContent = `${target.label} ${compassLabel(az)} ${az.toFixed(0)}° ${altitude}`;
    } else {
      $('#status-target').textContent = '—';
    }
  }

  function setCursorReadout(alt: number, az: number): void {
    $('#status-cursor').textContent = `${alt.toFixed(1)}° ${compassLabel(az)} ${az.toFixed(0)}°`;
  }

  function buildSolar(date: Date, location: ObservingLocation): SolarBody[] {
    const bodies: SolarBody[] = [sunPosition(date, location), moonPosition(date, location), ...planets(date, location)];
    return bodies;
  }

  function refresh(): void {
    const date = currentDate();
    const location = currentLocation();
    const settings = currentSettings();
    const filters = store.get().filters;

    const { items, conditions } = evaluateTargets({ date, location, dsos, settings, filters });
    list.setItems(items);
    timeline.setConditions(conditions);

    const solar = buildSolar(date, location);
    solarTable.setBodies(solar, date, conditions.moonPhase);

    const minutes = date.getHours() * 60 + date.getMinutes();
    const visibleCount = items.filter((item) => item.alt > 0).length;
    $('#sky-readout').textContent =
      `${formatClock(minutes)} · 太陽 ${conditions.sunAlt.toFixed(0)}° · 月亮 ${conditions.moonAlt.toFixed(0)}° ` +
      `${compassLabel(conditions.moonAz)} · 可見 ${visibleCount}`;
    $('#list-count').textContent = String(items.length);

    updateSky();
  }

  function syncModeButtons(): void {
    const settings = currentSettings();
    setPressed('[data-score-mode]', 'scoreMode', settings.scoreMode);
    setPressed('[data-theme-mode]', 'themeMode', settings.theme);
    setPressed('[data-sky-view]', 'skyView', store.get().skyView);
    setPressed('[data-list-tab]', 'listTab', store.get().listTab);
    const dsoTab = store.get().listTab === 'dso';
    ($('#dso-wrapper') as HTMLElement).hidden = !dsoTab;
    ($('#solar-wrapper') as HTMLElement).hidden = dsoTab;
  }

  // --- header controls ---
  ($('#btn-location') as HTMLButtonElement).addEventListener('click', () => {
    void locationDialog.open();
  });
  ($('#btn-settings') as HTMLButtonElement).addEventListener('click', () => settingsDialog.open());

  // --- mobile target drawer ---
  // On narrow screens the list panel slides in over the chart. On wide screens
  // the trigger is hidden by CSS and the panel is always visible, so these
  // handlers simply never fire.
  const listPanel = $('#list-panel');
  const drawerScrim = $('#drawer-scrim');
  const targetsToggle = $('#btn-targets') as HTMLButtonElement;

  function setDrawerOpen(open: boolean): void {
    listPanel.classList.toggle('is-open', open);
    drawerScrim.hidden = !open;
    targetsToggle.setAttribute('aria-expanded', String(open));
  }

  targetsToggle.addEventListener('click', () => setDrawerOpen(true));
  ($('#btn-targets-close') as HTMLButtonElement).addEventListener('click', () => setDrawerOpen(false));
  drawerScrim.addEventListener('click', () => setDrawerOpen(false));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && listPanel.classList.contains('is-open')) setDrawerOpen(false);
  });

  dateInput.addEventListener('change', () => {
    if (!dateInput.value) return;
    rebuildNight();
    refresh();
  });

  document.querySelectorAll<HTMLButtonElement>('[data-score-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      const mode = (button.dataset.scoreMode === 'strict' ? 'strict' : 'weighted') as ScoreMode;
      store.setScoreMode(mode);
      syncModeButtons();
      refresh();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-theme-mode]').forEach((button) => {
    button.addEventListener('click', () => {
      const mode = (button.dataset.themeMode ?? 'dark') as ThemeMode;
      store.setTheme(mode);
      applyTheme(mode);
      syncModeButtons();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-sky-view]').forEach((button) => {
    button.addEventListener('click', () => {
      const view = (button.dataset.skyView ?? 'dome') as SkyView;
      store.setSkyView(view);
      resetView(view);
      syncModeButtons();
      updateSky();
    });
  });

  document.querySelectorAll<HTMLButtonElement>('[data-list-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      store.setListTab(button.dataset.listTab === 'solar' ? 'solar' : 'dso');
      syncModeButtons();
    });
  });

  function resetView(view: SkyView): void {
    if (view === 'dome') {
      viewState = {
        kind: 'dome',
        azimuth: DOME_DEFAULT_AZIMUTH,
        altitude: DOME_DEFAULT_ALTITUDE,
        roll: 0,
        fov: DOME_DEFAULT_FOV,
      };
    } else {
      viewState = { kind: 'allsky', scale: 1, offsetX: 0, offsetY: 0 };
    }
  }

  // --- sky interaction ---
  const canvas = $<HTMLCanvasElement>('#sky-canvas') as HTMLCanvasElement;
  let dragging = false;
  let pointerId: number | null = null;
  let last = { x: 0, y: 0 };
  let moved = false;
  let pinchStart = 0;
  let pinchScale = 1;
  const pointers = new Map<number, { x: number; y: number }>();

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    moved = false;
    if (pointers.size === 1) {
      dragging = true;
      pointerId = event.pointerId;
      last = { x: event.clientX, y: event.clientY };
      canvas.classList.add('dragging');
    } else if (pointers.size === 2) {
      pinchStart = pinchDistance();
      pinchScale = viewState.kind === 'allsky' ? viewState.scale : viewState.fov;
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 2) {
      const distance = pinchDistance();
      if (pinchStart > 0) {
        if (viewState.kind === 'allsky') {
          viewState.scale = Math.max(0.6, Math.min(6, (pinchScale * distance) / pinchStart));
        } else {
          viewState.fov = Math.max(20, Math.min(160, (pinchScale * pinchStart) / distance));
        }
        moved = true;
        updateSky();
      }
      return;
    }

    if (!dragging || pointerId !== event.pointerId) return;
    const dx = event.clientX - last.x;
    const dy = event.clientY - last.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
    if (viewState.kind === 'allsky') {
      viewState.offsetX += dx;
      viewState.offsetY += dy;
    } else {
      // Inverted drag: moving the pointer left turns the view left, moving it
      // up looks further up. This matches dragging the ground under your feet
      // rather than the sky overhead.
      const rect = canvas.getBoundingClientRect();
      const degPerPixel = viewState.fov / Math.max(1, rect.height);
      viewState.azimuth = ((viewState.azimuth - dx * degPerPixel) % 360 + 360) % 360;
      viewState.altitude = Math.max(-20, Math.min(90, viewState.altitude + dy * degPerPixel));
    }
    last = { x: event.clientX, y: event.clientY };
    updateSky();
  });

  function endPointer(event: PointerEvent): void {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinchStart = 0;
    if (pointers.size === 0) {
      dragging = false;
      canvas.classList.remove('dragging');
      if (!moved) {
        const rect = canvas.getBoundingClientRect();
        const pick = renderer.pick(event.clientX - rect.left, event.clientY - rect.top);
        if (pick.dso) {
          highlighted = pick.dso.id;
          list.setActive(pick.dso.id);
          updateSky();
        } else if (pick.solar) {
          highlighted = null;
          const tab = document.querySelector<HTMLButtonElement>('[data-list-tab="solar"]');
          tab?.click();
          updateSky();
        }
      }
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('pointerleave', () => {
    $('#status-cursor').textContent = '—';
  });

  canvas.addEventListener('pointermove', (event) => {
    if (dragging) return;
    const rect = canvas.getBoundingClientRect();
    const { alt, az } = renderer.altAzAt(event.clientX - rect.left, event.clientY - rect.top);
    if (!Number.isFinite(alt) || !Number.isFinite(az)) return;
    setCursorReadout(alt, az);
  });

  function pinchDistance(): number {
    const points = [...pointers.values()];
    const [a, b] = points;
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      if (viewState.kind === 'allsky') {
        const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
        viewState.scale = Math.max(0.6, Math.min(6, viewState.scale * factor));
      } else {
        const factor = event.deltaY < 0 ? 1 / 1.12 : 1.12;
        viewState.fov = Math.max(20, Math.min(160, viewState.fov * factor));
      }
      updateSky();
    },
    { passive: false },
  );

  const hint = $('#sky-hint');
  setTimeout(() => hint.classList.add('hidden'), 6000);

  const observer = new ResizeObserver(() => {
    renderer.resize();
    updateSky();
  });
  observer.observe($('#sky-stage'));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) timeline.stop();
  });

  store.subscribe(() => {
    updateLocationLabel();
  });

  updateLocationLabel();
  updateFilterBadge(store.get().filters);
  syncModeButtons();
  resetView(store.get().skyView);
  rebuildNight();
  timeline.setValue(new Date(nightWindow.astronomicalStart.getTime() + 60 * 60000));
  refresh();
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 400);

  // Keyboard: arrows turn the dome or shift the disc.
  canvas.addEventListener('keydown', (event) => {
    if (viewState.kind === 'dome') {
      const step = 6;
      if (event.key === 'ArrowLeft') viewState.azimuth = ((viewState.azimuth + step) % 360 + 360) % 360;
      else if (event.key === 'ArrowRight') viewState.azimuth = ((viewState.azimuth - step) % 360 + 360) % 360;
      else if (event.key === 'ArrowUp') viewState.altitude = Math.max(-20, viewState.altitude - step);
      else if (event.key === 'ArrowDown') viewState.altitude = Math.min(90, viewState.altitude + step);
      else if (event.key === '+' || event.key === '=') viewState.fov = Math.max(20, viewState.fov / 1.15);
      else if (event.key === '-') viewState.fov = Math.min(160, viewState.fov * 1.15);
      else return;
      event.preventDefault();
      updateSky();
      return;
    }
    if (viewState.kind !== 'allsky') return;
    const step = 24;
    if (event.key === 'ArrowLeft') viewState.offsetX += step;
    else if (event.key === 'ArrowRight') viewState.offsetX -= step;
    else if (event.key === 'ArrowUp') viewState.offsetY += step;
    else if (event.key === 'ArrowDown') viewState.offsetY -= step;
    else if (event.key === '+' || event.key === '=') viewState.scale = Math.min(6, viewState.scale * 1.15);
    else if (event.key === '-') viewState.scale = Math.max(0.6, viewState.scale / 1.15);
    else return;
    event.preventDefault();
    updateSky();
  });
  canvas.tabIndex = 0;

  void isNightTheme;
}

main().catch((error: unknown) => {
  console.error(error);
  const loading = document.querySelector<HTMLElement>('#loading');
  if (loading) loading.textContent = `載入失敗：${error instanceof Error ? error.message : String(error)}`;
});
