// game.js — race flow: menu -> countdown -> racing -> finish, lap timing,
// input, pause, HUD updates. Owns the main loop and the world state.

import { buildTrack, gridSlot, nearestSample, pointAtDistance } from './track.js';
import { createCar, stepCar, TOP_SPEED } from './car.js';
import { createRivals, stepRival, computePositions, checkLapCrossing, kmhOf } from './rivals.js';
import { buildTrackEdges, drawWorld, drawMinimap } from './render.js';
import { AudioEngine } from './audio.js';
import { poseShot } from './shots.js';

export const TOTAL_LAPS = 3;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t * 1000) % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export class Game {
  constructor(canvas, hud) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hud = hud;
    this.audio = new AudioEngine();
    this.track = buildTrack();
    this.edges = buildTrackEdges(this.track);
    this.trees = this.makeTrees();
    this.skids = [];
    this.smoke = [];
    this.dust = [];
    this.fx = { skids: this.skids, smoke: this.smoke, dust: this.dust };
    this.input = { up: false, down: false, left: false, right: false, handbrake: false };
    this.state = 'menu';
    this.time = 0;
    this.raceTime = 0;
    this.lapStart = 0;
    this.countT = 0;
    this.countStep = -1;
    this.shake = 0;
    this.flash = null; // {text, until}
    this.flashUntil = 0;
    this.resultsShown = false;
    this.frozen = false; // shot mode: render a posed frame, no simulation
    this.muted = false;
    this.setupGrid();
    this.bindInput();
    this.showOverlay('menu');
  }

  makeTrees() {
    const rnd = mulberry32(20261202);
    const trees = [];
    const shades = ['#2c7a35', '#2f8a3a', '#276b30', '#358f3f'];
    let guard = 0;
    while (trees.length < 42 && guard++ < 600) {
      const x = 60 + rnd() * 1480;
      const y = 60 + rnd() * 780;
      // Keep off the track, the pond and the grandstand.
      if (nearestSample(this.track, x, y).dist < 105) continue;
      const dx = (x - 520) / 150;
      const dy = (y - 430) / 92;
      if (dx * dx + dy * dy < 1) continue;
      if (x > 480 && x < 1120 && y > 815 && y < 880) continue;
      if (trees.some((t) => Math.hypot(t.x - x, t.y - y) < 46)) continue;
      trees.push({ x, y, r: 13 + rnd() * 9, shade: shades[Math.floor(rnd() * shades.length)] });
    }
    return trees;
  }

  setupGrid() {
    const slots = [0, 1, 2, 3].map((i) => gridSlot(this.track, i));
    this.gridSlots = slots;
    // Player starts at the back (P4) — the race is about fighting forward.
    this.player = createCar({
      name: 'YOU', color: '#ff7a1a', accent: '#ffd166', number: 1,
      x: slots[3].x, y: slots[3].y, angle: slots[3].angle,
    });
    this.rivals = createRivals(this.track, [slots[0], slots[1], slots[2]]);
    this.cars = [this.player, ...this.rivals];
    // Continuous distance: the grid sits before the start line, so every car
    // starts a little behind distance zero (negative dist, first lap ends at
    // one whole lap length).
    for (const c of this.cars) {
      const near = nearestSample(this.track, c.x, c.y);
      c.prevProgress = near.point.dist;
      c.progress = near.point.dist;
      c.dist = near.point.dist - this.track.length;
      c.totalProgress = c.dist;
      c.nextLapAt = this.track.length;
      c.checkpoint = false;
    }
  }

  // ---- overlays -----------------------------------------------------------
  showOverlay(name) {
    for (const key of ['menu', 'countdown', 'pause', 'results']) {
      this.hud.overlays[key].classList.toggle('hidden', key !== name);
    }
    if (name === null) {
      for (const key of ['menu', 'countdown', 'pause', 'results']) {
        this.hud.overlays[key].classList.add('hidden');
      }
    }
  }

  setFlash(text, seconds = 1.6) {
    this.hud.center.textContent = text;
    this.hud.center.classList.remove('hidden');
    this.flashUntil = this.time + seconds;
  }

  clearFlash() {
    this.hud.center.classList.add('hidden');
  }

  // ---- flow ---------------------------------------------------------------
  startCountdown() {
    this.setupGrid();
    this.skids.length = 0;
    this.smoke.length = 0;
    this.dust.length = 0;
    this.raceTime = 0;
    this.lapStart = 0;
    this.countT = 0;
    this.countStep = -1;
    this.resultsShown = false;
    this.state = 'countdown';
    this.showOverlay('countdown');
    this.audio.ensure();
  }

  toMenu() {
    this.setupGrid();
    this.state = 'menu';
    this.showOverlay('menu');
  }

  pause() {
    if (this.state !== 'racing') return;
    this.state = 'paused';
    this.showOverlay('pause');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'racing';
    this.showOverlay(null);
  }

  resetToTrack() {
    if (this.state !== 'racing') return;
    const near = nearestSample(this.track, this.player.x, this.player.y);
    this.player.x = near.point.x;
    this.player.y = near.point.y;
    this.player.angle = near.point.angle;
    this.player.speed = 0;
    this.player.vx = 0;
    this.player.vy = 0;
  }

  finishRace() {
    this.player.finished = true;
    this.player.finishTime = this.raceTime;
    this.state = 'finished';
    this.audio.fanfare();
    this.setFlash('FINISH!', 2.2);
    const pos = computePositions(this.cars).get(this.player);
    setTimeout(() => this.showResults(pos), 1400);
  }

  showResults(pos) {
    if (this.resultsShown) return;
    this.resultsShown = true;
    const laps = this.player.lapTimes;
    this.hud.resTime.textContent = fmtTime(this.player.finishTime);
    this.hud.resBest.textContent = fmtTime(this.player.bestLap);
    this.hud.resPos.textContent = `P${pos} / 4`;
    this.hud.resLaps.innerHTML = laps
      .map((t, i) => `<div class="res-lap"><span>Lap ${i + 1}</span><span>${fmtTime(t)}</span></div>`)
      .join('');
    this.showOverlay('results');
  }

  onLapCrossed(car, now) {
    const lapTime = now - this.lapStart;
    if (car === this.player) {
      car.lapTimes.push(lapTime);
      car.lastLap = lapTime;
      if (car.bestLap == null || lapTime < car.bestLap) car.bestLap = lapTime;
      if (car.lap >= TOTAL_LAPS) {
        this.finishRace();
      } else {
        car.lap += 1;
        this.lapStart = now;
        if (car.lap === TOTAL_LAPS) this.setFlash('FINAL LAP', 1.8);
        else this.setFlash(`LAP ${car.lap}`, 1.2);
      }
    } else {
      car.lap += 1;
    }
  }

  // ---- input --------------------------------------------------------------
  bindInput() {
    const keymap = {
      ArrowUp: 'up', KeyW: 'up',
      ArrowDown: 'down', KeyS: 'down',
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
      Space: 'handbrake',
    };
    window.addEventListener('keydown', (e) => {
      if (keymap[e.code] !== undefined) {
        this.input[keymap[e.code]] = true;
        e.preventDefault();
      }
      this.audio.ensure();
      if (e.code === 'Enter') {
        if (this.state === 'menu') this.startCountdown();
        else if (this.state === 'finished' && this.resultsShown) this.startCountdown();
      }
      if (e.code === 'KeyR') this.resetToTrack();
      if (e.code === 'KeyM') this.toggleMute();
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (this.state === 'racing') this.pause();
        else if (this.state === 'paused') this.resume();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (keymap[e.code] !== undefined) this.input[keymap[e.code]] = false;
    });
    const on = (el, fn) => el && el.addEventListener('click', () => { this.audio.ensure(); fn(); });
    on(this.hud.btnStart, () => this.startCountdown());
    on(this.hud.btnAgain, () => this.startCountdown());
    on(this.hud.btnMenu, () => this.toMenu());
    on(this.hud.btnResume, () => this.resume());
    on(this.hud.btnQuit, () => this.toMenu());
    on(this.hud.btnMute, () => this.toggleMute());
  }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    this.hud.btnMute.textContent = this.muted ? 'SOUND: OFF' : 'SOUND: ON';
  }

  // ---- update -------------------------------------------------------------
  update(dt) {
    this.time += dt;
    if (this.state === 'countdown') {
      this.countT += dt;
      const step = Math.floor(this.countT / 0.75);
      if (step !== this.countStep && step <= 3) {
        this.countStep = step;
        const lights = this.hud.countLights;
        [...lights.children].forEach((el, i) => el.classList.toggle('on', i <= step));
        if (step < 3) {
          this.hud.countNum.textContent = String(3 - step);
          this.audio.countBeep(false);
        } else {
          this.hud.countNum.textContent = 'GO!';
          this.audio.countBeep(true);
        }
      }
      if (this.countT >= 3.0) {
        this.state = 'racing';
        this.showOverlay(null);
        this.raceTime = 0;
        this.lapStart = 0;
        this.player.lapStart = 0;
        for (const c of this.cars) c.checkpoint = false;
      }
      return;
    }
    if (this.state !== 'racing') {
      // Menu / paused / finished: keep the world still, fade effects only.
      this.ageEffects(dt);
      return;
    }
    this.raceTime += dt;

    stepCar(this.player, this.input, this.track, dt, this.fx);
    for (const r of this.rivals) stepRival(r, this.track, dt, this.player, this.fx);

    // Lap crossings.
    for (const c of this.cars) {
      if (checkLapCrossing(c, this.track, this.raceTime)) this.onLapCrossed(c, this.raceTime);
    }
    if (this.state !== 'racing') return; // finished inside onLapCrossed

    // Barrier scrape shakes the view.
    if (this.player.scrape > 0.3) this.shake = 12;
    this.shake = Math.max(0, this.shake - dt * 30);

    this.audio.setEngine(
      Math.abs(this.player.speed) / TOP_SPEED,
      this.input.up ? 1 : 0,
      this.player.drifting,
    );

    this.ageEffects(dt);
    this.updateHud();
    if (this.time > this.flashUntil) this.clearFlash();
  }

  ageEffects(dt) {
    for (let i = this.skids.length - 1; i >= 0; i--) {
      this.skids[i].a -= dt * 0.07;
      if (this.skids[i].a <= 0) this.skids.splice(i, 1);
    }
    if (this.skids.length > 700) this.skids.splice(0, this.skids.length - 700);
    for (const arr of [this.smoke, this.dust]) {
      for (let i = arr.length - 1; i >= 0; i--) {
        arr[i].life -= dt;
        arr[i].r += dt * 26;
        if (arr[i].life <= 0) arr.splice(i, 1);
      }
    }
  }

  updateHud() {
    const pos = computePositions(this.cars).get(this.player);
    this.hud.lap.textContent = `LAP ${Math.min(this.player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`;
    this.hud.pos.textContent = `P${pos}/4`;
    this.hud.speed.textContent = String(kmhOf(this.player));
    this.hud.time.textContent = fmtTime(this.raceTime);
    this.hud.lapTime.textContent = fmtTime(this.raceTime - this.lapStart);
    this.hud.best.textContent = fmtTime(this.player.bestLap);
    this.hud.wrongWay.classList.toggle('hidden', !this.player.wrongWay);
    drawMinimap(this.hud.minimap, {
      track: this.track, player: this.player, rivals: this.rivals,
    });
  }

  // ---- render / loop ------------------------------------------------------
  render() {
    drawWorld(this.ctx, {
      track: this.track, edges: this.edges, player: this.player, rivals: this.rivals,
      skids: this.skids, smoke: this.smoke, dust: this.dust,
      trees: this.trees, time: this.time, shake: this.shake,
    });
    if (this.state === 'racing' || this.state === 'countdown') this.updateHud();
  }

  frame(now) {
    const dt = Math.min(0.05, (now - (this.lastNow ?? now)) / 1000 || 0.016);
    this.lastNow = now;
    if (!this.frozen) this.update(dt);
    this.render();
    requestAnimationFrame((t) => this.frame(t));
  }

  start() {
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Deterministic screenshot pose (?shot=start|play|drift|end). */
  applyShot(name) {
    this.frozen = true;
    poseShot(this, name);
    this.render();
  }
}
