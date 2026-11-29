import { bodyAltAz, lstHours } from '../core/astro';
import { equatorialToHorizontal, degToRad, radToDeg } from '../core/math';

export interface AllSkyView {
  kind: 'allsky';
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Dome view: the sky is drawn as a hemisphere seen from slightly above, so the
 * zenith sits at the top of the canvas and the horizon is a wide ellipse across
 * the lower half. `yaw` rotates the horizon, `pitch` tilts the camera down
 * (0 = straight at the horizon, 1 = looking down on the dome).
 */
export interface DomeView {
  kind: 'dome';
  yaw: number;
  pitch: number;
  zoom: number;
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
  /** Metres toward the camera. Larger is nearer, used for painter's ordering. */
  cameraZ: number;
  /** Horizon-plane radius of the unit direction, 0 at the zenith, 1 at the horizon. */
  ground: number;
  /** Whether the point sits above the horizon plane. */
  above: boolean;
}

export interface RenderContext {
  width: number;
  height: number;
  dpr: number;
  date: Date;
  location: { lat: number; lon: number; height: number };
  lst: number;
}

const DOME_FOCAL = 2.2;
const DOME_CAMERA_HEIGHT = 2.2;
const DOME_CAMERA_DISTANCE = 0.9;

/** Pitch (degrees) that puts the zenith near the top edge of the canvas. */
export const DOME_DEFAULT_PITCH = 58;

/**
 * Projects a horizontal direction onto a dome that is viewed from above and
 * slightly in front. The zenith maps near the top of the canvas, the horizon
 * maps to a wide ellipse across the lower half, and points under the horizon
 * are kept so the caller can draw the ground plane and the cardinal marks.
 */
export function domeProject(
  alt: number,
  az: number,
  view: DomeView,
  width: number,
  height: number,
): DomeProjected {
  const altRad = degToRad(alt);
  const azRad = degToRad(az - view.yaw);

  const cosAlt = Math.cos(altRad);
  const dirX = cosAlt * Math.sin(azRad);
  const dirY = Math.sin(altRad);
  const dirZ = cosAlt * Math.cos(azRad);

  const cameraX = 0;
  const cameraY = DOME_CAMERA_HEIGHT;
  const cameraZ = DOME_CAMERA_DISTANCE;

  const relX = dirX - cameraX;
  const relY = dirY - cameraY;
  const relZ = dirZ - cameraZ;

  const pitch = degToRad(view.pitch);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const camX = relX;
  const camY = relY * cosP - relZ * sinP;
  const camZ = relY * sinP + relZ * cosP;

  const scale = (Math.min(width, height) / 2) * DOME_FOCAL * view.zoom;
  const focalDepth = -camZ;

  let x: number;
  let y: number;
  let behind = false;
  if (focalDepth <= 0.02) {
    behind = true;
    x = width / 2;
    y = height / 2;
  } else {
    x = width / 2 + (camX / focalDepth) * scale;
    y = height / 2 - (camY / focalDepth) * scale;
  }

  const ground = cosAlt;
  return {
    x,
    y,
    visible: !behind && alt >= -35,
    depth: -camZ,
    cameraZ: -camZ,
    ground,
    above: alt >= 0,
  };
}

export function domeUnproject(
  x: number,
  y: number,
  view: DomeView,
  width: number,
  height: number,
): { alt: number; az: number } {
  const scale = (Math.min(width, height) / 2) * DOME_FOCAL * view.zoom;
  const ndcX = (x - width / 2) / scale;
  const ndcY = -(y - height / 2) / scale;

  const pitch = degToRad(view.pitch);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const dir = { x: ndcX, y: ndcY, z: -1 };
  const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
  dir.x /= len;
  dir.y /= len;
  dir.z /= len;

  const worldX = dir.x;
  const worldY = dir.y * cosP + dir.z * sinP;
  const worldZ = -dir.y * sinP + dir.z * cosP;

  const originX = 0;
  const originY = DOME_CAMERA_HEIGHT;
  const originZ = DOME_CAMERA_DISTANCE;

  const b = originX * worldX + originY * worldY + originZ * worldZ;
  const c = originX * originX + originY * originY + originZ * originZ - 1;
  const disc = b * b - c;
  let t = -1;
  if (disc >= 0) {
    t = -b - Math.sqrt(disc);
    if (t < 0) t = -b + Math.sqrt(disc);
  }
  if (t < 0) t = 1;

  const px = originX + worldX * t;
  const py = originY + worldY * t;
  const pz = originZ + worldZ * t;

  const alt = radToDeg(Math.asin(Math.max(-1, Math.min(1, py))));
  const az = radToDeg(Math.atan2(px, pz)) + view.yaw;
  return { alt, az: ((az % 360) + 360) % 360 };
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
  if (view.kind === 'dome') return domeUnproject(x, y, view, width, height);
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
