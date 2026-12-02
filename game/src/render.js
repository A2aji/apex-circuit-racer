// render.js — draws Sunset Loop: grass, track, kerbs, scenery, cars,
// skid marks, particles, speed lines and the minimap. All art is code.

import { WORLD_W, WORLD_H, TYRE_STACKS, POND, START_POINT } from './track.js';
import { KMH } from './car.js';

const SCALE = 0.8; // world 1600x900 fits canvas 1280x720 exactly.

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Precompute the asphalt outline (left edge forward, right edge back). */
export function buildTrackEdges(track) {
  const left = [];
  const right = [];
  for (const s of track.samples) {
    const nx = -Math.sin(s.angle);
    const ny = Math.cos(s.angle);
    left.push({ x: s.x + nx * track.halfWidth, y: s.y + ny * track.halfWidth });
    right.push({ x: s.x - nx * track.halfWidth, y: s.y - ny * track.halfWidth });
  }
  return { left, right };
}

function traceEdges(ctx, edges) {
  ctx.beginPath();
  ctx.moveTo(edges.left[0].x, edges.left[0].y);
  for (const p of edges.left) ctx.lineTo(p.x, p.y);
  for (let i = edges.right.length - 1; i >= 0; i--) ctx.lineTo(edges.right[i].x, edges.right[i].y);
  ctx.closePath();
}

function drawGrass(ctx) {
  // Mow stripes: alternating green bands across the whole world.
  const bands = 12;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#3f9e4d' : '#379144';
    ctx.fillRect(0, (WORLD_H / bands) * i, WORLD_W, WORLD_H / bands + 1);
  }
  // Subtle vignette so the edges feel like dusk.
  const g = ctx.createRadialGradient(800, 450, 300, 800, 450, 1100);
  g.addColorStop(0, 'rgba(255,170,80,0)');
  g.addColorStop(1, 'rgba(60,20,60,0.28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
}

function drawPond(ctx) {
  ctx.save();
  ctx.translate(POND.x, POND.y);
  ctx.fillStyle = '#2f7fc9';
  ctx.beginPath();
  ctx.ellipse(0, 0, POND.rx, POND.ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.ellipse(-30, -14, 52, 22, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#c9b078';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(0, 0, POND.rx + 4, POND.ry + 4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawTrack(ctx, track, edges) {
  // Asphalt.
  traceEdges(ctx, edges);
  ctx.fillStyle = '#3a3d46';
  ctx.fill();
  // Inner shading: slightly lighter centre ribbon.
  ctx.save();
  traceEdges(ctx, edges);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 26;
  ctx.beginPath();
  track.samples.forEach((s, i) => { if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y); });
  ctx.closePath();
  ctx.stroke();
  // Edge lines.
  ctx.strokeStyle = '#f5f5f5';
  ctx.lineWidth = 3;
  ctx.beginPath();
  edges.left.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  edges.right.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // Kerbs: red/white blocks on the outside of sharp corners.
  const s = track.samples;
  for (let i = 0; i < s.length; i += 2) {
    const prev = s[(i - 1 + s.length) % s.length];
    const next = s[(i + 1) % s.length];
    let da = next.angle - prev.angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    const curv = Math.abs(da) / Math.max(1, Math.hypot(next.x - prev.x, next.y - prev.y));
    if (curv < 0.004) continue;
    const side = da > 0 ? 1 : -1; // outside of the corner
    const p = s[i];
    const nx = -Math.sin(p.angle) * side;
    const ny = Math.cos(p.angle) * side;
    const bx = p.x + nx * (track.halfWidth + 5);
    const by = p.y + ny * (track.halfWidth + 5);
    ctx.fillStyle = (Math.floor(i / 2) % 2 === 0) ? '#e63946' : '#f8f8f8';
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(p.angle);
    ctx.fillRect(-7, -7, 14, 14);
    ctx.restore();
  }

  // Checkered start/finish line across the track at START_POINT.
  const sp = track.samples[0];
  const nx = -Math.sin(sp.angle);
  const ny = Math.cos(sp.angle);
  const cell = 11.5;
  for (let r = -2; r < 2; r++) {
    for (let c = 0; c < 8; c++) {
      const off = -track.halfWidth + c * cell;
      ctx.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#ffffff';
      ctx.fillRect(sp.x + nx * off - 4, sp.y + ny * off - 4, 8, cell);
    }
  }
  void START_POINT;
}

function drawGantry(ctx, track) {
  const sp = track.samples[0];
  const nx = -Math.sin(sp.angle);
  const ny = Math.cos(sp.angle);
  ctx.save();
  ctx.translate(sp.x, sp.y);
  ctx.rotate(sp.angle + Math.PI / 2);
  // Posts.
  ctx.fillStyle = '#22252c';
  ctx.fillRect(-52, -8, 8, 16);
  ctx.fillRect(44, -8, 8, 16);
  // Banner.
  ctx.fillStyle = '#ff7a1a';
  roundRect(ctx, -46, -14, 92, 12, 4);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX CIRCUIT', 0, -8);
  ctx.restore();
}

function drawTyreStacks(ctx) {
  for (const s of TYRE_STACKS) {
    ctx.fillStyle = '#1c1e24';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3d414d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r - 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.arc(s.x - 4, s.y - 4, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTrees(ctx, trees) {
  for (const t of trees) {
    ctx.fillStyle = '#5a3d22';
    ctx.fillRect(t.x - 3, t.y - 3, 6, 8);
    ctx.fillStyle = t.shade;
    ctx.beginPath();
    ctx.arc(t.x, t.y - 6, t.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath();
    ctx.arc(t.x - t.r * 0.3, t.y - 6 - t.r * 0.35, t.r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawGrandstand(ctx) {
  // Beside the start straight, below the track.
  ctx.save();
  ctx.translate(800, 848);
  ctx.fillStyle = '#2b2e38';
  roundRect(ctx, -300, -22, 600, 44, 6);
  ctx.fill();
  const seatColors = ['#e63946', '#ffd166', '#2f7bff', '#f8f8f8'];
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 46; i++) {
      ctx.fillStyle = seatColors[(i + row) % seatColors.length];
      ctx.fillRect(-288 + i * 12.6, -16 + row * 12, 9, 8);
    }
  }
  ctx.fillStyle = '#ff7a1a';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SUNSET LOOP  •  GRANDSTAND', 0, 34);
  ctx.restore();
}

function drawSkids(ctx, skids) {
  ctx.lineCap = 'round';
  for (const s of skids) {
    ctx.strokeStyle = `rgba(20,20,22,${s.a.toFixed(2)})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }
}

function drawParticles(ctx, smoke, dust) {
  for (const p of smoke) {
    ctx.fillStyle = `rgba(230,230,230,${(0.5 * p.life / p.max).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const p of dust) {
    ctx.fillStyle = `rgba(210,180,120,${(0.45 * p.life / p.max).toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCar(ctx, car, isPlayer, time) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(2, 4, 30, 19, 0, 0, Math.PI * 2);
  ctx.fill();
  // Scrape flash ring.
  if (car.scrape > 0) {
    ctx.strokeStyle = `rgba(255,220,80,${(car.scrape * 2.4).toFixed(2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 0, 32, 21, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Body.
  ctx.fillStyle = car.color;
  roundRect(ctx, -27, -17, 54, 34, 9);
  ctx.fill();
  // Nose stripe + roof.
  ctx.fillStyle = car.accent;
  ctx.fillRect(-4, -17, 8, 34);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  roundRect(ctx, -8, -12, 22, 24, 5);
  ctx.fill();
  // Windshield (front) and rear window.
  ctx.fillStyle = '#bfe6ff';
  roundRect(ctx, 14, -11, 7, 22, 3);
  ctx.fill();
  ctx.fillStyle = '#1d2b3a';
  roundRect(ctx, -24, -11, 6, 22, 3);
  ctx.fill();
  // Rear wing.
  ctx.fillStyle = '#22252c';
  ctx.fillRect(-29, -19, 5, 38);
  // Headlights.
  ctx.fillStyle = '#fff8c0';
  ctx.beginPath();
  ctx.arc(25, -10, 2.6, 0, Math.PI * 2);
  ctx.arc(25, 10, 2.6, 0, Math.PI * 2);
  ctx.fill();
  // Number.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(2, 0, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.number), 2, 0.5);
  // Player marker: chevron above the car.
  if (isPlayer) {
    const bob = Math.sin(time * 4) * 3;
    ctx.fillStyle = '#ff7a1a';
    ctx.beginPath();
    ctx.moveTo(0, -30 + bob);
    ctx.lineTo(-8, -40 + bob);
    ctx.lineTo(8, -40 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
}

function drawSpeedLines(ctx, player) {
  const kmh = Math.abs(player.speed) * KMH;
  if (kmh < 150) return;
  const strength = Math.min(1, (kmh - 150) / 60);
  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${(0.35 * strength).toFixed(2)})`;
  ctx.lineWidth = 2;
  const cx = 800;
  const cy = 450;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.3;
    const r1 = 560;
    const r2 = 560 + 60 + (i % 3) * 26;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    ctx.stroke();
  }
  ctx.restore();
}

/** Full world frame. `state` carries track, edges, cars, fx, trees, shake, time. */
export function drawWorld(ctx, state) {
  const { track, edges, player, rivals, skids, smoke, dust, trees, time } = state;
  ctx.save();
  ctx.scale(SCALE, SCALE);
  if (state.shake > 0.5) {
    ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  }
  drawGrass(ctx);
  drawPond(ctx);
  drawTrack(ctx, track, edges);
  drawGantry(ctx, track);
  drawSkids(ctx, skids);
  drawTyreStacks(ctx);
  drawTrees(ctx, trees);
  drawGrandstand(ctx);
  for (const r of rivals) drawCar(ctx, r, false, time);
  drawCar(ctx, player, true, time);
  drawParticles(ctx, smoke, dust);
  drawSpeedLines(ctx, player);
  ctx.restore();
}

/** Minimap: track outline + a dot per car. */
export function drawMinimap(canvas, state) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(10,14,20,0.72)';
  roundRect(ctx, 0, 0, w, h, 8);
  ctx.fill();
  const sx = (w - 16) / WORLD_W;
  const sy = (h - 16) / WORLD_H;
  ctx.save();
  ctx.translate(8, 8);
  ctx.strokeStyle = '#e8e8e8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  state.track.samples.forEach((s, i) => {
    const x = s.x * sx;
    const y = s.y * sy;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();
  const dot = (car, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(car.x * sx, car.y * sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.stroke();
  };
  for (const r of state.rivals) dot(r, r.color, 4);
  dot(state.player, '#ff7a1a', 5.5);
  ctx.restore();
}
