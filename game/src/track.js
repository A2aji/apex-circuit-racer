// track.js — Sunset Loop circuit: control points, Catmull-Rom centreline,
// distance lookup, checkpoints, kerbs and tyre-stack barriers.
// The world is 1600 x 900 units; the canvas fits it exactly at 0.8 scale.

export const WORLD_W = 1600;
export const WORLD_H = 900;
export const HALF_WIDTH = 46;

// Control points in order of travel (counter-clockwise on screen):
// long start/finish straight, sweeping right-hander, hairpin, S-curves,
// final sweeper back onto the straight.
export const CONTROL_POINTS = [
  [330, 770], [800, 770], [1240, 770],
  [1440, 700], [1510, 480], [1460, 260],
  [1400, 150], [1200, 118], [990, 140],
  [820, 200], [680, 250], [520, 200],
  [350, 230], [220, 320], [150, 500], [190, 680],
];

// Start/finish line sits on the bottom straight.
export const START_POINT = { x: 700, y: 770 };

// Tyre-stack barriers (world coords, radius) placed just outside corner exits.
export const TYRE_STACKS = [
  { x: 1252, y: 56, r: 16 }, { x: 1100, y: 50, r: 16 }, { x: 950, y: 56, r: 14 },
  { x: 1562, y: 380, r: 16 }, { x: 1552, y: 600, r: 14 },
  { x: 96, y: 620, r: 16 }, { x: 130, y: 380, r: 14 },
  { x: 500, y: 838, r: 14 }, { x: 1020, y: 838, r: 14 },
];

// Infield pond (ellipse) — pure scenery, drawn under the track.
export const POND = { x: 520, y: 430, rx: 130, ry: 72 };

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1) +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

/** Build the dense centreline. Returns samples with x, y, angle, dist, curv. */
export function buildTrack() {
  const pts = CONTROL_POINTS;
  const n = pts.length;
  const per = 48;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < per; s++) {
      const t = s / per;
      raw.push({
        x: catmullRom(p0[0], p1[0], p2[0], p3[0], t),
        y: catmullRom(p0[1], p1[1], p2[1], p3[1], t),
      });
    }
  }
  // Rotate so sample 0 is the start/finish line (nearest to START_POINT).
  let startIdx = 0;
  let best = Infinity;
  raw.forEach((p, i) => {
    const d = (p.x - START_POINT.x) ** 2 + (p.y - START_POINT.y) ** 2;
    if (d < best) { best = d; startIdx = i; }
  });
  const samples = raw.slice(startIdx).concat(raw.slice(0, startIdx));
  // Cumulative distance, tangent angle and curvature per sample.
  let dist = 0;
  const total = samples.length;
  for (let i = 0; i < total; i++) {
    const prev = samples[(i - 1 + total) % total];
    const next = samples[(i + 1) % total];
    const cur = samples[i];
    cur.angle = Math.atan2(next.y - prev.y, next.x - prev.x);
    if (i > 0) dist += Math.hypot(cur.x - prev.x, cur.y - prev.y);
    cur.dist = dist;
  }
  const length = dist + Math.hypot(samples[0].x - samples[total - 1].x, samples[0].y - samples[total - 1].y);
  for (let i = 0; i < total; i++) {
    const prev = samples[(i - 1 + total) % total];
    const next = samples[(i + 1) % total];
    let da = next.angle - prev.angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    // Curvature: angle change per unit distance, smoothed over neighbours.
    samples[i].curv = Math.abs(da) / Math.max(1, Math.hypot(next.x - prev.x, next.y - prev.y));
  }
  return { samples, length, halfWidth: HALF_WIDTH, startIdx: 0 };
}

/** Nearest centreline sample to (x, y). Brute force is cheap: ~720 samples. */
export function nearestSample(track, x, y) {
  let bestIdx = 0;
  let bestD2 = Infinity;
  const s = track.samples;
  for (let i = 0; i < s.length; i++) {
    const dx = s[i].x - x;
    const dy = s[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; bestIdx = i; }
  }
  const p = s[bestIdx];
  // Signed lateral offset: positive = left of travel direction.
  const nx = -(p.y - y);
  const ny = (p.x - x);
  const px = -Math.sin(p.angle);
  const py = Math.cos(p.angle);
  const lateral = nx * px + ny * py;
  return { index: bestIdx, dist: Math.sqrt(bestD2), lateral, point: p };
}

/** Centreline point at a given distance along the lap (wraps). */
export function pointAtDistance(track, d) {
  const s = track.samples;
  const len = track.length;
  d = ((d % len) + len) % len;
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].dist <= d) lo = mid; else hi = mid - 1;
  }
  const a = s[lo];
  const b = s[(lo + 1) % s.length];
  const segLen = (b.dist - a.dist + len) % len || 1;
  const t = Math.min(1, Math.max(0, (d - a.dist) / segLen));
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    angle: a.angle,
    curv: a.curv,
    index: lo,
  };
}

/** Target speed (px/s) for a given corner curvature — slow for the hairpin. */
export function cornerSpeed(curv) {
  // curv ~0.0005 on straights, ~0.012 in the hairpin.
  const c = Math.min(1, curv / 0.012);
  return 540 - 300 * c * c;
}

/** Grid slots: 4 cars, two columns, behind the start line. */
export function gridSlot(track, slot) {
  const col = slot % 2;
  const row = Math.floor(slot / 2);
  const back = 52 + row * 62;
  const lat = col === 0 ? -24 : 24;
  const p = pointAtDistance(track, track.length - back);
  const px = -Math.sin(p.angle);
  const py = Math.cos(p.angle);
  return { x: p.x + px * lat, y: p.y + py * lat, angle: p.angle };
}
