// shots.js — deterministic screenshot scenes (?shot=start|play|drift|end).
// Each pose sets exact car positions, HUD values and effects, then the game
// renders the frozen frame. No randomness: the same query always looks same.

import { nearestSample, pointAtDistance } from './track.js';
import { fmtTime } from './game.js';

/** Seed a curved trail of skid marks behind a car, along the track. */
function seedSkids(game, car, count, spread) {
  const near = nearestSample(game.track, car.x, car.y);
  for (let i = 1; i <= count; i++) {
    const back = pointAtDistance(game.track, near.point.dist - i * 16);
    const nx = -Math.sin(back.angle);
    const ny = Math.cos(back.angle);
    const ahead = pointAtDistance(game.track, near.point.dist - (i - 1) * 16);
    for (const side of [-1, 1]) {
      game.skids.push({
        x1: back.x + nx * 11 * side, y1: back.y + ny * 11 * side,
        x2: ahead.x + nx * 11 * side, y2: ahead.y + ny * 11 * side,
        a: 0.5 - (i / count) * 0.2,
      });
    }
    if (i % 3 === 0) {
      game.smoke.push({
        x: back.x + (spread ? (i % 2 ? 14 : -14) : 0),
        y: back.y, r: 10 + i * 0.7, life: 0.8, max: 0.9,
      });
    }
  }
}

/** Place a car on the track at the sample nearest (x, y), facing travel. */
function placeOnTrack(game, car, x, y, angleOffset = 0, speed = 0) {
  const near = nearestSample(game.track, x, y);
  car.x = near.point.x;
  car.y = near.point.y;
  car.angle = near.point.angle + angleOffset;
  car.speed = speed;
  car.vx = Math.cos(car.angle) * speed;
  car.vy = Math.sin(car.angle) * speed;
  car.progress = near.point.dist;
  car.totalProgress = (car.lap - 1) * game.track.length + near.point.dist;
  car.dist = car.totalProgress;
  car.nextLapAt = car.lap * game.track.length;
  car.prevProgress = car.progress;
  return near;
}

function setHudRace(game, lap, raceTime, lapStart, best) {
  game.raceTime = raceTime;
  game.lapStart = lapStart;
  game.player.lap = lap;
  game.player.bestLap = best;
  game.player.lastLap = best;
  game.updateHud();
}

/** Sync a car's progress fields from its current position (frozen poses). */
function syncProgress(game, car) {
  const near = nearestSample(game.track, car.x, car.y);
  car.progress = near.point.dist;
  car.dist = near.point.dist - game.track.length;
  car.totalProgress = car.dist;
  car.nextLapAt = game.track.length;
  car.prevProgress = car.progress;
}

export function poseShot(game, name) {
  const hud = game.hud;
  if (name === 'start') {
    // Grid at the lights: countdown showing 3, first light on.
    game.state = 'countdown';
    game.countStep = 0;
    game.countT = 0.1;
    hud.countNum.textContent = '3';
    [...hud.countLights.children].forEach((el, i) => el.classList.toggle('on', i === 0));
    game.showOverlay('countdown');
    game.player.lap = 1;
    // Rivals sit ahead on the grid; the player starts last (P4).
    for (const c of game.cars) syncProgress(game, c);
    game.player.totalProgress -= 60;
    game.player.dist = game.player.totalProgress;
    setHudRace(game, 1, 0, 0, null);
    game.hud.lap.textContent = 'LAP 1/3';
    game.hud.pos.textContent = 'P4/4';
    game.hud.speed.textContent = '0';
    game.hud.time.textContent = '0:00.000';
    return;
  }

  if (name === 'play') {
    // Cover: mid-race, lap 2, player hard into the hairpin entry (the
    // tightest corner) with skids, 142 km/h, P2, one rival just ahead.
    game.state = 'racing';
    game.showOverlay(null);
    game.player.lap = 2;
    game.player.lapTimes = [11.820];
    placeOnTrack(game, game.player, 1425, 175, 0, 355);
    seedSkids(game, game.player, 14, true);
    const [r0, r1, r2] = game.rivals;
    r0.lap = 2;
    placeOnTrack(game, r0, 1300, 130, 0, 380); // just ahead, over the hairpin top
    r1.lap = 2;
    placeOnTrack(game, r1, 1505, 420, 0, 340); // behind, climbing the right side
    r2.lap = 2;
    placeOnTrack(game, r2, 1470, 640, 0, 360); // further back, right side
    // Force the position order: r0 ahead of the player.
    r0.totalProgress = game.player.totalProgress + 260;
    r1.totalProgress = game.player.totalProgress - 180;
    r2.totalProgress = game.player.totalProgress - 700;
    for (const c of game.cars) c.dist = c.totalProgress;
    setHudRace(game, 2, 23.410, 11.820, 11.820);
    game.hud.pos.textContent = 'P2/4';
    game.hud.speed.textContent = '142';
    return;
  }

  if (name === 'drift') {
    // Action: player drifting through the S-curve with smoke, overtaking.
    game.state = 'racing';
    game.showOverlay(null);
    game.player.lap = 1;
    game.player.drifting = true;
    placeOnTrack(game, game.player, 700, 260, 0.55, 300);
    seedSkids(game, game.player, 18, true);
    const [r0, r1, r2] = game.rivals;
    r0.lap = 1;
    placeOnTrack(game, r0, 660, 240, 0.1, 310); // side by side, being passed
    r1.lap = 1;
    placeOnTrack(game, r1, 900, 175, 0, 330);
    r2.lap = 1;
    placeOnTrack(game, r2, 1150, 132, 0, 320);
    r0.totalProgress = game.player.totalProgress - 40;
    r1.totalProgress = game.player.totalProgress + 320;
    r2.totalProgress = game.player.totalProgress + 700;
    for (const c of game.cars) c.dist = c.totalProgress;
    setHudRace(game, 1, 8.632, 0, null);
    game.hud.pos.textContent = 'P3/4';
    game.hud.speed.textContent = '120';
    return;
  }

  if (name === 'end') {
    // Results screen after lap 3: P1, final time, best lap, per-lap times.
    game.state = 'finished';
    game.player.finished = true;
    game.player.lap = 3;
    game.player.lapTimes = [11.820, 11.050, 10.940];
    game.player.bestLap = 10.940;
    game.player.lastLap = 10.940;
    game.player.finishTime = 33.810;
    game.raceTime = 33.810;
    placeOnTrack(game, game.player, 760, 770, 0, 0); // crossing the line
    const [r0, r1, r2] = game.rivals;
    placeOnTrack(game, r0, 640, 770, 0, 0);
    placeOnTrack(game, r1, 560, 745, 0, 0);
    placeOnTrack(game, r2, 480, 795, 0, 0);
    setHudRace(game, 3, 33.810, 22.870, 10.940);
    game.hud.pos.textContent = 'P1/4';
    game.hud.speed.textContent = '0';
    game.hud.resTime.textContent = fmtTime(33.810);
    game.hud.resBest.textContent = fmtTime(10.940);
    game.hud.resPos.textContent = 'P1 / 4';
    game.hud.resLaps.innerHTML = [11.820, 11.050, 10.940]
      .map((t, i) => `<div class="res-lap"><span>Lap ${i + 1}</span><span>${fmtTime(t)}</span></div>`)
      .join('');
    game.showOverlay('results');
    return;
  }

  // Unknown ?shot=: fall back to the title menu.
  game.state = 'menu';
  game.showOverlay('menu');
}
