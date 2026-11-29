import type { MapMode, ObservingLocation } from '../core/types';
import type { WorldMap } from '../core/types';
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

const SVG_NS = 'http://www.w3.org/2000/svg';

interface SvgMapOptions {
  container: SVGSVGElement;
  world: WorldMap;
  onPick: (lat: number, lon: number) => void;
}

export class SvgWorldMap {
  private svg: SVGSVGElement;
  private world: WorldMap;
  private onPick: (lat: number, lon: number) => void;
  private marker: SVGCircleElement;
  private zoom = 1;
  private centerX = 180;
  private centerY = 90;
  private dragging = false;
  private moved = false;
  private lastPoint = { x: 0, y: 0 };
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDistance = 0;
  private pinchZoom = 1;

  constructor({ container, world, onPick }: SvgMapOptions) {
    this.svg = container;
    this.world = world;
    this.onPick = onPick;
    this.marker = document.createElementNS(SVG_NS, 'circle') as SVGCircleElement;
    this.marker.setAttribute('class', 'marker');
    this.marker.setAttribute('r', '2.6');
    this.marker.setAttribute('visibility', 'hidden');
    this.build();
    this.bindEvents();
  }

  private build(): void {
    this.svg.replaceChildren();
    const graticule = document.createElementNS(SVG_NS, 'g');
    graticule.setAttribute('class', 'graticule');
    for (let lon = -180; lon <= 180; lon += 30) {
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', String(lon + 180));
      line.setAttribute('x2', String(lon + 180));
      line.setAttribute('y1', '0');
      line.setAttribute('y2', '180');
      graticule.appendChild(line);
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      const line = document.createElementNS(SVG_NS, 'line');
      line.setAttribute('x1', '0');
      line.setAttribute('x2', '360');
      line.setAttribute('y1', String(90 - lat));
      line.setAttribute('y2', String(90 - lat));
      graticule.appendChild(line);
    }
    this.svg.appendChild(graticule);

    const landGroup = document.createElementNS(SVG_NS, 'g');
    for (const ring of this.world.polygons) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('class', 'land');
      path.setAttribute('d', this.ringToPath(ring));
      landGroup.appendChild(path);
    }
    this.svg.appendChild(landGroup);

    const borderGroup = document.createElementNS(SVG_NS, 'g');
    for (const line of this.world.lines) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('class', 'border');
      path.setAttribute('d', this.lineToPath(line));
      borderGroup.appendChild(path);
    }
    this.svg.appendChild(borderGroup);
    this.svg.appendChild(this.marker);
    this.applyTransform();
  }

  private ringToPath(flat: number[]): string {
    let path = '';
    for (let i = 0; i < flat.length; i += 2) {
      const x = (flat[i] ?? 0) + 180;
      const y = 90 - (flat[i + 1] ?? 0);
      path += `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
    }
    return `${path}Z`;
  }

  private lineToPath(flat: number[]): string {
    let path = '';
    for (let i = 0; i < flat.length; i += 2) {
      const x = (flat[i] ?? 0) + 180;
      const y = 90 - (flat[i + 1] ?? 0);
      path += `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
    }
    return path;
  }

  private applyTransform(): void {
    const scale = this.zoom;
    const tx = 180 - this.centerX * scale;
    const ty = 90 - this.centerY * scale;
    this.svg.setAttribute('viewBox', `${tx} ${ty} ${360 / scale} ${180 / scale}`);
  }

  setMarker(lat: number, lon: number): void {
    this.marker.setAttribute('cx', String(lon + 180));
    this.marker.setAttribute('cy', String(90 - lat));
    this.marker.setAttribute('visibility', 'visible');
  }

  zoomBy(direction: 'in' | 'out' | 'reset'): void {
    if (direction === 'reset') {
      this.zoom = 1;
      this.centerX = 180;
      this.centerY = 90;
    } else {
      const factor = direction === 'in' ? 1.6 : 1 / 1.6;
      this.zoom = Math.max(1, Math.min(12, this.zoom * factor));
      const markerX = Number(this.marker.getAttribute('cx') ?? 180);
      const markerY = Number(this.marker.getAttribute('cy') ?? 90);
      if (this.zoom > 1) {
        this.centerX = markerX;
        this.centerY = markerY;
      }
    }
    this.clampCenter();
    this.applyTransform();
  }

  private toMapPoint(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.svg.getBoundingClientRect();
    const vb = this.svg.viewBox.baseVal;
    const x = vb.x + ((clientX - rect.left) / rect.width) * vb.width;
    const y = vb.y + ((clientY - rect.top) / rect.height) * vb.height;
    return { x, y };
  }

  private pointToLatLon(point: { x: number; y: number }): { lat: number; lon: number } {
    const lon = Math.max(-180, Math.min(180, point.x - 180));
    const lat = Math.max(-89.5, Math.min(89.5, 90 - point.y));
    return { lat, lon };
  }

  private bindEvents(): void {
    this.svg.addEventListener('pointerdown', (event) => {
      this.svg.setPointerCapture(event.pointerId);
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.moved = false;
      if (this.pointers.size === 1) {
        this.dragging = true;
        this.lastPoint = { x: event.clientX, y: event.clientY };
      } else if (this.pointers.size === 2) {
        this.pinchDistance = this.distance();
        this.pinchZoom = this.zoom;
      }
    });

    this.svg.addEventListener('pointermove', (event) => {
      if (!this.pointers.has(event.pointerId)) return;
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

      if (this.pointers.size === 2) {
        const distance = this.distance();
        if (this.pinchDistance > 0) {
            const zoom = Math.max(1, Math.min(8, (this.pinchZoom * distance) / this.pinchDistance));
          if (zoom !== this.zoom) {
            this.zoom = zoom;
            this.moved = true;
            this.applyTransform();
          }
        }
        return;
      }

      if (!this.dragging) return;
      const dx = event.clientX - this.lastPoint.x;
      const dy = event.clientY - this.lastPoint.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.moved = true;
      const rect = this.svg.getBoundingClientRect();
      const vb = this.svg.viewBox.baseVal;
      this.centerX -= (dx / rect.width) * vb.width;
      this.centerY -= (dy / rect.height) * vb.height;
      this.centerX = Math.max(0, Math.min(360, this.centerX));
      this.centerY = Math.max(0, Math.min(180, this.centerY));
      this.lastPoint = { x: event.clientX, y: event.clientY };
      this.applyTransform();
    });

    const release = (event: PointerEvent) => {
      this.pointers.delete(event.pointerId);
      if (this.pointers.size < 2) this.pinchDistance = 0;
      if (this.pointers.size === 0) {
        this.dragging = false;
        if (!this.moved) {
          const point = this.toMapPoint(event.clientX, event.clientY);
          const { lat, lon } = this.pointToLatLon(point);
          this.setMarker(lat, lon);
          this.onPick(lat, lon);
        }
      }
    };
    this.svg.addEventListener('pointerup', release);
    this.svg.addEventListener('pointercancel', release);

    this.svg.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const rect = this.svg.getBoundingClientRect();
        const vb = this.svg.viewBox.baseVal;
        const before = {
          x: vb.x + ((event.clientX - rect.left) / rect.width) * vb.width,
          y: vb.y + ((event.clientY - rect.top) / rect.height) * vb.height,
        };
        const factor = event.deltaY < 0 ? 1.18 : 1 / 1.18;
        const zoom = Math.max(1, Math.min(8, this.zoom * factor));
        if (zoom === this.zoom) return;
        const anchor = { lat: 90 - before.y, lon: before.x - 180 };
        this.zoom = zoom;
        this.centerX = anchor.lon + 180 - ((event.clientX - rect.left) / rect.width) * (360 / zoom) + (360 / zoom) / 2;
        this.centerY = 90 - anchor.lat + ((event.clientY - rect.top) / rect.height) * (180 / zoom) - 180 / zoom / 2;
        this.clampCenter();
        this.applyTransform();
      },
      { passive: false },
    );

    this.svg.addEventListener('keydown', (event) => {
      const step = 2 / this.zoom;
      if (event.key === 'ArrowLeft') this.centerX -= step;
      else if (event.key === 'ArrowRight') this.centerX += step;
      else if (event.key === 'ArrowUp') this.centerY -= step;
      else if (event.key === 'ArrowDown') this.centerY += step;
      else if (event.key === '+' || event.key === '=') this.zoom = Math.min(8, this.zoom * 1.2);
      else if (event.key === '-') this.zoom = Math.max(1, this.zoom / 1.2);
      else return;
      event.preventDefault();
      this.clampCenter();
      this.applyTransform();
    });
  }

  private clampCenter(): void {
    const halfW = 360 / this.zoom / 2;
    const halfH = 180 / this.zoom / 2;
    this.centerX = Math.max(halfW, Math.min(360 - halfW, this.centerX));
    this.centerY = Math.max(halfH, Math.min(180 - halfH, this.centerY));
  }

  private distance(): number {
    const points = [...this.pointers.values()];
    const [a, b] = points;
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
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

export interface MapController {
  setMode(mode: MapMode): Promise<void>;
  setLocation(lat: number, lon: number): void;
  zoom(direction: 'in' | 'out' | 'reset'): void;
  destroy(): void;
}

export interface MapControllerOptions {
  svgHost: SVGSVGElement;
  leafletHost: HTMLElement;
  credit: HTMLElement;
  world: WorldMap;
  location: ObservingLocation;
  onPick: (lat: number, lon: number) => void;
}

export class MapControllerImpl implements MapController {
  private options: MapControllerOptions;
  private svgMap: SvgWorldMap;
  private leaflet: LeafletMap | null = null;
  private mode: MapMode = 'leaflet';

  constructor(options: MapControllerOptions) {
    this.options = options;
    this.svgMap = new SvgWorldMap({
      container: options.svgHost,
      world: options.world,
      onPick: options.onPick,
    });
    this.svgMap.setMarker(options.location.lat, options.location.lon);
    options.svgHost.style.display = 'none';
  }

  async setMode(mode: MapMode): Promise<void> {
    this.mode = mode;
    const { svgHost, leafletHost, credit, location, onPick } = this.options;

    if (mode === 'leaflet') {
      svgHost.style.display = 'none';
      leafletHost.hidden = false;
      if (!this.leaflet) {
        this.leaflet = new LeafletMap({ container: leafletHost, location, onPick });
      }
      credit.textContent = '© OpenStreetMap contributors';
    } else {
      if (this.leaflet) {
        this.leaflet.destroy();
        this.leaflet = null;
      }
      leafletHost.hidden = true;
      svgHost.style.display = '';
      credit.textContent = 'Natural Earth 資料（公眾領域）';
      this.svgMap.setMarker(location.lat, location.lon);
    }
    const controls = this.options.leafletHost.parentElement?.querySelector<HTMLElement>('#map-controls');
    if (controls) controls.hidden = false;
  }

  setLocation(lat: number, lon: number): void {
    this.svgMap.setMarker(lat, lon);
    this.leaflet?.setLocation(lat, lon);
  }

  zoom(direction: 'in' | 'out' | 'reset'): void {
    if (this.mode === 'leaflet' && this.leaflet) {
      if (direction === 'in') this.leaflet.zoomIn();
      else if (direction === 'out') this.leaflet.zoomOut();
      else this.leaflet.reset();
      return;
    }
    this.svgMap.zoomBy(direction);
  }

  destroy(): void {
    this.leaflet?.destroy();
    this.leaflet = null;
  }
}
