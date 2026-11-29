import type { Constellations, Dso, ObservingLocation, Settings, SkyView, SolarBody, Star } from '../core/types';
import type { DomeView, RenderContext, ViewState } from './projection';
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
    if (view.kind === 'allsky') return (Math.min(this.width, this.height) / 2 - 40) * view.scale;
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

    this.drawAllSkyAzimuthRing(cx, cy, radius, labelColor, lineColor);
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

    ctx.fillStyle = skyBg;
    ctx.fillRect(0, 0, width, height);

    // A soft glow toward the horizon, the way the sky looks to the naked eye.
    const glow = ctx.createRadialGradient(width / 2, height * 0.95, 0, width / 2, height * 0.95, height * 1.4);
    glow.addColorStop(0, 'rgba(22, 34, 60, 0.55)');
    glow.addColorStop(1, 'rgba(6, 9, 17, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    if (state.settings.layers.milkyway) this.drawMilkyWay(context, data, view);
    if (state.settings.layers.constellations) this.drawConstellations(context, state, data, view, lineColor, labelColor);
    this.drawStars(context, data, view, starColor);
    if (state.settings.layers.planets) this.drawSolar(context, state, view);
    if (state.settings.layers.dso) this.drawDsos(context, state, data, view);
    if (state.settings.layers.grid) this.drawDomeGrid(view, lineColor);

    this.drawDomeHorizon(view, lineColor, labelColor);
  }

  /**
   * Altitude circles every 30° and azimuth spokes every 30°, labelled so the
   * observer can estimate a target's height and compass direction.
   */
  private drawDomeGrid(view: DomeView, lineColor: string): void {
    const { ctx, width, height } = this;
    ctx.save();
    ctx.lineWidth = 0.8;

    for (const alt of [30, 60]) {
      ctx.globalAlpha = 0.3;
      ctx.strokeStyle = lineColor;
      ctx.setLineDash([5, 7]);
      ctx.beginPath();
      let started = false;
      for (let az = 0; az <= 360; az += 2) {
        const point = domeProject(alt, az, view, width, height);
        if (!point.visible) {
          started = false;
          continue;
        }
        if (!started) {
          ctx.moveTo(point.x, point.y);
          started = true;
        } else {
          ctx.lineTo(point.x, point.y);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);

      const labelAt = domeProject(alt, view.azimuth, view, width, height);
      if (labelAt.visible) {
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = cssVar('--sky-label', '#8fa8d6');
        ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'start';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${alt}°`, labelAt.x + 6, labelAt.y);
      }
    }

    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = lineColor;
    for (let az = 0; az < 360; az += 30) {
      ctx.beginPath();
      let started = false;
      for (let alt = 0; alt <= 90; alt += 2) {
        const point = domeProject(alt, az, view, width, height);
        if (!point.visible) {
          started = false;
          continue;
        }
        if (!started) {
          ctx.moveTo(point.x, point.y);
          started = true;
        } else {
          ctx.lineTo(point.x, point.y);
        }
      }
      ctx.stroke();
    }

    const zenith = domeProject(90, view.azimuth, view, width, height);
    if (zenith.visible) {
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = cssVar('--sky-label', '#8fa8d6');
      ctx.beginPath();
      ctx.arc(zenith.x, zenith.y, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('天頂', zenith.x, zenith.y - 6);
    }
    ctx.restore();
  }

  /**
   * Draws the horizon as a line across the view, with compass marks every 45°
   * placed on it. When the view is tilted up the line moves toward the bottom
   * edge, and it disappears once the horizon is out of frame.
   */
  private drawDomeHorizon(view: DomeView, lineColor: string, labelColor: string): void {
    const { ctx, width, height } = this;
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

    // Build the horizon polyline, splitting it wherever it leaves the frame.
    const runs: { x: number; y: number }[][] = [];
    let current: { x: number; y: number }[] = [];
    for (let az = 0; az <= 360; az += 1) {
      const point = domeProject(0, az, view, width, height);
      const inside = point.visible && point.y > -80 && point.y < height + 80;
      if (inside) {
        current.push({ x: point.x, y: point.y });
      } else if (current.length) {
        runs.push(current);
        current = [];
      }
    }
    if (current.length) runs.push(current);

    ctx.save();
    ctx.strokeStyle = lineColor;
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1.8;
    for (const run of runs) {
      ctx.beginPath();
      run.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.stroke();
    }

    // A thin fill under the horizon reads as ground rather than empty space.
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = cssVar('--bg-sunken', '#05070d');
    for (const run of runs) {
      if (run.length < 2) continue;
      const first = run[0];
      const last = run[run.length - 1];
      if (!first || !last) continue;
      ctx.beginPath();
      run.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.lineTo(last.x, height);
      ctx.lineTo(first.x, height);
      ctx.closePath();
      ctx.fill();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (const [az, label] of marks) {
      const atHorizon = domeProject(0, az, view, width, height);
      if (!atHorizon.visible || atHorizon.y < -20 || atHorizon.y > height + 20) continue;
      if (atHorizon.x < -40 || atHorizon.x > width + 40) continue;

      const major = az % 90 === 0;
      ctx.strokeStyle = lineColor;
      ctx.globalAlpha = major ? 0.95 : 0.6;
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(atHorizon.x, atHorizon.y - (major ? 12 : 7));
      ctx.lineTo(atHorizon.x, atHorizon.y);
      ctx.stroke();

      ctx.globalAlpha = major ? 1 : 0.75;
      ctx.fillStyle = major ? labelColor : cssVar('--fg-dim', '#6a7794');
      ctx.font = major ? '600 13px ui-sans-serif, system-ui, sans-serif' : '11px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(label, atHorizon.x, atHorizon.y - (major ? 16 : 11));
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
    ctx.globalAlpha = 0.42;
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

    // Altitude labels on the vertical axis so the rings are readable.
    ctx.save();
    ctx.fillStyle = labelColor;
    ctx.globalAlpha = 0.65;
    ctx.font = '10px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'start';
    ctx.textBaseline = 'middle';
    for (const alt of [30, 60]) {
      const r = radius * (1 - alt / 90);
      ctx.fillText(`${alt}°`, cx + 4, cy - r);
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

  /**
   * A ticked azimuth ring outside the disc: a tick every 10°, a longer tick
   * every 30°, and a degree label every 30° so the observer can read the
   * compass direction directly off the chart.
   */
  private drawAllSkyAzimuthRing(
    cx: number,
    cy: number,
    radius: number,
    labelColor: string,
    lineColor: string,
  ): void {
    const { ctx, width, height } = this;
    const ringRadius = radius + 14;
    ctx.save();
    ctx.strokeStyle = lineColor;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
    ctx.stroke();

    for (let az = 0; az < 360; az += 10) {
      const theta = degToRad(az - 180);
      const major = az % 30 === 0;
      const inner = ringRadius + (major ? 6 : 3);
      const outer = ringRadius + (major ? 12 : 7);
      ctx.globalAlpha = major ? 0.85 : 0.45;
      ctx.lineWidth = major ? 1.4 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + inner * Math.sin(theta), cy + inner * Math.cos(theta));
      ctx.lineTo(cx + outer * Math.sin(theta), cy + outer * Math.cos(theta));
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let az = 0; az < 360; az += 30) {
      const theta = degToRad(az - 180);
      const labelRadius = ringRadius + 22;
      const x = cx + labelRadius * Math.sin(theta);
      const y = cy + labelRadius * Math.cos(theta);
      if (x < -20 || x > width + 20 || y < -20 || y > height + 20) continue;
      const cardinal = az % 90 === 0;
      ctx.globalAlpha = cardinal ? 1 : 0.7;
      ctx.fillStyle = cardinal ? labelColor : cssVar('--fg-dim', '#6a7794');
      ctx.font = cardinal
        ? '600 12px ui-sans-serif, system-ui, sans-serif'
        : '10px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(`${az}°`, x, y);
    }
    ctx.restore();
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
