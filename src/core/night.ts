import { Observer, SearchAltitude, SearchHourAngle, Body } from 'astronomy-engine';
import type { ObservingLocation } from './types';

export const TWILIGHT_ANGLES = {
  civil: -6,
  nautical: -12,
  astronomical: -18,
} as const;

export interface NightWindow {
  date: string;
  sunset: Date;
  sunrise: Date;
  civilEnd: Date;
  nauticalEnd: Date;
  astronomicalStart: Date;
  astronomicalEnd: Date;
  start: Date;
  end: Date;
  spanMinutes: number;
}

const MINUTES = 60_000;
const DAY = 86_400_000;

export function createObserver(location: ObservingLocation): Observer {
  return new Observer(location.lat, location.lon, location.height);
}

function findEvent(body: Body, observer: Observer, direction: 1 | -1, altitude: number, from: Date): Date | null {
  const result = SearchAltitude(body, observer, direction, from, 2, altitude);
  return result ? result.date : null;
}

export function computeNightWindow(dateISO: string, location: ObservingLocation): NightWindow {
  const observer = createObserver(location);
  const [year, month, day] = dateISO.split('-').map(Number);
  const localNoon = new Date(year ?? 2000, (month ?? 1) - 1, day ?? 1, 12, 0, 0);

  const sunset = findEvent(Body.Sun, observer, -1, -0.833, localNoon);
  const sunrise = findEvent(Body.Sun, observer, 1, -0.833, localNoon);

  const fallbackSunset = new Date(localNoon.getTime() - 6 * 60 * MINUTES);
  const fallbackSunrise = new Date(localNoon.getTime() + 18 * 60 * MINUTES);
  const dusk = sunset ?? fallbackSunset;
  const dawn = sunrise ?? fallbackSunrise;

  const civilEnd = findEvent(Body.Sun, observer, -1, TWILIGHT_ANGLES.civil, localNoon) ?? new Date(dusk.getTime() + 30 * MINUTES);
  const nauticalEnd =
    findEvent(Body.Sun, observer, -1, TWILIGHT_ANGLES.nautical, localNoon) ?? new Date(civilEnd.getTime() + 30 * MINUTES);
  const astronomicalStart =
    findEvent(Body.Sun, observer, -1, TWILIGHT_ANGLES.astronomical, localNoon) ??
    new Date(nauticalEnd.getTime() + 30 * MINUTES);
  const astronomicalEnd =
    findEvent(Body.Sun, observer, 1, TWILIGHT_ANGLES.astronomical, localNoon) ??
    new Date(dawn.getTime() - 90 * MINUTES);

  const start = new Date(dusk.getTime() - 60 * MINUTES);
  let end = new Date(dawn.getTime() + 60 * MINUTES);
  if (end.getTime() - start.getTime() > DAY) end = new Date(start.getTime() + DAY);
  if (end.getTime() <= start.getTime()) end = new Date(start.getTime() + 12 * 60 * MINUTES);

  return {
    date: dateISO,
    sunset: dusk,
    sunrise: dawn,
    civilEnd,
    nauticalEnd,
    astronomicalStart,
    astronomicalEnd,
    start,
    end,
    spanMinutes: Math.round((end.getTime() - start.getTime()) / MINUTES),
  };
}

export function sunAltitudeAt(date: Date, location: ObservingLocation): number {
  const observer = createObserver(location);
  const result = SearchHourAngle(Body.Sun, observer, 0, date, 1);
  return result.hor.altitude;
}

export function todayISO(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
