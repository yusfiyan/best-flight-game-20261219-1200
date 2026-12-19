// CROSSWIND COURIER course data: 12 sequential rings, 3 island strips,
// 3 mail-drop targets and a deterministic island heightmap.
// World units: metres east (x) and north (y); altitudes in feet.

export const RINGS = [
  { n: 1, x: 700, y: 150, altFt: 400, diameterM: 80 },
  { n: 2, x: 1400, y: 550, altFt: 600, diameterM: 76 },
  { n: 3, x: 2100, y: 350, altFt: 750, diameterM: 72 },
  { n: 4, x: 2800, y: 750, altFt: 850, diameterM: 68 },
  { n: 5, x: 3500, y: 450, altFt: 560, diameterM: 64 },
  { n: 6, x: 4200, y: 850, altFt: 750, diameterM: 60 },
  { n: 7, x: 4900, y: 550, altFt: 950, diameterM: 56 },
  { n: 8, x: 5600, y: 950, altFt: 500, diameterM: 52 },
  { n: 9, x: 6300, y: 650, altFt: 800, diameterM: 48 },
  { n: 10, x: 7000, y: 900, altFt: 600, diameterM: 45 },
  { n: 11, x: 7700, y: 600, altFt: 900, diameterM: 42 },
  { n: 12, x: 8600, y: 850, altFt: 400, diameterM: 40 },
];

export const STRIPS = [
  { name: 'A', x: 0, y: 0, headingDeg: 90, lengthM: 600, elevFt: 60 },
  { name: 'B', x: 5500, y: 2300, headingDeg: 140, lengthM: 600, elevFt: 90 },
  { name: 'C', x: 8500, y: 100, headingDeg: 270, lengthM: 600, elevFt: 70 },
];

export const MAIL_TARGETS = [
  { n: 1, x: 2415, y: 530, island: 'A' },
  { n: 2, x: 5180, y: 710, island: 'B' },
  { n: 3, x: 7970, y: 675, island: 'C' },
];

const ISLANDS = [
  { x: 0, y: 0, radiusM: 1100, heightFt: 130 },
  { x: 2415, y: 530, radiusM: 550, heightFt: 150 },
  { x: 5450, y: 1900, radiusM: 1300, heightFt: 220 },
  { x: 7970, y: 675, radiusM: 550, heightFt: 140 },
  { x: 8500, y: 100, radiusM: 1000, heightFt: 150 },
];

const HILLS = [
  { x: 1800, y: 1500, radiusM: 500, heightFt: 320 },
  { x: 4400, y: 2100, radiusM: 550, heightFt: 410 },
  { x: 6800, y: 2200, radiusM: 480, heightFt: 360 },
  { x: 9200, y: 2000, radiusM: 600, heightFt: 450 },
  { x: 4000, y: -800, radiusM: 520, heightFt: 280 },
  { x: 9600, y: -1700, radiusM: 500, heightFt: 300 },
];

function bump(x, y, cx, cy, radiusM, heightFt) {
  const dx = x - cx;
  const dy = y - cy;
  const d2 = (dx * dx + dy * dy) / (radiusM * radiusM);
  if (d2 >= 1) return 0;
  const t = 1 - d2;
  return heightFt * t * t * (3 - 2 * t);
}

export function terrainHeightAt(x, y) {
  let h = 0;
  for (const isl of ISLANDS) h = Math.max(h, bump(x, y, isl.x, isl.y, isl.radiusM, isl.heightFt));
  for (const hill of HILLS) h = Math.max(h, bump(x, y, hill.x, hill.y, hill.radiusM, hill.heightFt));
  // Deterministic low relief so the coastlines are not perfect circles.
  if (h > 4) h += 6 * Math.sin(x * 0.004 + y * 0.0027) + 4 * Math.sin(x * 0.0011 - y * 0.0034);
  // Flatten the ground under each strip so a landing roll is possible,
  // and clear the approach corridor so the 3-degree glidepath is not
  // buried in the island slope.
  for (const s of STRIPS) {
    const dx = x - s.x;
    const dy = y - s.y;
    if (dx * dx + dy * dy < 420 * 420) h = Math.min(h, s.elevFt);
    const rad = (s.headingDeg * Math.PI) / 180;
    const alongM = dx * Math.sin(rad) + dy * Math.cos(rad);
    const sideM = dx * Math.cos(rad) - dy * Math.sin(rad);
    if (alongM > -1700 && alongM < 350 && Math.abs(sideM) < 170) h = Math.min(h, s.elevFt + 8);
  }
  return Math.max(0, h);
}

export function stripThreshold(strip) {
  // Threshold is 150 m before the strip centre along its heading; the ideal
  // touchdown point is a further 150 m in, at the strip centre.
  const rad = (strip.headingDeg * Math.PI) / 180;
  return {
    x: strip.x - Math.sin(rad) * 150,
    y: strip.y - Math.cos(rad) * 150,
  };
}

export function stormCenterAt(t) {
  return {
    x: 5100 + 1100 * Math.sin(t * 0.021),
    y: 1100 + 450 * Math.sin(t * 0.013 + 1.7),
    radiusM: 1250,
  };
}
