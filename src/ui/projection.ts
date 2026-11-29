import { bodyAltAz, lstHours } from '../core/astro';
import { equatorialToHorizontal, degToRad, radToDeg } from '../core/math';

export interface AllSkyView {
  kind: 'allsky';
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface WindowView {
  kind: 'window';
  centerAz: number;
  centerAlt: number;
  fov: number;
}

export type ViewState = AllSkyView | WindowView;

export interface Projected {
  x: number;
  y: number;
  visible: boolean;
  depth: number;
}

export interface RenderContext {
  width: number;
  height: number;
  dpr: number;
  date: Date;
  location: { lat: number; lon: number; height: number };
  lst: number;
}

export function allSkyProject(alt: number, az: number, view: AllSkyView, width: number, height: number): Projected {
  const radius = (Math.min(width, height) / 2 - 12) * view.scale;
  const r = radius * (1 - alt / 90);
  const theta = degToRad(az - 180);
  return {
    x: width / 2 + view.offsetX + r * Math.sin(theta),
    y: height / 2 + view.offsetY + r * Math.cos(theta),
    visible: alt >= -2,
    depth: 1 - alt / 90,
  };
}

export function windowProject(
  alt: number,
  az: number,
  view: WindowView,
  width: number,
  height: number,
): Projected {
  let dAz = az - view.centerAz;
  while (dAz > 180) dAz -= 360;
  while (dAz < -180) dAz += 360;
  const cosAlt = Math.cos(degToRad(Math.max(-10, alt)));
  const halfFov = view.fov / 2;
  const xNorm = (dAz * cosAlt) / halfFov;
  const yNorm = (alt - view.centerAlt) / halfFov;
  const aspect = width / height;
  return {
    x: width / 2 + (xNorm / aspect) * (width / 2),
    y: height / 2 - yNorm * (height / 2),
    visible: alt > -3,
    depth: 1,
  };
}

export function unproject(
  x: number,
  y: number,
  view: ViewState,
  width: number,
  height: number,
): { alt: number; az: number } {
  if (view.kind === 'allsky') {
    const radius = (Math.min(width, height) / 2 - 12) * view.scale;
    const dx = x - width / 2 - view.offsetX;
    const dy = y - height / 2 - view.offsetY;
    const r = Math.hypot(dx, dy);
    const alt = 90 * (1 - r / radius);
    const az = radToDeg(Math.atan2(dx, dy)) + 180;
    return { alt, az: ((az % 360) + 360) % 360 };
  }
  const aspect = width / height;
  const xNorm = ((x - width / 2) / (width / 2)) * aspect;
  const yNorm = -((y - height / 2) / (height / 2));
  const halfFov = view.fov / 2;
  const dAz = (xNorm * halfFov) / Math.cos(degToRad(Math.max(-10, view.centerAlt)));
  const alt = view.centerAlt + yNorm * halfFov;
  return { alt, az: ((view.centerAz + dAz) % 360 + 360) % 360 };
}

export function project(
  ra: number,
  dec: number,
  ctx: RenderContext,
  view: ViewState,
): Projected {
  const { alt, az } = equatorialToHorizontal(ra, dec, ctx.lst, ctx.location.lat);
  return view.kind === 'allsky'
    ? allSkyProject(alt, az, view, ctx.width, ctx.height)
    : windowProject(alt, az, view, ctx.width, ctx.height);
}

export function isAboveHorizon(ra: number, dec: number, ctx: RenderContext): { alt: number; az: number } {
  return equatorialToHorizontal(ra, dec, ctx.lst, ctx.location.lat);
}

export function frameContext(date: Date, location: { lat: number; lon: number; height: number }): RenderContext {
  return {
    width: 0,
    height: 0,
    dpr: 1,
    date,
    location,
    lst: lstHours(date),
  };
}

export function bodyAlt(date: Date, location: { lat: number; lon: number; height: number }, ra: number, dec: number): number {
  return bodyAltAz(date, { ...location, name: '' }, ra, dec).alt;
}
