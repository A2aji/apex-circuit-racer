// main.js — bootstrap: canvas setup, HUD wiring, shot mode, start the loop.

import { Game } from './game.js';

const canvas = document.getElementById('game-canvas');

function el(id) { return document.getElementById(id); }

const hud = {
  lap: el('hud-lap'),
  pos: el('hud-pos'),
  speed: el('hud-speed'),
  time: el('hud-time'),
  lapTime: el('hud-laptime'),
  best: el('hud-best'),
  center: el('hud-center'),
  wrongWay: el('hud-wrongway'),
  minimap: el('hud-minimap'),
  countNum: el('count-num'),
  countLights: el('count-lights'),
  resTime: el('res-time'),
  resBest: el('res-best'),
  resPos: el('res-pos'),
  resLaps: el('res-laps'),
  btnStart: el('btn-start'),
  btnAgain: el('btn-again'),
  btnMenu: el('btn-menu'),
  btnResume: el('btn-resume'),
  btnQuit: el('btn-quit'),
  btnMute: el('btn-mute'),
  overlays: {
    menu: el('overlay-menu'),
    countdown: el('overlay-countdown'),
    pause: el('overlay-pause'),
    results: el('overlay-results'),
  },
};

const game = new Game(canvas, hud);
game.start();

// Deterministic screenshot scenes: ?shot=start|play|drift|end
const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
if (shot) {
  // Let the first frame settle, then pose the frozen scene.
  requestAnimationFrame(() => game.applyShot(shot));
}
