import type { Constellations, Dso, ObservingLocation, Settings, SkyView, SolarBody, Star } from '../core/types';
import type { DomeProjected, DomeView, RenderContext, ViewState } from './projection';
import { project, allSkyProject, domeProject } from './projection';
import { unproject as unprojectAt } from './projection';
import { compassLabel, degToRad } from '../core/math';

export interface SkyData {
  stars: Star[];
  dsos: Dso[];
  constellations: Constellations;
  milkyway: number[][];
}

export interface SkyState {
  date: Date;
  location: ObservingLocation;
  view: SkyView;
  settings: Settings;
  solar: SolarBody[];
  highlighted: string | null;
  viewState: ViewState;
}

export interface PickResult {
  dso?: Dso;
  solar?: SolarBody;
}

const TYPE_COLORS: Record<string, string> = {
  galaxy: '#ffd479',
  'open-cluster': '#8ce99a',
  'globular-cluster': '#ffb38a',
  nebula: '#ff9ec7',
  'planetary-nebula': '#9fd8ff',
  'supernova-remnant': '#d8a2ff',
};

const TYPE_SHAPES: Record<string, 'circle' | 'diamond' | 'square' | 'triangle'> = {
  galaxy: 'circle',
  'open-cluster': 'square',
  'globular-cluster': 'diamond',
  nebula: 'circle',
  'planetary-nebula': 'diamond',
  'supernova-remnant': 'triangle',
};

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  shape: 'circle' | 'diamond' | 'square' | 'triangle',
  x: number,
  y: number,
  size: number,
): void {
  ctx.beginPath();
  switch (shape) {
    case 'circle':
      ctx.arc(x, y, size, 0, Math.PI * 2);
      break;
    case 'square':
      ctx.rect(x - size * 0.85, y - size * 0.85, size * 1.7, size * 1.7);
      break;
    case 'diamond':
      ctx.moveTo(x, y - size * 1.2);
      ctx.lineTo(x + size * 1.2, y);
      ctx.lineTo(x, y + size * 1.2);
      ctx.lineTo(x - size * 1.2, y);
      ctx.closePath();
      break;
    case 'triangle':
      ctx.moveTo(x, y - size * 1.25);
      ctx.lineTo(x + size * 1.1, y + size * 0.8);
      ctx.lineTo(x - size * 1.1, y + size * 0.8);
      ctx.closePath();
      break;
  }
}

export class SkyRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private data: SkyData | null = null;
  private state: SkyState | null = null;
  private raf = 0;
  private dirty = true;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private pickables: { dso?: Dso; solar?: SolarBody; x: number; y: number; radius: number }[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context unavailable');
    this.ctx = context;
    this.resize();
  }

  setData(data: SkyData): void {
    this.data = data;
    this.invalidate();
  }

  setState(state: SkyState): void {
    this.state = state;
    this.invalidate();
  }

  invalidate(): void {
    this.dirty = true;
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.dirty) {
        this.dirty = false;
        this.render();
      }
    });
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, Math.round(rect.width));
    this.height = Math.max(1, Math.round(rect.height));
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.invalidate();
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  pick(x: number, y: number): PickResult {
    let best: PickResult = {};
    let bestDistance = 18;
    for (const item of this.pickables) {
      const distance = Math.hypot(item.x - x, item.y - y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { dso: item.dso, solar: item.solar };
      }
    }
    return best;
  }

  /** Returns the alt/az the cursor points at, used for dragging in the dome view. */
  altAzAt(x: number, y: number): { alt: number; az: number } {
    const state = this.state;
    if (!state) return { alt: 0, az: 0 };
    return unprojectAt(x, y, state.viewState, this.width, this.height);
  }

  private render(): void {
    const state = this.state;
    const data = this.data;
    if (!state || !data) return;
    const { ctx, width, height, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    this.pickables = [];

    const context: RenderContext = {
      width,
      height,
      dpr,
      date: state.date,
      location: state.location,
      lst: 0,
    };
    context.lst = this.sidereal(state.date);

    if (state.view === 'allsky') {
      this.drawAllSky(context, state, data);
    } else if (state.view === 'dome') {
      this.drawDome(context, state, data);
    } else {
      this.drawWindow(context, state, data);
    }
  }

  private sidereal(date: Date): number {
    const jd = date.getTime() / 86400000 + 2440587.5;
    const t = (jd - 2451545) / 36525;
    let gmst = 280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * t * t - (t * t * t) / 38710000;
    gmst = ((gmst % 360) + 360) % 360;
    const lon = this.state?.location.lon ?? 0;
    return (((gmst + lon) / 15) % 24 + 24) % 24;
  }

  private horizonRadius(view: ViewState): number {
    if (view.kind === 'allsky') return (Math.min(this.width, this.height) / 2 - 12) * view.scale;
    return 0;
  }

  private drawAllSky(context: RenderContext, state: SkyState, data: SkyData): void {
    const view = state.viewState;
    if (view.kind !== 'allsky') return;
    const { ctx, width, height } = this;
    const skyBg = cssVar('--sky-bg', '#060911');
    const starColor = cssVar('--sky-star', '#dbe7ff');
    const lineColor = cssVar('--sky-line', '#2f4a78');
    const labelColor = cssVar('--sky-label', '#8fa8d6');

    ctx.fillStyle = skyBg;
    ctx.fillRect(0, 0, width, height);

    const radius = this.horizonRadius(view);
    const cx = width / 2 + view.offsetX;
    const cy = height / 2 + view.offsetY;

    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    gradient.addColorStop(0, 'rgba(30, 44, 78, 0.55)');
    gradient.addColorStop(1, 'rgba(10, 16, 30, 0.9)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    if (state.settings.layers.milkyway) this.drawMilkyWay(context, data, view);
    if (state.settings.layers.constellations) this.drawConstellations(context, state, data, view, lineColor, labelColor);
    this.drawStars(context, data, view, starColor);
    if (state.settings.layers.planets) this.drawSolar(context, state, view);
    if (state.settings.layers.dso) this.drawDsos(context, state, data, view);
    if (state.settings.layers.grid) this.drawAllSkyGrid(view, lineColor, labelColor);

    ctx.restore();

    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    this.drawCompass(cx, cy, radius, labelColor);
  }

  private drawDome(context: RenderContext, state: SkyState, data: SkyData): void {
    const view = state.viewState;
    if (view.kind !== 'dome') return;
    const { ctx, width, height } = this;
    const skyBg = cssVar('--sky-bg', '#060911');
    const starColor = cssVar('--sky-star', '#dbe7ff');
    const lineColor = cssVar('--sky-line', '#2f4a78');
    const labelColor = cssVar('--sky-label', '#8fa8d6');
    const groundColor = cssVar('--bg-sunken', '#05070d');

    ctx.fillStyle = skyBg;
    ctx.fillRect(0, 0, width, height);

    // Ground plane: the horizon ring projected through the same camera.
    const horizonRing: DomeProjected[] = [];
    for (let az = 0; az < 360; az += 3) {
      horizonRing.push(domeProject(0, az, view, width, height));
    }
    ctx.beginPath();
    horizonRing.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.closePath();
    ctx.fillStyle = groundColor;
    ctx.fill();

    // Sky hemisphere gradient from horizon haze to a dark zenith.
    const zenith = domeProject(90, 0, view, width, height);
    const gradient = ctx.createRadialGradient(
      zenith.x,
      zenith.y,
      0,
      zenith.x,
      zenith.y,
      Math.max(width, height) * 0.95,
    );
    gradient.addColorStop(0, 'rgba(26, 38, 68, 0.92)');
    gradient.addColorStop(0.55, 'rgba(14, 21, 38, 0.85)');
    gradient.addColorStop(1, 'rgba(8, 12, 22, 0.2)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    horizonRing.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.closePath();
    ctx.fill();

    // Everything above the horizon is clipped to the dome silhouette.
    ctx.save();
    ctx.beginPath();
    horizonRing.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.closePath();
    ctx.clip();

    if (state.settings.layers.milkyway) this.drawMilkyWay(context, data, view);
    if (state.settings.layers.constellations) this.drawConstellations(context, state, data, view, lineColor, labelColor);
    this.drawStars(context, data, view, starColor);
    if (state.settings.layers.planets) this.drawSolar(context, state, view);
    if (state.settings.layers.dso) this.drawDsos(context, state, data, view);
    if (state.settings.layers.grid) this.drawDomeGrid(context, view, lineColor);

    ctx.restore();

    // Horizon outline.
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    horizonRing.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.closePath();
    ctx.stroke();

    this.drawDomeCompass(view, labelColor, lineColor);
  }

  private drawDomeGrid(context: RenderContext, view: DomeView, lineColor: string): void {
    const { ctx, width, height } = this;
    ctx.save();
    ctx.strokeStyle = lineColor;
    ctx.globalAlpha = 0.38;
    ctx.lineWidth = 0.8;
    ctx.setLineDash([4, 6]);
    for (const alt of [30, 60]) {
      ctx.beginPath();
      let started = false;
      for (let az = 0; az <= 360; az += 3) {
        const point = domeProject(alt, az, view, width, height);
        if (!started) {
          ctx.moveTo(point.x, point.y);
          started = true;
        } else {
          ctx.lineTo(point.x, point.y);
        }
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.globalAlpha = 0.28;
    for (let az = 0; az < 360; az += 45) {
      const zenith = domeProject(90, az, view, width, height);
      const horizon = domeProject(0, az, view, width, height);
      ctx.beginPath();
      ctx.moveTo(zenith.x, zenith.y);
      ctx.lineTo(horizon.x, horizon.y);
      ctx.stroke();
    }
    ctx.restore();
    void context;
  }

  private drawDomeCompass(view: DomeView, labelColor: string, lineColor: string): void {
    const { ctx, width, height } = this;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Cardinal and intercardinal marks sit just outside the horizon ellipse.
    const marks: [number, string][] = [
      [0, '北'],
      [45, '東北'],
      [90, '東'],
      [135, '東南'],
      [180, '南'],
      [225, '西南'],
      [270, '西'],
      [315, '西北'],
    ];
    for (const [az, label] of marks) {
      const atHorizon = domeProject(0, az, view, width, height);
      const outward = domeProject(-9, az, view, width, height);
      const dx = outward.x - atHorizon.x;
      const dy = outward.y - atHorizon.y;
      const norm = Math.hypot(dx, dy) || 1;
      const major = az % 90 === 0;
      const tx = atHorizon.x + (dx / norm) * (major ? 20 : 15);
      const ty = atHorizon.y + (dy / norm) * (major ? 20 : 15);

      ctx.strokeStyle = lineColor;
      ctx.globalAlpha = major ? 0.9 : 0.55;
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(atHorizon.x + (dx / norm) * 4, atHorizon.y + (dy / norm) * 4);
      ctx.lineTo(atHorizon.x + (dx / norm) * 12, atHorizon.y + (dy / norm) * 12);
      ctx.stroke();

      ctx.globalAlpha = major ? 1 : 0.7;
      ctx.fillStyle = major ? labelColor : cssVar('--fg-dim', '#6a7794');
      ctx.font = major ? '600 13px ui-sans-serif, system-ui, sans-serif' : '11px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(label, tx, ty);
    }

    // Altitude labels along the vertical ring, plus the zenith marker.
    const zenith = domeProject(90, 0, view, width, height);
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = labelColor;
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('天頂 90°', zenith.x, zenith.y - 10);
    ctx.beginPath();
    ctx.arc(zenith.x, zenith.y, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = labelColor;
    ctx.fill();

    for (const alt of [30, 60]) {
      const point = domeProject(alt, view.yaw, view, width, height);
      ctx.globalAlpha = 0.5;
      ctx.fillText(`${alt}°`, point.x, point.y);
    }
    ctx.restore();
  }

  private drawAllSkyGrid(view: ViewState, lineColor: string, labelColor: string): void {
    if (view.kind !== 'allsky') return;
    const { ctx, width, height } = this;
    const radius = this.horizonRadius(view);
    const cx = width / 2 + view.offsetX;
    const cy = height / 2 + view.offsetY;
    ctx.save();
    ctx.strokeStyle = lineColor;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 0.8;
    ctx.setLineDash([4, 6]);
    for (const alt of [30, 60]) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * (1 - alt / 90), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.35;
    for (let az = 0; az < 360; az += 45) {
      const p = allSkyProject(0, az, view, width, height);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = labelColor;
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let az = 0; az < 360; az += 45) {
      const p = allSkyProject(0, az, view, width, height);
      const dx = p.x - cx;
      const dy = p.y - cy;
      const norm = Math.hypot(dx, dy) || 1;
      ctx.fillText(compassLabel(az), p.x + (dx / norm) * 12, p.y + (dy / norm) * 12);
    }
    ctx.fillStyle = labelColor;
    ctx.globalAlpha = 0.7;
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('天頂', cx, cy - 4);
    ctx.globalAlpha = 1;
  }

  private drawCompass(cx: number, cy: number, radius: number, labelColor: string): void {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = labelColor;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1;
    for (let az = 0; az < 360; az += 10) {
      const theta = degToRad(az - 180);
      const inner = az % 90 === 0 ? radius - 10 : radius - 4;
      ctx.beginPath();
      ctx.moveTo(cx + inner * Math.sin(theta), cy + inner * Math.cos(theta));
      ctx.lineTo(cx + radius * Math.sin(theta), cy + radius * Math.cos(theta));
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawWindow(context: RenderContext, state: SkyState, data: SkyData): void {
    const view = state.viewState;
    if (view.kind !== 'window') return;
    const { ctx, width, height } = this;
    const starColor = cssVar('--sky-star', '#dbe7ff');
    const lineColor = cssVar('--sky-line', '#2f4a78');
    const labelColor = cssVar('--sky-label', '#8fa8d6');

    ctx.fillStyle = cssVar('--sky-bg', '#060911');
    ctx.fillRect(0, 0, width, height);

    const gradient = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.max(width, height) * 0.75);
    gradient.addColorStop(0, 'rgba(24, 36, 64, 0.45)');
    gradient.addColorStop(1, 'rgba(6, 9, 17, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    if (state.settings.layers.milkyway) this.drawMilkyWay(context, data, view);
    if (state.settings.layers.constellations) this.drawConstellations(context, state, data, view, lineColor, labelColor);
    this.drawStars(context, data, view, starColor);
    if (state.settings.layers.planets) this.drawSolar(context, state, view);
    if (state.settings.layers.dso) this.drawDsos(context, state, data, view);

    if (state.settings.layers.grid) {
      ctx.save();
      ctx.strokeStyle = lineColor;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width / 2, height);
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
      ctx.restore();
    }

    const fovLabel = `視野 ${view.fov.toFixed(1)}°`;
    ctx.fillStyle = labelColor;
    ctx.globalAlpha = 0.75;
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'end';
    ctx.textBaseline = 'bottom';
    ctx.fillText(fovLabel, width - 8, height - 6);
    ctx.globalAlpha = 1;
  }

  private drawStars(
    context: RenderContext,
    data: SkyData,
    view: ViewState,
    color: string,
  ): void {
    const { ctx } = this;
    ctx.save();
    for (const star of data.stars) {
      const projected = project(star.ra, star.dec, context, view);
      if (!projected.visible) continue;
      if (projected.x < -20 || projected.y < -20 || projected.x > context.width + 20 || projected.y > context.height + 20) {
        continue;
      }
      const size = Math.max(0.6, 2.6 - star.mag * 0.3);
      ctx.globalAlpha = Math.min(1, Math.max(0.25, 1.05 - star.mag * 0.11));
      ctx.fillStyle = star.bv !== null && star.bv > 1.3 ? '#ffd0a8' : star.bv !== null && star.bv < 0 ? '#cfe3ff' : color;
      ctx.beginPath();
      ctx.arc(projected.x, projected.y, size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawMilkyWay(context: RenderContext, data: SkyData, view: ViewState): void {
    const { ctx } = this;
    const fill = cssVar('--sky-milkyway', 'rgba(150, 190, 255, 0.09)');
    ctx.save();
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (const ring of data.milkyway) {
      let started = false;
      for (let i = 0; i < ring.length; i += 2) {
        const lon = ring[i] ?? 0;
        const lat = ring[i + 1] ?? 0;
        const ra = lon < 0 ? lon + 360 : lon;
        const projected = project(ra, lat, context, view);
        if (!projected.visible) continue;
        if (!started) {
          ctx.moveTo(projected.x, projected.y);
          started = true;
        } else {
          ctx.lineTo(projected.x, projected.y);
        }
      }
      ctx.closePath();
    }
    ctx.fill('evenodd');
    ctx.restore();
  }

  private drawConstellations(
    context: RenderContext,
    state: SkyState,
    data: SkyData,
    view: ViewState,
    lineColor: string,
    labelColor: string,
  ): void {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = lineColor;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 0.8;
    for (const constellation of data.constellations.lines) {
      ctx.beginPath();
      for (const segment of constellation.segments) {
        const [ra1, dec1, ra2, dec2] = segment;
        const a = project(ra1, dec1, context, view);
        const b = project(ra2, dec2, context, view);
        if (!a.visible || !b.visible) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) > Math.max(context.width, context.height) * 0.8) continue;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    }
    ctx.restore();

    if (!state.settings.layers.labels) return;
    ctx.save();
    ctx.fillStyle = labelColor;
    ctx.globalAlpha = 0.75;
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const label of data.constellations.labels) {
      const projected = project(label.ra, label.dec, context, view);
      if (!projected.visible) continue;
      if (projected.x < 0 || projected.y < 0 || projected.x > context.width || projected.y > context.height) continue;
      ctx.fillText(label.code, projected.x, projected.y);
    }
    ctx.restore();
  }

  private drawSolar(context: RenderContext, state: SkyState, view: ViewState): void {
    const { ctx } = this;
    for (const body of state.solar) {
      if (body.key === 'sun' && body.alt < -2) continue;
      if (body.key === 'moon' && body.alt < -2) continue;
      if (body.alt < -2) continue;
      const projected = project(body.ra, body.dec, context, view);
      if (!projected.visible) continue;
      if (projected.x < -20 || projected.y < -20 || projected.x > context.width + 20 || projected.y > context.height + 20) {
        continue;
      }
      const color = body.key === 'moon' ? cssVar('--sky-moon', '#f2f0e4') : cssVar('--sky-planet', '#ffb38a');
      const radius = body.key === 'moon' ? 6 : body.key === 'sun' ? 7 : 3.5;
      ctx.save();
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.9;
      if (body.key === 'moon') {
        ctx.beginPath();
        ctx.arc(projected.x, projected.y, radius, 0, Math.PI * 2);
        ctx.fill();
        if (body.phase < 0.98) {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.beginPath();
          ctx.arc(projected.x + (1 - body.phase) * radius * 1.8, projected.y, radius * 0.95, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalCompositeOperation = 'source-over';
        }
      } else if (body.key === 'sun') {
        ctx.beginPath();
        ctx.arc(projected.x, projected.y, radius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(projected.x, projected.y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      if (state.settings.layers.labels) {
        ctx.save();
        ctx.fillStyle = color;
        ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'start';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${body.symbol} ${body.name}`, projected.x + radius + 4, projected.y);
        ctx.restore();
      }
      this.pickables.push({ solar: body, x: projected.x, y: projected.y, radius: radius + 6 });
    }
  }

  private drawDsos(context: RenderContext, state: SkyState, data: SkyData, view: ViewState): void {
    const { ctx } = this;
    for (const dso of data.dsos) {
      const projected = project(dso.ra, dso.dec, context, view);
      if (!projected.visible) continue;
      if (projected.x < -20 || projected.y < -20 || projected.x > context.width + 20 || projected.y > context.height + 20) {
        continue;
      }
      const highlighted = state.highlighted === dso.id;
      const color = TYPE_COLORS[dso.type] ?? '#ffd479';
      const size = highlighted ? 5.5 : dso.m ? 4.2 : 3.2;
      ctx.save();
      ctx.globalAlpha = highlighted ? 1 : 0.8;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = highlighted ? 1.8 : 1.1;
      if (highlighted) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
      }
      drawShape(ctx, TYPE_SHAPES[dso.type] ?? 'circle', projected.x, projected.y, size);
      ctx.stroke();
      ctx.restore();

      if (highlighted || (state.settings.layers.labels && (dso.m || (dso.mag ?? 99) < 8))) {
        ctx.save();
        ctx.fillStyle = highlighted ? '#ffffff' : cssVar('--sky-label', '#8fa8d6');
        ctx.font = highlighted ? '600 11px ui-sans-serif, system-ui, sans-serif' : '10px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'start';
        ctx.textBaseline = 'middle';
        ctx.fillText(dso.label, projected.x + size + 4, projected.y);
        ctx.restore();
      }
      this.pickables.push({ dso, x: projected.x, y: projected.y, radius: 10 });
    }
  }
}

export { allSkyProject };
