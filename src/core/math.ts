const DEG = Math.PI / 180;

export const degToRad = (value: number): number => value * DEG;
export const radToDeg = (value: number): number => value / DEG;

export const normalizeDeg = (value: number): number => ((value % 360) + 360) % 360;
export const normalizeHours = (value: number): number => ((value % 24) + 24) % 24;

export function hourAngle(raHours: number, lstHours: number): number {
  return normalizeHours(lstHours - raHours);
}

export function angularSeparation(ra1: number, dec1: number, ra2: number, dec2: number): number {
  const a1 = degToRad(ra1);
  const d1 = degToRad(dec1);
  const a2 = degToRad(ra2);
  const d2 = degToRad(dec2);
  const cos = Math.sin(d1) * Math.sin(d2) + Math.cos(d1) * Math.cos(d2) * Math.cos(a1 - a2);
  return radToDeg(Math.acos(Math.min(1, Math.max(-1, cos))));
}

export function equatorialToHorizontal(
  raDeg: number,
  decDeg: number,
  lstHours: number,
  latDeg: number,
): { alt: number; az: number } {
  const ha = degToRad(hourAngle(raDeg / 15, lstHours) * 15);
  const dec = degToRad(decDeg);
  const lat = degToRad(latDeg);
  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha);
  const alt = Math.asin(Math.min(1, Math.max(-1, sinAlt)));
  const az = Math.atan2(
    -Math.cos(dec) * Math.sin(ha),
    Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(ha),
  );
  return { alt: radToDeg(alt), az: normalizeDeg(radToDeg(az)) };
}

export const compassPoints = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];

export function compassLabel(azimuth: number): string {
  const index = Math.round(normalizeDeg(azimuth) / 45) % 8;
  return compassPoints[index] ?? '北';
}

export function formatAngle(value: number, digits = 0): string {
  return `${value.toFixed(digits)}°`;
}

export function formatClock(minutesFromMidnight: number): string {
  const total = ((Math.round(minutesFromMidnight) % 1440) + 1440) % 1440;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function formatSigned(value: number, digits = 2): string {
  const sign = value >= 0 ? '+' : '−';
  return `${sign}${Math.abs(value).toFixed(digits)}`;
}

export function declinationLabel(dec: number): string {
  const sign = dec >= 0 ? '+' : '−';
  const abs = Math.abs(dec);
  const degrees = Math.floor(abs);
  const minutes = Math.round((abs - degrees) * 60);
  return `${sign}${degrees}°${String(minutes).padStart(2, '0')}′`;
}

export function rightAscensionLabel(raDeg: number): string {
  const hours = raDeg / 15;
  const h = Math.floor(hours);
  const minutes = Math.floor((hours - h) * 60);
  return `${String(h).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`;
}

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
