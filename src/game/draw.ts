/** Canvas drawing for the game scene. Logical resolution is W×H; the canvas is scaled to fit. */
import type { Mode } from '../../shared/sim';

export const W = 360;
export const H = 240;
export const GRASS_TOP = 176;
export const SOIL_TOP = 192;
export const FEET_Y = 189;
export const BLADE_IDLE_Y = 22;
export const BLADE_HIT_Y = 168;

export interface Particle { x: number; y: number; vx: number; vy: number; age: number; life: number; color: string; size: number; g: number }
export interface FloatText { x: number; y: number; text: string; color: string; size: number; age: number; life: number }
export interface Decal { x: number; age: number; life: number; kind: 'hole' | 'crack' }

export interface TargetView {
  x: number; dir: -1 | 1; mode: Mode; stun: number /* 0..1 */; gt: number;
}
export interface Scene {
  gt: number; shake: number;
  shovelX: number; bladeY: number; aim: boolean; ringHalf: number; ringFlash: string | null;
  target: TargetView; particles: Particle[]; texts: FloatText[]; decals: Decal[];
}

/* -------------------------------------------------------------- background */
export function makeBackground(pxW: number, pxH: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = pxW; c.height = pxH;
  const g = c.getContext('2d')!; g.scale(pxW / W, pxH / H);
  const sky = g.createLinearGradient(0, 0, 0, GRASS_TOP);
  sky.addColorStop(0, '#2a62e0'); sky.addColorStop(0.55, '#3f95ee'); sky.addColorStop(1, '#8fd3ff');
  g.fillStyle = sky; g.fillRect(0, 0, W, GRASS_TOP + 2);
  // grass band
  const gr = g.createLinearGradient(0, GRASS_TOP, 0, SOIL_TOP);
  gr.addColorStop(0, '#7bd23a'); gr.addColorStop(0.25, '#4fae25'); gr.addColorStop(1, '#2f7d1a');
  g.fillStyle = gr; g.fillRect(0, GRASS_TOP, W, SOIL_TOP - GRASS_TOP);
  g.fillStyle = '#9be85a'; g.fillRect(0, GRASS_TOP, W, 2);
  // grass tufts
  g.fillStyle = '#5ec22d';
  for (let x = 6; x < W; x += 17) {
    const h = 5 + ((x * 7) % 4);
    g.beginPath(); g.moveTo(x - 3, GRASS_TOP + 1); g.lineTo(x, GRASS_TOP - h); g.lineTo(x + 1.5, GRASS_TOP + 1); g.fill();
    g.beginPath(); g.moveTo(x + 1, GRASS_TOP + 1); g.lineTo(x + 4.5, GRASS_TOP - h + 2); g.lineTo(x + 6, GRASS_TOP + 1); g.fill();
  }
  // soil
  const so = g.createLinearGradient(0, SOIL_TOP, 0, H);
  so.addColorStop(0, '#8a4a22'); so.addColorStop(1, '#6a3314');
  g.fillStyle = so; g.fillRect(0, SOIL_TOP, W, H - SOIL_TOP);
  g.fillStyle = '#5a2a10'; g.fillRect(0, SOIL_TOP, W, 2);
  g.fillStyle = 'rgba(60,25,8,0.55)';
  const spots: [number, number, number, number][] = [[28, 205, 13, 5], [96, 220, 16, 6], [150, 207, 11, 4], [215, 224, 15, 5], [262, 207, 13, 5], [322, 221, 14, 5], [58, 230, 9, 3], [186, 232, 10, 3], [300, 235, 8, 3]];
  for (const [x, y, rx, ry] of spots) { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = 'rgba(255,200,140,0.12)';
  for (let i = 0; i < 26; i++) { g.fillRect((i * 53) % W, SOIL_TOP + 6 + ((i * 29) % 40), 2, 2); }
  return c;
}

const CLOUDS = [{ x: 40, y: 58, s: 0.8, v: 0.004 }, { x: 250, y: 34, s: 1.1, v: 0.006 }, { x: 160, y: 98, s: 0.55, v: 0.003 }];
function cloud(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.save(); g.translate(x, y); g.scale(s, s);
  g.fillStyle = 'rgba(0,0,0,0.08)'; g.beginPath(); g.ellipse(2, 9, 26, 6, 0, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath();
  g.arc(-14, 2, 10, 0, 7); g.arc(0, -5, 14, 0, 7); g.arc(15, 1, 11, 0, 7); g.rect(-14, 2, 29, 9);
  g.fill(); g.restore();
}

/* ------------------------------------------------------------------ target */
function drawTarget(g: CanvasRenderingContext2D, t: TargetView) {
  const px = t.x * W;
  const dash = t.mode === 'dash', pause = t.mode === 'pause';
  const phase = t.gt * (dash ? 0.05 : 0.014);
  g.save();
  // ground shadow
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(px, FEET_Y + 2, 27, 4.5, 0, 0, 7); g.fill();
  // dash speed lines + dust
  if (dash) {
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.6; g.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const y = FEET_Y - 4 - i * 4, off = ((t.gt * 0.25 + i * 11) % 22);
      const x0 = px - t.dir * (30 + off);
      g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 - t.dir * 14, y); g.stroke();
    }
  }
  g.translate(px, FEET_Y);
  g.scale(t.dir, 1); // draw facing right
  const bob = pause ? Math.sin(t.gt * 0.006) * 0.7 : Math.sin(phase * 2) * 1.4;
  const sx = dash ? 1.16 : 1, sy = dash ? 0.88 : 1 - t.stun * 0.45;
  g.scale(sx, sy);
  g.translate(0, bob);
  // tail
  g.strokeStyle = '#4a3020'; g.lineWidth = 3; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-26, -6); g.quadraticCurveTo(-34, -10 + Math.sin(phase) * 3, -38, -5); g.stroke();
  // back paws
  g.fillStyle = '#3b271a';
  g.beginPath(); g.ellipse(-14 + Math.sin(phase * 2) * 4, -2, 6, 3.4, 0, 0, 7); g.fill();
  // body
  g.fillStyle = '#6e4a33'; g.beginPath(); g.roundRect(-28, -17, 46, 17, 8); g.fill();
  g.fillStyle = '#8b6347'; g.beginPath(); g.roundRect(-24, -9, 38, 8, 4); g.fill();
  // front paw
  g.fillStyle = '#3b271a';
  g.beginPath(); g.ellipse(10 + Math.sin(phase * 2 + Math.PI) * 5, -1.5, 6.5, 3.6, 0, 0, 7); g.fill();
  g.fillStyle = '#f3d9b8';
  for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(15 + Math.sin(phase * 2 + Math.PI) * 5 + i * 2.4, -1.5, 0.9, 0, 7); g.fill(); }
  // head
  g.fillStyle = '#7d5639'; g.beginPath(); g.ellipse(21, -10, 11, 10, 0, 0, 7); g.fill();
  // snout
  g.fillStyle = '#f08aa4'; g.beginPath(); g.ellipse(31, -8, 4.2, 3.6, 0, 0, 7); g.fill();
  g.fillStyle = '#a14a64'; g.beginPath(); g.arc(32.5, -9, 1, 0, 7); g.fill();
  // eye
  if (t.stun > 0.05) {
    g.strokeStyle = '#1e1410'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(21, -15); g.lineTo(26, -10); g.moveTo(26, -15); g.lineTo(21, -10); g.stroke();
  } else {
    g.fillStyle = '#fff'; g.beginPath(); g.arc(24, -12.5, 3.4, 0, 7); g.fill();
    g.fillStyle = '#1e1410'; g.beginPath(); g.arc(25, -12.3, dash ? 1.2 : 1.8, 0, 7); g.fill();
  }
  // hard hat
  g.fillStyle = '#ffc928'; g.beginPath(); g.ellipse(20, -18.5, 10.5, 6.5, 0, Math.PI, 0); g.fill();
  g.fillRect(8.5, -19, 23, 2.6);
  g.fillStyle = '#e6a800'; g.fillRect(18.5, -25, 3, 6);
  g.restore();
  // stun stars
  if (t.stun > 0.05) {
    g.save(); g.globalAlpha = Math.min(1, t.stun * 1.4);
    for (let i = 0; i < 3; i++) {
      const a = t.gt * 0.012 + (i * Math.PI * 2) / 3;
      star(g, px + Math.cos(a) * 18, FEET_Y - 25 + Math.sin(a) * 4, 4.2, '#ffe14a');
    }
    g.restore();
  }
}
function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  g.fillStyle = color; g.beginPath();
  for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.45 : r, a = (i * Math.PI) / 5 - Math.PI / 2; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fill();
}

/* ------------------------------------------------------------------ shovel */
function drawShovel(g: CanvasRenderingContext2D, x: number, y: number) {
  const handleLen = 78;
  g.lineCap = 'round'; g.lineJoin = 'round';
  // shaft + T grip (outline then fill)
  const top = y - 18 - handleLen;
  for (const [w, c] of [[7, '#2f3644'], [4, '#aab3c2']] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x, y - 14); g.lineTo(x, top); g.stroke(); }
  g.fillStyle = '#2f3644'; g.beginPath(); g.roundRect(x - 14, top - 6, 28, 10, 4); g.fill();
  g.fillStyle = '#c3cad6'; g.beginPath(); g.roundRect(x - 12, top - 4, 24, 6, 3); g.fill();
  // blade
  g.beginPath();
  g.moveTo(x - 14, y - 14); g.lineTo(x + 14, y - 14); g.lineTo(x + 14, y + 2);
  g.quadraticCurveTo(x + 14, y + 14, x, y + 21); g.quadraticCurveTo(x - 14, y + 14, x - 14, y + 2); g.closePath();
  g.fillStyle = '#eef2f9'; g.fill(); g.lineWidth = 2.6; g.strokeStyle = '#323a4b'; g.stroke();
  g.fillStyle = '#c5cedd'; g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 12, y - 12); g.lineTo(x + 12, y + 2); g.quadraticCurveTo(x + 12, y + 12, x, y + 18); g.closePath(); g.fill();
  g.fillStyle = '#8190a8'; g.fillRect(x - 6, y - 18, 12, 6); // socket
  g.strokeStyle = '#323a4b'; g.lineWidth = 1.6; g.strokeRect(x - 6, y - 18, 12, 6);
}

/* ------------------------------------------------------------------- scene */
export function drawScene(g: CanvasRenderingContext2D, bg: HTMLCanvasElement, s: Scene) {
  g.clearRect(0, 0, W, H);
  g.drawImage(bg, 0, 0, W, H);
  // clouds
  for (const c of CLOUDS) cloud(g, ((c.x + s.gt * c.v) % (W + 120)) - 60, c.y, c.s);

  g.save();
  if (s.shake > 0) g.translate((Math.random() - 0.5) * s.shake, (Math.random() - 0.5) * s.shake);

  // decals (holes left by missed strikes)
  for (const d of s.decals) {
    const a = 1 - d.age / d.life; if (a <= 0) continue;
    g.fillStyle = `rgba(40,18,6,${0.55 * a})`; g.beginPath(); g.ellipse(d.x * W, FEET_Y + 3, 13, 3.4, 0, 0, 7); g.fill();
  }

  const sx = s.shovelX * W;
  // aim line
  if (s.aim) {
    g.save(); g.setLineDash([5, 5]); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(sx, s.bladeY + 22); g.lineTo(sx, FEET_Y); g.stroke(); g.restore();
  }
  // ground ring = hit zone
  g.save();
  g.beginPath(); g.ellipse(sx, FEET_Y + 2, s.ringHalf * W, 6.5, 0, 0, 7);
  if (s.ringFlash) { g.fillStyle = s.ringFlash; g.fill(); }
  else { g.fillStyle = 'rgba(0,0,0,0.10)'; g.fill(); }
  g.setLineDash([4, 3.5]); g.lineWidth = 1.7; g.strokeStyle = s.ringFlash ? '#fff' : 'rgba(20,24,30,0.8)'; g.stroke();
  g.restore();

  drawTarget(g, s.target);
  drawShovel(g, sx, s.bladeY);
  g.restore();

  // particles
  for (const p of s.particles) {
    const a = 1 - p.age / p.life; if (a <= 0) continue;
    g.globalAlpha = a; g.fillStyle = p.color; g.beginPath(); g.arc(p.x, p.y, p.size * (0.5 + 0.5 * a), 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  // floating words
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  for (const t of s.texts) {
    const k = t.age / t.life;
    const pop = k < 0.14 ? 0.55 + (k / 0.14) * 0.6 : k < 0.24 ? 1.15 - ((k - 0.14) / 0.1) * 0.15 : 1;
    const alpha = k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1;
    g.save(); g.globalAlpha = Math.max(0, alpha); g.translate(t.x, t.y - k * 22); g.scale(pop, pop);
    g.font = `900 ${t.size}px "Arial Black", Impact, system-ui, sans-serif`;
    g.lineWidth = 4.5; g.strokeStyle = 'rgba(40,20,10,0.9)'; g.strokeText(t.text, 0, 0);
    g.fillStyle = t.color; g.fillText(t.text, 0, 0); g.restore();
  }
}
