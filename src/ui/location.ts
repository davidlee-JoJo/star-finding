import type { Dso, ObservingLocation, WorldMap } from '../core/types';
import type { MapController } from './map';
import { formatCoordinate, MapControllerImpl } from './map';

export interface LocationDialogOptions {
  dialog: HTMLDialogElement;
  world: WorldMap;
  location: ObservingLocation;
  onChange: (location: ObservingLocation) => void;
  onMapMode: (mode: 'svg' | 'leaflet') => void;
  initialMode: 'svg' | 'leaflet';
}

export class LocationDialog {
  private options: LocationDialogOptions;
  private controller: MapController | null = null;
  private draft: ObservingLocation;
  private mode: 'svg' | 'leaflet';
  private mapHost!: SVGSVGElement;
  private leafletHost!: HTMLElement;
  private credit!: HTMLElement;
  private latInput!: HTMLInputElement;
  private lonInput!: HTMLInputElement;
  private heightInput!: HTMLInputElement;
  private placeInput!: HTMLInputElement;
  private geoStatus!: HTMLElement;

  constructor(options: LocationDialogOptions) {
    this.options = options;
    this.draft = { ...options.location };
    this.mode = options.initialMode;
    this.query();
    this.bind();
  }

  private query(): void {
    const root = this.options.dialog;
    this.mapHost = root.querySelector<SVGSVGElement>('#world-map')!;
    this.leafletHost = root.querySelector<HTMLElement>('#leaflet-host')!;
    this.credit = root.querySelector<HTMLElement>('#map-credit')!;
    this.latInput = root.querySelector<HTMLInputElement>('#in-lat')!;
    this.lonInput = root.querySelector<HTMLInputElement>('#in-lon')!;
    this.heightInput = root.querySelector<HTMLInputElement>('#in-height')!;
    this.placeInput = root.querySelector<HTMLInputElement>('#in-place')!;
    this.geoStatus = root.querySelector<HTMLElement>('#geo-status')!;
  }

  private syncInputs(): void {
    this.latInput.value = this.draft.lat.toFixed(4);
    this.lonInput.value = this.draft.lon.toFixed(4);
    this.heightInput.value = String(Math.round(this.draft.height));
    this.placeInput.value = this.draft.name;
  }

  private bind(): void {
    const root = this.options.dialog;

    root.querySelector('#btn-geolocate')?.addEventListener('click', () => this.geolocate());
    root.querySelector('#btn-apply-location')?.addEventListener('click', () => this.apply());

    for (const input of [this.latInput, this.lonInput, this.heightInput]) {
      input.addEventListener('change', () => this.readInputs());
    }

    root.querySelectorAll<HTMLButtonElement>('[data-map-zoom]').forEach((button) => {
      button.addEventListener('click', () => {
        const direction = button.dataset.mapZoom;
        if (direction === 'in' || direction === 'out' || direction === 'reset') {
          this.controller?.zoom(direction);
        }
      });
    });

    root.querySelectorAll<HTMLButtonElement>('[data-map-mode]').forEach((button) => {
      button.addEventListener('click', async () => {
        const mode = button.dataset.mapMode === 'leaflet' ? 'leaflet' : 'svg';
        if (mode === this.mode) return;
        this.mode = mode;
        this.syncModeButtons();
        this.options.onMapMode(mode);
        await this.controller?.setMode(mode);
        this.controller?.setLocation(this.draft.lat, this.draft.lon);
      });
    });

    root.addEventListener('close', () => {
      if (root.returnValue === 'cancel') return;
    });

    this.syncModeButtons();
  }

  private syncModeButtons(): void {
    this.options.dialog.querySelectorAll<HTMLButtonElement>('[data-map-mode]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.mapMode === this.mode));
    });
  }

  private readInputs(): void {
    const lat = Number(this.latInput.value);
    const lon = Number(this.lonInput.value);
    const height = Number(this.heightInput.value);
    this.draft = {
      name: this.placeInput.value.trim() || '自訂地點',
      lat: Number.isFinite(lat) ? Math.max(-90, Math.min(90, lat)) : this.draft.lat,
      lon: Number.isFinite(lon) ? Math.max(-180, Math.min(180, lon)) : this.draft.lon,
      height: Number.isFinite(height) ? Math.max(0, Math.min(6000, height)) : this.draft.height,
    };
    this.controller?.setLocation(this.draft.lat, this.draft.lon);
  }

  private apply(): void {
    this.readInputs();
    this.options.onChange({ ...this.draft });
    this.options.dialog.close('apply');
  }

  private geolocate(): void {
    if (!('geolocation' in navigator)) {
      this.geoStatus.textContent = '此瀏覽器不支援定位。';
      return;
    }
    if (!window.isSecureContext) {
      this.geoStatus.textContent = '定位需要 HTTPS 或 localhost。';
      return;
    }
    this.geoStatus.textContent = '正在取得位置…';
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, altitude } = position.coords;
        this.draft = {
          name: '目前位置',
          lat: Number(latitude.toFixed(4)),
          lon: Number(longitude.toFixed(4)),
          height: altitude !== null ? Math.max(0, Math.round(altitude)) : 0,
        };
        this.syncInputs();
        this.controller?.setLocation(this.draft.lat, this.draft.lon);
        this.geoStatus.textContent = `已取得 ${formatCoordinate(this.draft.lat, this.draft.lon)}`;
      },
      (error) => {
        const message =
          error.code === error.PERMISSION_DENIED
            ? '已拒絕定位權限。可改用地圖點選。'
            : error.code === error.POSITION_UNAVAILABLE
              ? '無法取得位置，請確認網路或 GPS。'
              : '定位逾時，請稍後再試。';
        this.geoStatus.textContent = message;
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    );
  }

  async open(): Promise<void> {
    this.draft = { ...this.options.location };
    this.syncInputs();
    this.geoStatus.textContent = '';
    this.syncModeButtons();

    if (!this.controller) {
      this.controller = new MapControllerImpl({
        svgHost: this.mapHost,
        leafletHost: this.leafletHost,
        credit: this.credit,
        world: this.options.world,
        location: this.draft,
        onPick: (lat, lon) => {
          this.draft = {
            ...this.draft,
            lat: Number(lat.toFixed(4)),
            lon: Number(lon.toFixed(4)),
            name: this.placeInput.value.trim() || '地圖選點',
          };
          this.syncInputs();
        },
      });
      await this.controller.setMode(this.mode);
    }

    this.options.dialog.showModal();
    this.controller.setLocation(this.draft.lat, this.draft.lon);
  }
}

export type { Dso };
