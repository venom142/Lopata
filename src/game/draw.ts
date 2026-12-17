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
  shovelSkin: string; characterSkin: string;
}

/* -------------------------------------------------------------- background */
export function makeBackground(pxW: number, pxH: number, theme = 'bg_basic'): HTMLCanvasElement {
  const palettes: Record<string, [string, string, string, string, string, string, string, string]> = {
    bg_cosmos: ['#090d2c','#20245b','#6270a8','#29325c','#1a2048','#080d25','#121a3b','#080d20'],
    bg_city: ['#101b35','#334a70','#e59b68','#39475a','#283448','#101827','#263044','#111927'],
    bg_lava: ['#310d12','#7d241c','#ff9a45','#b74c20','#752514','#301016','#592018','#210b10'],
    bg_winter: ['#527fa9','#a8d8f0','#f2fbff','#c8e8f7','#91c6e2','#456d8a','#6d9fba','#35576e'],
    bg_neon: ['#170b3b','#48236f','#ff75df','#4b2368','#28164e','#110b2a','#25103c','#0c0820'],
    bg_forest: ['#102f27','#397653','#a7d879','#3e7541','#285333','#102d24','#1c422f','#0b211b'],
    bg_ocean: ['#063b62','#087d9b','#8be8ef','#16849b','#086077','#052d50','#06475e','#04213b'],
    bg_cyberpunk: ['#120e35','#3b1c65','#ff5db1','#54245f','#321947','#100b29','#241039','#09071c'],
    bg_galaxy: ['#160d42','#4a277f','#d49aff','#542d80','#321b5b','#120a32','#25104c','#0a0620'],
    bg_gold: ['#4c2b08','#a36b18','#ffe59a','#b7862d','#765018','#3a2108','#5b3b12','#251505'],
  };
  const p = palettes[theme] ?? ['#2a62e0','#3f95ee','#8fd3ff','#7bd23a','#4fae25','#2f7d1a','#8a4a22','#6a3314'];
  const c = document.createElement('canvas'); c.width = pxW; c.height = pxH;
  const g = c.getContext('2d')!; g.scale(pxW / W, pxH / H);
  const sky = g.createLinearGradient(0, 0, 0, GRASS_TOP);
  sky.addColorStop(0, p[0]); sky.addColorStop(0.55, p[1]); sky.addColorStop(1, p[2]);
  g.fillStyle = sky; g.fillRect(0, 0, W, GRASS_TOP + 2);
  const gr = g.createLinearGradient(0, GRASS_TOP, 0, SOIL_TOP);
  gr.addColorStop(0, p[3]); gr.addColorStop(0.25, p[4]); gr.addColorStop(1, p[5]);
  g.fillStyle = gr; g.fillRect(0, GRASS_TOP, W, SOIL_TOP - GRASS_TOP);
  g.fillStyle = p[2]; g.fillRect(0, GRASS_TOP, W, 2);
  if (theme === 'bg_basic' || !palettes[theme]) {
    g.fillStyle = '#5ec22d';
    for (let x = 6; x < W; x += 17) {
      const h = 5 + ((x * 7) % 4);
      g.beginPath(); g.moveTo(x - 3, GRASS_TOP + 1); g.lineTo(x, GRASS_TOP - h); g.lineTo(x + 1.5, GRASS_TOP + 1); g.fill();
      g.beginPath(); g.moveTo(x + 1, GRASS_TOP + 1); g.lineTo(x + 4.5, GRASS_TOP - h + 2); g.lineTo(x + 6, GRASS_TOP + 1); g.fill();
    }
  }
  const so = g.createLinearGradient(0, SOIL_TOP, 0, H);
  so.addColorStop(0, p[6]); so.addColorStop(1, p[7]);
  g.fillStyle = so; g.fillRect(0, SOIL_TOP, W, H - SOIL_TOP);
  g.fillStyle = p[7]; g.fillRect(0, SOIL_TOP, W, 2);
  g.fillStyle = 'rgba(0,0,0,0.24)';
  const spots: [number, number, number, number][] = [[28,205,13,5],[96,220,16,6],[150,207,11,4],[215,224,15,5],[262,207,13,5],[322,221,14,5],[58,230,9,3],[186,232,10,3],[300,235,8,3]];
  for (const [x,y,rx,ry] of spots) { g.beginPath(); g.ellipse(x,y,rx,ry,0,0,Math.PI*2); g.fill(); }
  if (theme.includes('cosmos') || theme === 'bg_galaxy') {
    g.fillStyle = 'rgba(255,255,255,.8)';
    for (let i=0;i<36;i++) { const x=(i*97)%W, y=8+((i*43)%145); g.fillRect(x,y, i%5===0?2:1, i%5===0?2:1); }
  }
  if (theme === 'bg_city' || theme === 'bg_cyberpunk') {
    for (let i=0;i<12;i++) { const x=i*32, h=18+((i*19)%38); g.fillStyle=i%2?'rgba(5,10,25,.65)':'rgba(12,15,35,.72)'; g.fillRect(x,GRASS_TOP-h,24,h); g.fillStyle=theme==='bg_cyberpunk'?'#ff69c8':'#ffd18a'; for(let wy=GRASS_TOP-h+5;wy<GRASS_TOP-3;wy+=8)g.fillRect(x+5,wy,3,3); }
  }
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
function drawTarget(g: CanvasRenderingContext2D, t: TargetView, skin: string) {
  const palette = skin === 'char_gold' ? { body: '#d6a62c', dark: '#765018', light: '#ffe08a', helmet: '#b88317', pack: '#8e6417' }
    : skin === 'char_neon' ? { body: '#20d9c2', dark: '#087d91', light: '#a4fff2', helmet: '#13a9c6', pack: '#126a82' }
    : skin === 'char_camo' ? { body: '#62803a', dark: '#43591f', light: '#86a24a', helmet: '#556b2f', pack: '#3d4a22' }
    : { body: '#4777c7', dark: '#24477d', light: '#9cc8ff', helmet: '#315b9d', pack: '#294d82' };
  const px = t.x * W;
  const dash = t.mode === 'dash', pause = t.mode === 'pause';
  const phase = t.gt * (dash ? 0.05 : 0.014);
  g.save();
  // ground shadow
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.beginPath(); g.ellipse(px, FEET_Y + 2, 33, 4.5, 0, 0, 7); g.fill();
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
  // legs + boots (crawling kick)
  const kick = Math.sin(phase * 2) * 3;
  g.fillStyle = palette.dark;
  g.beginPath(); g.roundRect(-34, -9, 20, 8, 4); g.fill();
  g.beginPath(); g.roundRect(-30 + kick, -14, 18, 8, 4); g.fill();
  g.fillStyle = '#2f2418';
  g.beginPath(); g.roundRect(-39 + kick * 0.5, -9, 8, 8, 3); g.fill();
  g.beginPath(); g.roundRect(-41 + kick, -14, 8, 7, 3); g.fill();
  // backpack
  g.fillStyle = palette.pack; g.beginPath(); g.roundRect(-23, -27, 20, 10, 4); g.fill();
  // torso with camouflage blotches
  g.save(); g.beginPath(); g.roundRect(-25, -20, 44, 18, 8); g.clip();
  g.fillStyle = palette.body; g.fillRect(-25, -20, 44, 18);
  const blots: [number, number, number, number, string][] = [[-15, -15, 7, 4, palette.dark], [-3, -8, 8, 4, palette.light], [8, -16, 6, 3.5, palette.dark], [-19, -6, 6, 3, palette.light], [14, -8, 5, 3, palette.dark]];
  for (const [bx, by, rx, ry, c] of blots) { g.fillStyle = c; g.beginPath(); g.ellipse(bx, by, rx, ry, 0.3, 0, 7); g.fill(); }
  g.restore();
  // arm reaching forward (alternating)
  const reach = Math.sin(phase * 2 + Math.PI) * 5;
  g.fillStyle = palette.body; g.beginPath(); g.roundRect(6, -10, 17 + reach, 7, 3.5); g.fill();
  g.fillStyle = '#f0c8a0'; g.beginPath(); g.arc(24 + reach, -6.5, 3.6, 0, 7); g.fill();
  // Small Russian tricolor flag held in the character's forward hand.
  const flagX = 28 + reach;
  const flagWave = Math.sin(phase * 1.5) * 1.2;
  g.strokeStyle = '#353535'; g.lineWidth = 1.8; g.lineCap = 'round';
  g.beginPath(); g.moveTo(25 + reach, -7); g.lineTo(flagX + 1, -43); g.stroke();
  g.save();
  g.translate(flagX + 1, -42);
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, 0); g.lineTo(22, 1 + flagWave); g.lineTo(21, 5 + flagWave); g.lineTo(0, 4); g.closePath(); g.fill();
  g.fillStyle = '#2454a6'; g.beginPath(); g.moveTo(0, 4); g.lineTo(21, 5 + flagWave); g.lineTo(21, 9 + flagWave); g.lineTo(0, 8); g.closePath(); g.fill();
  g.fillStyle = '#d52b35'; g.beginPath(); g.moveTo(0, 8); g.lineTo(21, 9 + flagWave); g.lineTo(20, 13 + flagWave); g.lineTo(0, 12); g.closePath(); g.fill();
  g.strokeStyle = 'rgba(20,20,20,.55)'; g.lineWidth = 0.7; g.stroke();
  g.restore();
  // head
  g.fillStyle = '#f0c8a0'; g.beginPath(); g.ellipse(22, -13, 9.5, 9, 0, 0, 7); g.fill();
  g.fillStyle = '#e0a97d'; g.beginPath(); g.ellipse(31, -11, 2.4, 2, 0, 0, 7); g.fill(); // nose
  // helmet + strap
  g.fillStyle = palette.helmet; g.beginPath(); g.ellipse(21.5, -16, 11.5, 9, 0, Math.PI, 0); g.fill();
  g.fillRect(10, -16.5, 23, 3);
  g.fillStyle = '#3d4a22'; g.fillRect(10, -15, 23, 1.4);
  g.strokeStyle = '#3d4a22'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(14, -14); g.lineTo(14, -8); g.stroke();
  // eye / mouth
  if (t.stun > 0.05) {
    g.strokeStyle = '#1e1410'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(22.5, -14); g.lineTo(27.5, -9); g.moveTo(27.5, -14); g.lineTo(22.5, -9); g.stroke();
  } else {
    g.fillStyle = '#fff'; g.beginPath(); g.arc(25.5, -12.5, 3.2, 0, 7); g.fill();
    g.fillStyle = '#1e1410'; g.beginPath(); g.arc(26.4, -12.3, dash ? 1.2 : 1.7, 0, 7); g.fill();
    g.strokeStyle = '#1e1410'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(22.5, -15.5); g.lineTo(28.5, -15); g.stroke(); // brow
  }
  g.strokeStyle = '#8a4a3a'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(25, -6.5); g.lineTo(29, -6.8); g.stroke();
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
function drawShovel(g: CanvasRenderingContext2D, x: number, y: number, skin: string) {
  const shovelPalettes: Record<string, { shaft: string; grip: string; blade: string; edge: string }> = {
    shovel_gold: { shaft:'#8e6516',grip:'#ffdc66',blade:'#ffc928',edge:'#fff0a3' },
    shovel_neon: { shaft:'#075e64',grip:'#44ffe5',blade:'#18d9c9',edge:'#bafff5' },
    shovel_ice: { shaft:'#456b9a',grip:'#b9e8ff',blade:'#8bd9ff',edge:'#e5f8ff' },
    shovel_military: { shaft:'#354322',grip:'#9eaa67',blade:'#667b3b',edge:'#c4d18a' },
    shovel_lava: { shaft:'#692016',grip:'#ffb04a',blade:'#e84a20',edge:'#ffd07a' },
    shovel_crystal: { shaft:'#4a3c91',grip:'#d9c8ff',blade:'#a98aff',edge:'#f2eaff' },
    shovel_toxic: { shaft:'#31551b',grip:'#c8ff42',blade:'#85d92b',edge:'#e4ff9a' },
    shovel_galaxy: { shaft:'#30205f',grip:'#c58aff',blade:'#754bd1',edge:'#e5caff' },
    shovel_diamond: { shaft:'#477f9b',grip:'#f3ffff',blade:'#a9f0ff',edge:'#ffffff' },
  };
  if (skin === 'event_knife') {
    g.save(); g.translate(x, y - 22); g.rotate(Math.PI - 0.32);
    g.fillStyle = '#292f3a'; g.beginPath(); g.roundRect(-4, -4, 8, 28, 3); g.fill();
    g.fillStyle = '#dce5ed'; g.beginPath(); g.moveTo(-4, -4); g.lineTo(4, -4); g.lineTo(3, -43); g.lineTo(0, -51); g.lineTo(-3, -43); g.closePath(); g.fill();
    g.strokeStyle = '#69798b'; g.lineWidth = 1.2; g.stroke(); g.restore(); return;
  }
  const colors = shovelPalettes[skin] ?? { shaft:'#2f3644',grip:'#aab3c2',blade:'#c3cad6',edge:'#eef2f9' };
  const handleLen = 78;
  g.lineCap = 'round'; g.lineJoin = 'round';
  // shaft + T grip (outline then fill)
  const top = y - 18 - handleLen;
  for (const [w, c] of [[7, colors.shaft], [4, colors.grip]] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x, y - 14); g.lineTo(x, top); g.stroke(); }
  g.fillStyle = colors.shaft; g.beginPath(); g.roundRect(x - 14, top - 6, 28, 10, 4); g.fill();
  g.fillStyle = colors.grip; g.beginPath(); g.roundRect(x - 12, top - 4, 24, 6, 3); g.fill();
  // blade
  g.beginPath();
  g.moveTo(x - 14, y - 14); g.lineTo(x + 14, y - 14); g.lineTo(x + 14, y + 2);
  g.quadraticCurveTo(x + 14, y + 14, x, y + 21); g.quadraticCurveTo(x - 14, y + 14, x - 14, y + 2); g.closePath();
  g.fillStyle = colors.edge; g.fill(); g.lineWidth = 2.6; g.strokeStyle = '#323a4b'; g.stroke();
  g.fillStyle = colors.blade; g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 12, y - 12); g.lineTo(x + 12, y + 2); g.quadraticCurveTo(x + 12, y + 12, x, y + 18); g.closePath(); g.fill();
  g.fillStyle = '#8190a8'; g.fillRect(x - 6, y - 18, 12, 6); // socket
  g.strokeStyle = '#323a4b'; g.lineWidth = 1.6; g.strokeRect(x - 6, y - 18, 12, 6);
}

/* ------------------------------------------------------------------- scene */
export function drawScene(g: CanvasRenderingContext2D, bg: HTMLCanvasElement, s: Scene, eventImage: HTMLImageElement | null = null, eventMode = false, eventCharacter = false, eventBackground = false) {
  g.clearRect(0, 0, W, H);
  g.drawImage(bg, 0, 0, W, H);
  if (eventImage && (eventMode || eventBackground)) { g.save(); g.globalAlpha = 0.72; g.drawImage(eventImage, 0, 0, W, H); g.globalAlpha = 1; g.restore(); }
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

  drawTarget(g, s.target, s.characterSkin);
  if (eventImage && (eventMode || eventCharacter)) { const tx=s.target.x*W; g.save(); g.beginPath(); g.ellipse(tx,FEET_Y-25,22,25,0,0,Math.PI*2); g.clip(); g.drawImage(eventImage,tx-22,FEET_Y-50,44,50); g.restore(); }
  const glow:Record<string,string>={shovel_gold:'#ffd45c',shovel_neon:'#45ffe8',shovel_ice:'#a9e8ff',shovel_lava:'#ff6738',shovel_crystal:'#c7a1ff',shovel_toxic:'#c5ff58',shovel_galaxy:'#b77cff',shovel_diamond:'#d9fbff'};
  const glowColor=glow[s.shovelSkin];
  if(glowColor){g.save();g.globalAlpha=.28+.12*Math.sin(s.gt*.008);g.shadowColor=glowColor;g.shadowBlur=s.shovelSkin==='shovel_galaxy'||s.shovelSkin==='shovel_diamond'?19:12;g.fillStyle=glowColor;g.beginPath();g.ellipse(sx,s.bladeY+8,17,22,0,0,Math.PI*2);g.fill();g.restore();}
  drawShovel(g, sx, s.bladeY, s.shovelSkin);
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
