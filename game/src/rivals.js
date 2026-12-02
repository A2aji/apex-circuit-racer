// rivals.js — the 3 AI rivals: follow-the-line driving, per-corner target
// speeds, per-car skill and lateral offsets, rubber-banding, positions.

import { pointAtDistance, cornerSpeed, nearestSample } from './track.js';
import { createCar, KMH } from './car.js';

const RIVAL_DEFS = [
  { name: 'VEX', color: '#2f7bff', accent: '#bfe0ff', number: 7, skill: 0.97, lateral: -20 },
  { name: 'NOVA', color: '#22b573', accent: '#c8ffe2', number: 12, skill: 0.93, lateral: 18 },
  { name: 'ORION', color: '#b04dff', accent: '#ecd6ff', number: 23, skill: 0.90, lateral: 0 },
];

export function createRivals(track, gridSlots) {
  return RIVAL_DEFS.map((def, i) => {
    const slot = gridSlots[i];
    const car = createCar({
      name: def.name, color: def.color, accent: def.accent, number: def.number,
      x: slot.x, y: slot.y, angle: slot.angle,
      ai: true, skill: def.skill, lateral: def.lateral,
    });
    car.targetSpeed = 400;
    return car;
  });
}

/**
 * One AI step: steer toward a lookahead point on the centreline, brake for
 * corners, keep a small lateral offset so rivals don't stack. Rubber-banding
 * keeps the field within a bounded gap of the player.
 */
export function stepRival(car, track, dt, player, fx) {
  const near = nearestSample(track, car.x, car.y);
  const rawDelta = near.point.dist - car.prevProgress;
  let delta = rawDelta;
  if (delta > track.length / 2) delta -= track.length;
  else if (delta < -track.length / 2) delta += track.length;
  car.dist += delta;
  car.prevProgress = near.point.dist;
  car.progress = near.point.dist;
  car.totalProgress = car.dist;
  car.offTrack = near.dist > track.halfWidth + 4;

  // Lookahead grows with speed; aim at the centreline plus lateral offset.
  const look = 90 + Math.abs(car.speed) * 0.35;
  const ahead = pointAtDistance(track, near.point.dist + look);
  const px = -Math.sin(ahead.angle);
  const py = Math.cos(ahead.angle);
  const tx = ahead.x + px * car.lateral;
  const ty = ahead.y + py * car.lateral;

  // Steering: angle to the target point.
  const dx = tx - car.x;
  const dy = ty - car.y;
  const want = Math.atan2(dy, dx);
  let diff = want - car.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const steer = Math.max(-1, Math.min(1, diff * 2.2));
  car.angle += steer * 2.3 * Math.min(1, Math.abs(car.speed) / 240) * Math.sign(car.speed || 1) * dt;

  // Target speed from the corner ahead, scaled by skill.
  const corner = pointAtDistance(track, near.point.dist + 150);
  let target = cornerSpeed(corner.curv) * car.skill;

  // Rubber-banding: rivals behind the player speed up, ahead slow down.
  if (player && !player.finished) {
    const gap = car.totalProgress - player.totalProgress;
    if (gap < -450) target *= 1.09;
    else if (gap > 450) target *= 0.90;
  }
  car.targetSpeed = target;

  // Longitudinal control.
  if (car.speed < target) car.speed += 400 * dt;
  else car.speed -= 620 * dt;
  if (car.offTrack) car.speed -= car.speed * 1.2 * dt;
  car.speed = Math.max(0, Math.min(525, car.speed));

  car.vx = Math.cos(car.angle) * car.speed;
  car.vy = Math.sin(car.angle) * car.speed;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // A rival that slides wide leaves a faint skid.
  if (Math.abs(steer) > 0.9 && car.speed > 330 && Math.random() < dt * 8) {
    const bx = car.x - Math.cos(car.angle) * 20;
    const by = car.y - Math.sin(car.angle) * 20;
    fx.skids.push({ x1: bx, y1: by, x2: bx - car.vx * 0.03, y2: by - car.vy * 0.03, a: 0.3 });
  }

  car.x = Math.max(30, Math.min(1570, car.x));
  car.y = Math.max(30, Math.min(870, car.y));
}

/** Rank all cars by lap then progress; returns position (1-based) per car. */
export function computePositions(cars) {
  const order = [...cars].sort((a, b) => b.totalProgress - a.totalProgress);
  const pos = new Map();
  order.forEach((c, i) => pos.set(c, i + 1));
  return pos;
}

/** Lap-crossing check shared by player and rivals. Returns true on lap up.
 * A lap completes when the car's continuous distance crosses the next whole
 * lap boundary, and only after it passed the mid-lap checkpoint (so cutting
 * across the start line, or the line at the race start, counts nothing). */
export function checkLapCrossing(car, track, now) {
  const L = track.length;
  const inLap = ((car.dist % L) + L) % L;
  if (inLap > L * 0.45 && inLap < L * 0.65) car.checkpoint = true;
  if (car.dist >= car.nextLapAt && car.checkpoint) {
    car.nextLapAt += L;
    car.checkpoint = false;
    return true;
  }
  return false;
}

export function kmhOf(car) { return Math.round(Math.abs(car.speed) * KMH); }
