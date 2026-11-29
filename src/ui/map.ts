import type { ObservingLocation } from '../core/types';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const EARTH_RADIUS_KM = 6371;

export function haversine(a: ObservingLocation, b: { lat: number; lon: number }): number {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatCoordinate(lat: number, lon: number): string {
  const latLabel = `${Math.abs(lat).toFixed(3)}°${lat >= 0 ? 'N' : 'S'}`;
  const lonLabel = `${Math.abs(lon).toFixed(3)}°${lon >= 0 ? 'E' : 'W'}`;
  return `${latLabel} ${lonLabel}`;
}

interface LeafletOptions {
  container: HTMLElement;
  location: ObservingLocation;
  onPick: (lat: number, lon: number) => void;
}

export class LeafletMap {
  private map: L.Map;
  private marker: L.CircleMarker;
  private onPick: (lat: number, lon: number) => void;

  constructor({ container, location, onPick }: LeafletOptions) {
    this.onPick = onPick;
    this.map = L.map(container, {
      center: [location.lat, location.lon],
      zoom: 9,
      zoomControl: false,
      worldCopyJump: true,
      attributionControl: true,
      preferCanvas: true,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(this.map);
    this.marker = L.circleMarker([location.lat, location.lon], {
      radius: 8,
      color: '#0b0f19',
      weight: 3,
      fillColor: '#ffd479',
      fillOpacity: 1,
    }).addTo(this.map);
    this.map.on('click', (event: L.LeafletMouseEvent) => {
      const { lat, lng } = event.latlng;
      this.marker.setLatLng([lat, lng]);
      this.onPick(lat, lng);
    });
    requestAnimationFrame(() => this.map.invalidateSize());
  }

  setLocation(lat: number, lon: number): void {
    this.marker.setLatLng([lat, lon]);
    this.map.setView([lat, lon], Math.max(this.map.getZoom(), 8));
  }

  zoomIn(): void {
    this.map.zoomIn(1);
  }

  zoomOut(): void {
    this.map.zoomOut(1);
  }

  reset(): void {
    const center = this.marker.getLatLng();
    this.map.setView(center, 9);
  }

  destroy(): void {
    this.map.remove();
  }
}

export interface MapControllerOptions {
  leafletHost: HTMLElement;
  credit: HTMLElement;
  location: ObservingLocation;
  onPick: (lat: number, lon: number) => void;
}

export class MapControllerImpl {
  private options: MapControllerOptions;
  private leaflet: LeafletMap | null = null;

  constructor(options: MapControllerOptions) {
    this.options = options;
  }

  /** Creates the map on first use so the tile layer is not fetched until the dialog opens. */
  mount(): void {
    if (this.leaflet) return;
    const { leafletHost, credit, location, onPick } = this.options;
    this.leaflet = new LeafletMap({ container: leafletHost, location, onPick });
    credit.textContent = '© OpenStreetMap contributors';
    const controls = leafletHost.parentElement?.querySelector<HTMLElement>('#map-controls');
    if (controls) controls.hidden = false;
  }

  setLocation(lat: number, lon: number): void {
    this.leaflet?.setLocation(lat, lon);
  }

  zoom(direction: 'in' | 'out' | 'reset'): void {
    if (!this.leaflet) return;
    if (direction === 'in') this.leaflet.zoomIn();
    else if (direction === 'out') this.leaflet.zoomOut();
    else this.leaflet.reset();
  }

  destroy(): void {
    this.leaflet?.destroy();
    this.leaflet = null;
  }
}
