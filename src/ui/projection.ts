import { bodyAltAz, lstHours } from '../core/astro';
import { equatorialToHorizontal, degToRad, radToDeg } from '../core/math';

export interface AllSkyView {
  kind: 'allsky';
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Dome view: a first-person view from the ground looking up at the sky.
 * `azimuth` is the compass direction the observer faces, `altitude` is how far
 * the view is tilted up, `roll` tilts the horizon, and `fov` is the vertical
 * field of view in degrees. Dragging the sky moves it the way a hand moves a
 * planisphere: drag left and the sky slides left, revealing what was behind.
 */
export interface DomeView {
  kind: 'dome';
  azimuth: number;
  altitude: number;
  roll: number;
  fov: number;
}

export interface WindowView {
  kind: 'window';
  centerAz: number;
  centerAlt: number;
  fov: number;
}

export type ViewState = AllSkyView | DomeView | WindowView;

export interface Projected {
  x: number;
  y: number;
  visible: boolean;
  depth: number;
}

export interface DomeProjected extends Projected {
  /** Distance in front of the camera, in sky radii. Larger is farther. */
  cameraZ: number;
  /** Whether the point is above the horizon plane. */
  above: boolean;
  /** Altitude and azimuth of the point, so callers can draw without reprojecting. */
  alt: number;
  az: number;
}

export interface RenderContext {
  width: number;
  height: number;
  dpr: number;
  date: Date;
  location: { lat: number; lon: number; height: number };
  lst: number;
}

/** Default view: facing south, tilted up 40°, 100° vertical field of view. */
export const DOME_DEFAULT_AZIMUTH = 180;
export const DOME_DEFAULT_ALTITUDE = 25;
export const DOME_DEFAULT_FOV = 100;

const DEG = Math.PI / 180;

function domeFocal(height: number, fov: number): number {
  const half = Math.max(8, Math.min(170, fov / 2)) * DEG;
  return (height / 2) / Math.tan(half);
}

/**
 * Rotates a unit sky vector into camera space for the first-person dome.
 * The camera sits at the origin of the sky sphere and looks outward, so the
 * whole visible hemisphere is in front of it.
 */
function toCamera(alt: number, az: number, view: DomeView): { x: number; y: number; z: number } {
  const altRad = alt * DEG;
  const azRad = (az - view.azimuth) * DEG;

  const dirX = Math.cos(altRad) * Math.sin(azRad);
  const dirY = Math.sin(altRad);
  const dirZ = Math.cos(altRad) * Math.cos(azRad);

  const pitch = view.altitude * DEG;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const tiltedY = dirY * cosP - dirZ * sinP;
  const tiltedZ = dirY * sinP + dirZ * cosP;

  const roll = view.roll * DEG;
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);
  return {
    x: dirX * cosR - tiltedY * sinR,
    y: dirX * sinR + tiltedY * cosR,
    z: tiltedZ,
  };
}

export function domeProject(
  alt: number,
  az: number,
  view: DomeView,
  width: number,
  height: number,
): DomeProjected {
  const cam = toCamera(alt, az, view);
  const focal = domeFocal(height, view.fov);
  const behind = cam.z <= 0.02;

  return {
    x: behind ? width / 2 : width / 2 + (cam.x / cam.z) * focal,
    y: behind ? height / 2 : height / 2 - (cam.y / cam.z) * focal,
    visible: !behind,
    depth: cam.z,
    cameraZ: cam.z,
    above: alt >= 0,
    alt,
    az,
  };
}

export function domeUnproject(
  x: number,
  y: number,
  view: DomeView,
  width: number,
  height: number,
): { alt: number; az: number } {
  const focal = domeFocal(height, view.fov);
  const camX = (x - width / 2) / focal;
  const camY = -(y - height / 2) / focal;
  const camZ = 1;
  const len = Math.hypot(camX, camY, camZ);
  const nx = camX / len;
  const ny = camY / len;
  const nz = camZ / len;

  const roll = view.roll * DEG;
  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);
  const dirX = nx * cosR + ny * sinR;
  const tiltedY = -nx * sinR + ny * cosR;
  const tiltedZ = nz;

  const pitch = view.altitude * DEG;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const dirY = tiltedY * cosP + tiltedZ * sinP;
  const dirZ = -tiltedY * sinP + tiltedZ * cosP;

  const alt = radToDeg(Math.asin(Math.max(-1, Math.min(1, dirY))));
  const az = radToDeg(Math.atan2(dirX, dirZ)) + view.azimuth;
  return { alt, az: ((az % 360) + 360) % 360 };
}


export function allSkyProject(alt: number, az: number, view: AllSkyView, width: number, height: number): Projected {
  const radius = (Math.min(width, height) / 2 - 40) * view.scale;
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
  if (view.kind === 'dome') return domeUnproject(x, y, view, width, height);
  if (view.kind === 'allsky') {
    const radius = (Math.min(width, height) / 2 - 40) * view.scale;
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
  if (view.kind === 'dome') return domeProject(alt, az, view, ctx.width, ctx.height);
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
