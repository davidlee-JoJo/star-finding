import {
  Body,
  Equator,
  Horizon,
  Illumination,
  MakeTime,
  SiderealTime,
  type EquatorialCoordinates,
} from 'astronomy-engine';
import type { ObservingLocation, SkyConditions } from './types';
import { createObserver } from './night';
import { angularSeparation, equatorialToHorizontal, normalizeDeg } from './math';

const AU_KM = 149_597_870.7;
const ARCSEC_PER_RAD = 206_264.806;

const PLANETS = [
  { key: 'mercury', name: '水星', symbol: '☿', body: Body.Mercury, radiusKm: 2439.7 },
  { key: 'venus', name: '金星', symbol: '♀', body: Body.Venus, radiusKm: 6051.8 },
  { key: 'mars', name: '火星', symbol: '♂', body: Body.Mars, radiusKm: 3389.5 },
  { key: 'jupiter', name: '木星', symbol: '♃', body: Body.Jupiter, radiusKm: 69_911 },
  { key: 'saturn', name: '土星', symbol: '♄', body: Body.Saturn, radiusKm: 58_232 },
  { key: 'uranus', name: '天王星', symbol: '♅', body: Body.Uranus, radiusKm: 25_362 },
  { key: 'neptune', name: '海王星', symbol: '♆', body: Body.Neptune, radiusKm: 24_622 },
] as const;

export interface PlanetPosition {
  key: string;
  name: string;
  symbol: string;
  ra: number;
  dec: number;
  alt: number;
  az: number;
  mag: number;
  diameter: number;
  phase: number;
  ringTilt: number | null;
}

export function apparentEquatorial(date: Date, location: ObservingLocation, raHours: number, decDeg: number): { ra: number; dec: number } {
  const observer = createObserver(location);
  const time = MakeTime(date);
  const horizontal = Horizon(time, observer, raHours, decDeg, 'normal');
  return { ra: horizontal.ra, dec: horizontal.dec };
}

export function lstHours(date: Date): number {
  return SiderealTime(date);
}

export function bodyAltAz(
  date: Date,
  location: ObservingLocation,
  raDeg: number,
  decDeg: number,
): { alt: number; az: number } {
  const observer = createObserver(location);
  const time = MakeTime(date);
  const horizontal = Horizon(time, observer, raDeg / 15, decDeg, 'normal');
  return { alt: horizontal.altitude, az: normalizeDeg(horizontal.azimuth) };
}

/**
 * Parses the leading sexagesimal value of a coordinate string such as
 * "22:52:00" or "+34:30:00" into decimal degrees.
 */
export function parseSexagesimal(text: string): number {
  const sign = text.trim().startsWith('-') ? -1 : 1;
  const [a, b, c] = text.replace(/^[+-]/, '').split(':').map(Number);
  return sign * ((a ?? 0) + (b ?? 0) / 60 + (c ?? 0) / 3600);
}

export function skyConditions(date: Date, location: ObservingLocation): SkyConditions {
  const observer = createObserver(location);
  const moon = Equator(Body.Moon, date, observer, true, true) as EquatorialCoordinates;
  const moonHorizon = bodyAltAz(date, location, moon.ra * 15, moon.dec);
  const moonInfo = Illumination(Body.Moon, date);
  const sun = Equator(Body.Sun, date, observer, true, true) as EquatorialCoordinates;
  const sunHorizon = bodyAltAz(date, location, sun.ra * 15, sun.dec);

  const phaseFraction = moonInfo.phase_fraction;
  const moonMag = -12.74 + 2.5 * Math.log10(1 / Math.max(phaseFraction, 0.005)) + 0.026 * Math.abs(moonInfo.phase_angle) + 4e-9 * moonInfo.phase_angle ** 4;

  return {
    moonAlt: moonHorizon.alt,
    moonAz: moonHorizon.az,
    moonRa: moon.ra * 15,
    moonDec: moon.dec,
    moonPhase: phaseFraction,
    moonMag,
    sunAlt: sunHorizon.alt,
  };
}

export function moonSeparation(date: Date, location: ObservingLocation, raDeg: number, decDeg: number): number {
  const observer = createObserver(location);
  const moon = Equator(Body.Moon, date, observer, true, true) as EquatorialCoordinates;
  return angularSeparation(moon.ra * 15, moon.dec, raDeg, decDeg);
}

export function moonIlluminationFraction(date: Date): number {
  return Illumination(Body.Moon, date).phase_fraction;
}

export function moonPhaseName(fraction: number, waxing: boolean): string {
  if (fraction < 0.03) return '新月';
  if (fraction > 0.97) return '滿月';
  if (fraction < 0.47) return waxing ? '眉月' : '殘月';
  if (fraction < 0.53) return waxing ? '上弦月' : '下弦月';
  return waxing ? '盈凸月' : '虧凸月';
}

export function planets(date: Date, location: ObservingLocation): PlanetPosition[] {
  const observer = createObserver(location);
  return PLANETS.map((planet) => {
    const equator = Equator(planet.body, date, observer, true, true) as EquatorialCoordinates;
    const info = Illumination(planet.body, date);
    const horizontal = bodyAltAz(date, location, equator.ra * 15, equator.dec);
    const diameter = (2 * planet.radiusKm) / (info.geo_dist * AU_KM) * ARCSEC_PER_RAD;
    return {
      key: planet.key,
      name: planet.name,
      symbol: planet.symbol,
      ra: equator.ra * 15,
      dec: equator.dec,
      alt: horizontal.alt,
      az: horizontal.az,
      mag: info.mag,
      diameter,
      phase: info.phase_fraction,
      ringTilt: planet.key === 'saturn' ? (info.ring_tilt ?? 0) : null,
    };
  });
}

export function sunPosition(date: Date, location: ObservingLocation): PlanetPosition {
  const observer = createObserver(location);
  const equator = Equator(Body.Sun, date, observer, true, true) as EquatorialCoordinates;
  const info = Illumination(Body.Sun, date);
  const horizontal = bodyAltAz(date, location, equator.ra * 15, equator.dec);
  return {
    key: 'sun',
    name: '太陽',
    symbol: '☉',
    ra: equator.ra * 15,
    dec: equator.dec,
    alt: horizontal.alt,
    az: horizontal.az,
    mag: info.mag,
    diameter: (2 * 696_000) / (info.geo_dist * AU_KM) * ARCSEC_PER_RAD,
    phase: 1,
    ringTilt: null,
  };
}

export function moonPosition(date: Date, location: ObservingLocation): PlanetPosition {
  const observer = createObserver(location);
  const equator = Equator(Body.Moon, date, observer, true, true) as EquatorialCoordinates;
  const info = Illumination(Body.Moon, date);
  const horizontal = bodyAltAz(date, location, equator.ra * 15, equator.dec);
  return {
    key: 'moon',
    name: '月球',
    symbol: '☽',
    ra: equator.ra * 15,
    dec: equator.dec,
    alt: horizontal.alt,
    az: horizontal.az,
    mag: info.mag,
    diameter: (2 * 1737.4) / (info.geo_dist * AU_KM) * ARCSEC_PER_RAD,
    phase: info.phase_fraction,
    ringTilt: null,
  };
}

export { equatorialToHorizontal };
