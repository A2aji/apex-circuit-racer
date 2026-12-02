// car.js — player car: arcade physics, drift, off-track drag, barrier bumps.
// Speed is in px/s; km/h shown in the HUD is speed * KMH (top speed ~210 km/h).

import { nearestSample, TYRE_STACKS } from './track.js';

export const KMH = 0.4;
export const TOP_SPEED = 525; // px/s ≈ 210 km/h
export const CAR_W = 34;
export const CAR_L = 54;

export function createCar(opts) {
  return {
    name: opts.name,
    color: opts.color,
    accent: opts.accent || '#ffffff',
    number: opts.number || 1,
    x: opts.x, y: opts.y, angle: opts.angle,
    vx: 0, vy: 0,
    speed: 0,            // forward speed along heading (px/s)
    steer: 0,            // smoothed steering input -1..1
    drifting: false,
    offTrack: false,
    scrape: 0,           // barrier-hit flash timer
    lap: 1,
    progress: 0,         // distance along the lap (0..length)
    dist: 0,             // continuous distance since the grid (negative pre-line)
    nextLapAt: 0,        // distance at which the next lap completes
    totalProgress: 0,    // == dist, for position ranking
    checkpoint: false,   // passed the mid-lap checkpoint this lap
    lapStart: 0,
    lapTimes: [],
    lastLap: null,
    bestLap: null,
    finished: false,
    finishTime: null,
    wrongWay: false,
    prevIndex: 0,
    ai: !!opts.ai,
    skill: opts.skill || 1,
    lateral: opts.lateral || 0,
  };
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/**
 * One physics step. `input` = {up, down, left, right, handbrake}.
 * `fx` collects visual effects: {skids: [], smoke: [], dust: []}.
 */
export function stepCar(car, input, track, dt, fx) {
  const near = nearestSample(track, car.x, car.y);
  const edge = track.halfWidth;
  car.offTrack = near.dist > edge + 4;
  // Continuous distance along the track (negative before the start line):
  // the lap counter must not collapse when a car crosses the line, so
  // positions rank on this, not on the wrapped sample distance.
  const rawDelta = near.point.dist - car.prevProgress;
  let delta = rawDelta;
  if (delta > track.length / 2) delta -= track.length;
  else if (delta < -track.length / 2) delta += track.length;
  car.dist += delta;
  car.prevProgress = near.point.dist;
  car.progress = near.point.dist;
  car.totalProgress = car.dist;

  // Wrong way: progress moved backwards a lot while moving forward.
  const idxDelta = near.index - car.prevIndex;
  const wrapped = Math.abs(idxDelta) > track.samples.length / 2
    ? idxDelta - Math.sign(idxDelta) * track.samples.length : idxDelta;
  car.wrongWay = car.speed > 60 && wrapped < -2;
  car.prevIndex = near.index;

  // Steering: less authority at high speed, none when stopped.
  const speedFactor = clamp(Math.abs(car.speed) / 260, 0, 1);
  const steerTarget = (input.left ? -1 : 0) + (input.right ? 1 : 0);
  car.steer += (steerTarget - car.steer) * Math.min(1, dt * 10);
  const steerAuthority = 2.5 * (1 - 0.55 * speedFactor);
  const dir = car.speed >= 0 ? 1 : -1;
  car.angle += car.steer * steerAuthority * speedFactor * dir * dt;

  // Longitudinal: strong low-end acceleration, tapering near top speed.
  const accel = 430 * (1 - clamp(car.speed / TOP_SPEED, 0, 1) * 0.72);
  if (input.up) car.speed += accel * dt;
  if (input.down) {
    if (car.speed > 20) car.speed -= 780 * dt;
    else car.speed -= 260 * dt; // reverse
  }
  if (!input.up && !input.down) car.speed -= car.speed * 0.35 * dt; // coast drag
  if (car.speed > 0) car.speed -= car.speed * 0.06 * dt; // air drag

  // Handbrake drift: rear slides, speed bleeds, skid marks + smoke spawn.
  const wantDrift = input.handbrake && Math.abs(car.speed) > 120;
  car.drifting = wantDrift;
  if (wantDrift) {
    car.speed -= car.speed * 0.22 * dt;
    car.angle += car.steer * 1.1 * speedFactor * dir * dt;
  }

  // Grass: heavy drag, lower top speed, dust puffs.
  if (car.offTrack) {
    car.speed -= car.speed * 1.5 * dt;
    if (Math.abs(car.speed) > 130) car.speed = 130 * Math.sign(car.speed);
    if (Math.random() < dt * 22) {
      fx.dust.push({ x: car.x, y: car.y, r: 5 + Math.random() * 6, life: 0.7, max: 0.7 });
    }
  }

  // Clamp speed.
  car.speed = clamp(car.speed, -130, TOP_SPEED);

  // Integrate: velocity along heading, with a little lateral slide when drifting.
  const fx0 = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const slide = car.drifting ? 0.55 : 0.92;
  const fwd = car.speed;
  const lat = (car.vx * -fy + car.vy * fx0) * (1 - slide);
  car.vx = fx0 * fwd + -fy * lat;
  car.vy = fy * fwd + fx0 * lat;
  const prevX = car.x;
  const prevY = car.y;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Skid marks: rear wheels while drifting or hard cornering.
  const hardCorner = Math.abs(car.steer) > 0.85 && Math.abs(car.speed) > 300;
  if (car.drifting || hardCorner) {
    const bx = car.x - fx0 * 20;
    const by = car.y - fy * 20;
    const px = -fy;
    const py = fx0;
    fx.skids.push({ x1: bx - px * 11, y1: by - py * 11, x2: prevX - fx0 * 20 - px * 11, y2: prevY - fy * 20 - py * 11, a: 0.55 });
    fx.skids.push({ x1: bx + px * 11, y1: by + py * 11, x2: prevX - fx0 * 20 + px * 11, y2: prevY - fy * 20 + py * 11, a: 0.55 });
    if (car.drifting && Math.random() < dt * 30) {
      fx.smoke.push({ x: bx, y: by, r: 6, life: 0.9, max: 0.9 });
    }
  }

  // Tyre-stack barriers: bounce back with a speed loss and a scrape flash.
  for (const s of TYRE_STACKS) {
    const dx = car.x - s.x;
    const dy = car.y - s.y;
    const d = Math.hypot(dx, dy);
    const min = s.r + 20;
    if (d < min && d > 0.01) {
      const nx = dx / d;
      const ny = dy / d;
      car.x = s.x + nx * min;
      car.y = s.y + ny * min;
      const vn = car.vx * nx + car.vy * ny;
      if (vn < 0) {
        car.vx -= 1.7 * vn * nx;
        car.vy -= 1.7 * vn * ny;
        // Recoil: the velocity is rebuilt from scalar speed each frame, so
        // the speed itself must reverse — otherwise the car grinds against
        // the stack forever instead of bouncing off it.
        car.speed = -Math.abs(car.speed) * 0.35;
        // Glance off: turn the nose toward the wall's tangent so the car
        // slides along the barrier instead of staying pinned against it.
        let tx = -ny;
        let ty = nx;
        if (tx * Math.cos(car.angle) + ty * Math.sin(car.angle) < 0) { tx = -tx; ty = -ty; }
        let da = Math.atan2(ty, tx) - car.angle;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        car.angle += da * 0.4;
        car.scrape = 0.35;
      }
    }
  }
  if (car.scrape > 0) car.scrape -= dt;

  // World bounds: soft bounce off the scenery edge.
  car.x = clamp(car.x, 30, 1570);
  car.y = clamp(car.y, 30, 870);
}
