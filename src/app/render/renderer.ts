// Canvas 2D renderer (DES-013). Reads world state; never mutates it.
import {
  BALL_R, BUMPER_R, CELL, CELL_INSET, COLS, LAUNCH_Y, PICKUP_R, PORTAL_R, SPIDER_R, SPINNER_R, VISIBLE_ROWS, W,
  cellX, cellY,
  type Block, type GameEvent, type World,
} from '../../sim/types';

export const LOGICAL_W = W;
export const LOGICAL_H = LAUNCH_Y;

interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface Flash { kind: 'h' | 'v' | 'bomb'; r: number; c: number; life: number }
interface Faller { x: number; y: number; vy: number; life: number }

export interface Overlay {
  preview: { x: number; y: number }[] | null;
  aiming: boolean;
  cancel: boolean;
  aimingSecondary: boolean;
  secondaryReady: number; // pool size, 0 if none
  showFps: number | null;
}

const PAL = {
  bg: '#0f1222',
  grid: 'rgba(255,255,255,0.035)',
  danger: 'rgba(255,70,90,0.10)',
  dangerLine: 'rgba(255,70,90,0.55)',
  text: '#ffffff',
  steel: '#7d8597',
  ball: '#f8f8ff',
  madBall: '#ff5edb',
  web: 'rgba(235,235,255,0.85)',
};

function blockColor(b: Block, maxHp: number): string {
  switch (b.kind) {
    case 'steel': return PAL.steel;
    case 'bomb': return '#ff7a2f';
    case 'trigger': return '#2fd1a5';
    case 'fire': return '#ff4b3a';
    case 'ice': return '#7fd8ff';
    case 'heavy': return '#9a7b5c';
    case 'web': return '#3a3158';
    default: {
      const t = Math.min(1, b.hp / Math.max(1, maxHp));
      const hue = 200 + t * 130; // blue → magenta as HP rises
      const light = 58 - t * 10;
      const base = b.kind === 'harden' ? 40 : b.kind === 'spread' ? 120 : b.kind === 'chain' ? 50 : hue;
      return `hsl(${base}, ${b.kind === 'std' ? 75 : 60}%, ${light}%)`;
    }
  }
}

/** Scale factor: drawing sizes below were designed for 100-unit cells. */
const K = CELL / 100;
const px = (n: number) => n * K;

const portalColor = (pair: string) => `hsl(${(pair.charCodeAt(0) * 47) % 360}, 85%, 62%)`;

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private scale = 1;
  private particles: Particle[] = [];
  private flashes: Flash[] = [];
  private fallers: Faller[] = [];
  private advanceT = 0; // 0..1 tween for row advance
  private time = 0;
  private maxHp = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not available');
    this.ctx = ctx;
  }

  /** Fit the canvas into its parent with a fixed aspect ratio and DPR-sharp backing store. */
  resize(): void {
    const parent = this.canvas.parentElement!;
    const pw = parent.clientWidth, ph = parent.clientHeight;
    const s = Math.min(pw / LOGICAL_W, ph / LOGICAL_H);
    const cssW = Math.floor(LOGICAL_W * s), cssH = Math.floor(LOGICAL_H * s);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = Math.floor(cssW * dpr);
    this.canvas.height = Math.floor(cssH * dpr);
    this.scale = (cssW * dpr) / LOGICAL_W;
  }

  /** CSS pixels per logical unit. */
  cssScale(): number {
    return this.canvas.clientWidth / LOGICAL_W;
  }

  setLevel(w: World): void {
    let m = 1;
    for (const row of w.grid) for (const c of row) if (c && c.t === 'block' && c.kind !== 'steel') m = Math.max(m, c.hp);
    this.maxHp = m;
    this.particles = [];
    this.flashes = [];
    this.fallers = [];
    this.advanceT = 0;
  }

  onEvents(evs: GameEvent[]): void {
    for (const e of evs) {
      if (e.type === 'break') {
        const x = cellX(e.c) + CELL / 2, y = cellY(e.r) + CELL / 2;
        const color = e.kind === 'bomb' ? '#ffb347' : `hsl(${280 + (e.id % 60)}, 80%, 65%)`;
        for (let i = 0; i < 8 && this.particles.length < 300; i++) {
          const a = (i / 8) * Math.PI * 2 + (e.id % 7);
          const sp = px(200 + ((e.id * (i + 3)) % 200));
          this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5, color });
        }
      } else if (e.type === 'laser') this.flashes.push({ kind: e.dir, r: e.r, c: e.c, life: 0.18 });
      else if (e.type === 'bomb') this.flashes.push({ kind: 'bomb', r: e.r, c: e.c, life: 0.25 });
      else if (e.type === 'spiderFall') this.fallers.push({ x: e.x, y: e.y, vy: 0, life: 1.2 });
      else if (e.type === 'advance') this.advanceT = 1;
    }
  }

  draw(w: World, ov: Overlay, dt: number): void {
    this.time += dt;
    const g = this.ctx;
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.fillStyle = PAL.bg;
    g.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Grid and danger row.
    g.strokeStyle = PAL.grid;
    g.lineWidth = 1;
    g.beginPath();
    for (let c = 1; c < COLS; c++) { g.moveTo(c * CELL, 0); g.lineTo(c * CELL, cellY(0) + CELL); }
    for (let r = 0; r <= VISIBLE_ROWS; r++) { g.moveTo(0, r * CELL); g.lineTo(W, r * CELL); }
    g.stroke();
    g.fillStyle = PAL.danger;
    g.fillRect(0, cellY(0), W, CELL);
    g.strokeStyle = PAL.dangerLine;
    g.setLineDash([px(12), px(10)]);
    g.beginPath();
    g.moveTo(0, cellY(0) + CELL);
    g.lineTo(W, cellY(0) + CELL);
    g.stroke();
    g.setLineDash([]);

    // Row-advance tween: draw the grid shifted up and ease down.
    this.advanceT = Math.max(0, this.advanceT - dt / 0.2);
    const off = -CELL * this.advanceT * this.advanceT;
    g.save();
    g.translate(0, off);
    this.drawCells(w);
    this.drawWalls(w);
    this.drawWebs(w);
    g.restore();
    this.drawSpiders(w, off);
    this.drawFlashes(dt);
    this.drawBalls(w);
    this.drawParticles(dt);
    this.drawLauncher(w, ov);
    if (ov.preview) this.drawPreview(ov.preview, ov.aimingSecondary);
    if (ov.showFps !== null) {
      g.fillStyle = '#8f8';
      g.font = `${px(24) * 2}px monospace`;
      g.textAlign = 'left';
      g.fillText(`${ov.showFps.toFixed(0)} fps  balls ${w.balls.length}`, 8, px(30) * 2);
    }
  }

  private drawCells(w: World): void {
    const g = this.ctx;
    for (let r = 0; r < Math.min(VISIBLE_ROWS + 1, w.grid.length); r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = w.grid[r][c];
        if (!cell) continue;
        const x0 = cellX(c), y0 = cellY(r), cx = x0 + CELL / 2, cy = y0 + CELL / 2;
        switch (cell.t) {
          case 'block': this.drawBlock(cell, x0, y0); break;
          case 'pickup': {
            const pr = PICKUP_R * (1 + 0.08 * Math.sin(this.time * 6));
            g.strokeStyle = '#7CFFB2';
            g.lineWidth = px(5);
            g.beginPath(); g.arc(cx, cy, pr, 0, Math.PI * 2); g.stroke();
            this.text('+1', cx, cy, px(24), '#7CFFB2');
            break;
          }
          case 'laser': {
            g.strokeStyle = cell.touched ? '#ffef6b' : '#ffd23f';
            g.lineWidth = px(4);
            g.beginPath(); g.arc(cx, cy, PICKUP_R, 0, Math.PI * 2); g.stroke();
            g.lineWidth = px(6);
            g.beginPath();
            if (cell.dir === 'h') { g.moveTo(cx - px(18), cy); g.lineTo(cx + px(18), cy); }
            else { g.moveTo(cx, cy - px(18)); g.lineTo(cx, cy + px(18)); }
            g.stroke();
            break;
          }
          case 'spinner': {
            g.save();
            g.translate(cx, cy);
            g.rotate(cell.angle);
            g.fillStyle = cell.spin > 0 ? '#ffd166' : '#c9a65a';
            for (let i = 0; i < 3; i++) {
              g.rotate((Math.PI * 2) / 3);
              g.beginPath();
              g.ellipse(0, -SPINNER_R / 2, px(9), SPINNER_R / 2, 0, 0, Math.PI * 2);
              g.fill();
            }
            g.fillStyle = '#333';
            g.beginPath(); g.arc(0, 0, px(8), 0, Math.PI * 2); g.fill();
            g.restore();
            break;
          }
          case 'bumper': {
            g.strokeStyle = '#a0e7ff';
            g.lineWidth = px(8);
            g.beginPath(); g.arc(cx, cy, BUMPER_R - px(4), 0, Math.PI * 2); g.stroke();
            g.fillStyle = 'rgba(160,231,255,0.25)';
            g.beginPath(); g.arc(cx, cy, BUMPER_R - px(8), 0, Math.PI * 2); g.fill();
            break;
          }
          case 'portal': {
            const col = portalColor(cell.pair);
            for (let i = 0; i < 3; i++) {
              g.strokeStyle = col;
              g.globalAlpha = 1 - i * 0.3;
              g.lineWidth = px(4);
              g.beginPath();
              g.arc(cx, cy, PORTAL_R - i * px(8), this.time * (2 + i), this.time * (2 + i) + Math.PI * 1.4);
              g.stroke();
            }
            g.globalAlpha = 1;
            break;
          }
        }
      }
    }
  }

  private drawBlock(b: Block, x0: number, y0: number): void {
    const g = this.ctx;
    const x = x0 + CELL_INSET, y = y0 + CELL_INSET, s = CELL - 2 * CELL_INSET;
    g.fillStyle = blockColor(b, this.maxHp);
    g.beginPath();
    g.roundRect(x, y, s, s, px(10));
    g.fill();
    const cx = x0 + CELL / 2, cy = y0 + CELL / 2;
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = px(4);
    const q = (n: number) => px(n);
    switch (b.kind) {
      case 'steel':
        g.fillStyle = '#4a5160';
        for (const [dx, dy] of [[q(14), q(14)], [s - q(14), q(14)], [q(14), s - q(14)], [s - q(14), s - q(14)]]) {
          g.beginPath(); g.arc(x + dx, y + dy, q(5), 0, Math.PI * 2); g.fill();
        }
        return;
      case 'bomb':
        g.strokeStyle = '#3b1d00';
        g.beginPath(); g.moveTo(x + s - q(18), y + q(8)); g.quadraticCurveTo(x + s - q(4), y + q(2), x + s - q(8), y + q(16)); g.stroke();
        break;
      case 'trigger':
        g.strokeStyle = 'rgba(0,40,30,0.6)';
        for (const o of [-10, 6]) {
          g.beginPath(); g.moveTo(cx - q(14), y + q(26 + o)); g.lineTo(cx, y + q(14 + o)); g.lineTo(cx + q(14), y + q(26 + o)); g.stroke();
        }
        break;
      case 'harden':
        g.strokeRect(x + q(7), y + q(7), s - q(14), s - q(14));
        break;
      case 'spread':
        g.beginPath();
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          g.moveTo(cx + dx * q(26), cy + dy * q(26)); g.lineTo(cx + dx * q(42), cy + dy * q(42));
        }
        g.stroke();
        break;
      case 'chain':
        g.beginPath(); g.ellipse(x + q(14), cy, q(8), q(5), 0, 0, Math.PI * 2); g.ellipse(x + s - q(14), cy, q(8), q(5), 0, 0, Math.PI * 2); g.stroke();
        break;
    }
    if (b.frozen > 0) {
      g.fillStyle = 'rgba(180,230,255,0.45)';
      g.beginPath(); g.roundRect(x, y, s, s, q(10)); g.fill();
    }
    if (b.hidesSpinner) {
      g.fillStyle = 'rgba(255,209,102,0.35)';
      g.beginPath(); g.arc(cx, cy, q(30), 0, Math.PI * 2); g.fill();
    }
    if (b.kind === 'web') return; // drawWebs labels it with the web's HP
    this.text(String(b.hp), cx, cy + q(2), b.hp >= 100 ? q(30) : q(40), PAL.text);
  }

  private drawWalls(w: World): void {
    const g = this.ctx;
    for (const m of w.walls) {
      if (m.row >= VISIBLE_ROWS) continue;
      const y0 = cellY(m.row), cy = y0 + CELL / 2;
      const wd = m.len * CELL - 2 * CELL_INSET, x = m.x + CELL_INSET, y = y0 + CELL_INSET, h = CELL - 2 * CELL_INSET;
      // Rail showing the wall's range of travel.
      const r0 = cellX(m.min) + px(10), r1 = cellX(m.max) + m.len * CELL - px(10);
      g.strokeStyle = 'rgba(150,160,185,0.35)';
      g.lineWidth = px(6);
      g.beginPath(); g.moveTo(r0, cy); g.lineTo(r1, cy); g.stroke();
      g.fillStyle = 'rgba(150,160,185,0.5)';
      for (const rx of [r0, r1]) { g.beginPath(); g.arc(rx, cy, px(7), 0, Math.PI * 2); g.fill(); }
      // Beam body with a metallic gradient.
      const grad = g.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, '#c9d0de'); grad.addColorStop(0.5, '#7d869b'); grad.addColorStop(1, '#4b5264');
      g.fillStyle = grad;
      g.beginPath(); g.roundRect(x, y, wd, h, px(10)); g.fill();
      // Hazard stripes along the top and bottom bands.
      g.save();
      g.beginPath(); g.rect(x + px(14), y + px(6), wd - px(28), px(18)); g.rect(x + px(14), y + h - px(24), wd - px(28), px(18)); g.clip();
      g.fillStyle = '#ffc93c';
      g.fillRect(x, y, wd, h);
      g.fillStyle = '#232631';
      for (let sx = x - h; sx < x + wd + h; sx += px(28)) {
        g.beginPath(); g.moveTo(sx, y + h); g.lineTo(sx + px(14), y + h); g.lineTo(sx + px(14) + h, y); g.lineTo(sx + h, y); g.fill();
      }
      g.restore();
      // End caps and rivets.
      g.fillStyle = '#353a48';
      g.beginPath(); g.roundRect(x, y, px(12), h, px(6)); g.roundRect(x + wd - px(12), y, px(12), h, px(6)); g.fill();
      g.fillStyle = '#dfe4ee';
      for (const rx of [x + px(6), x + wd - px(6)]) for (const ry of [y + px(12), y + h - px(12)]) { g.beginPath(); g.arc(rx, ry, px(3), 0, Math.PI * 2); g.fill(); }
      // Chevrons showing the direction of travel.
      if (m.max > m.min) {
        g.strokeStyle = 'rgba(255,255,255,0.85)';
        g.lineWidth = px(5);
        const mid = x + wd / 2;
        for (const k of [-1, 0, 1]) {
          const ax = mid + k * px(22);
          g.beginPath(); g.moveTo(ax - m.dir * px(7), cy - px(9)); g.lineTo(ax + m.dir * px(7), cy); g.lineTo(ax - m.dir * px(7), cy + px(9)); g.stroke();
        }
      }
    }
  }

  private drawWebs(w: World): void {
    const g = this.ctx;
    for (const web of w.webs) {
      const cells: [number, number][] = [];
      for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++)
        for (let c = 0; c < COLS; c++) {
          const cell = w.grid[r][c];
          if (cell && cell.t === 'block' && cell.webId === web.id) cells.push([r, c]);
        }
      if (!cells.length) continue;
      g.strokeStyle = PAL.web;
      g.lineWidth = px(2);
      for (const [r, c] of cells) {
        const cx = cellX(c) + CELL / 2, cy = cellY(r) + CELL / 2;
        g.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * px(50), cy + Math.sin(a) * px(50));
        }
        for (const rad of [px(18), px(32), px(46)]) {
          for (let i = 0; i <= 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
            if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
        }
        g.stroke();
      }
      const [r0, c0] = cells[0];
      const cx = cellX(c0) + CELL / 2, cy = cellY(r0) + CELL - px(18);
      g.fillStyle = 'rgba(20,20,40,0.8)';
      g.beginPath(); g.roundRect(cx - px(40), cy - px(16), px(80), px(32), px(8)); g.fill();
      this.text(`web ${web.hp}${web.held ? ` · ${web.held}●` : ''}`, cx, cy + 1, px(20), '#fff');
    }
  }

  private drawSpiders(w: World, off: number): void {
    const g = this.ctx;
    for (const s of w.spiders) {
      const onGrid = s.state === 'webbing' || s.state === 'crawling' || s.state === 'settling';
      const y = s.y + (onGrid ? off : 0);
      if (!onGrid) {
        g.strokeStyle = 'rgba(220,220,240,0.6)';
        g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(s.x, 0); g.lineTo(s.x, y); g.stroke();
      }
      const moving = s.state === 'descending' || s.state === 'crawling' || s.state === 'settling';
      const speed = s.state === 'crawling' ? 10 : 18;
      if (s.state === 'webbing') this.spiderBody(s.x, y - px(8), 0, false, 0.8);
      else this.spiderBody(s.x, y, moving ? Math.sin(this.time * speed) * 0.25 : 0);
    }
    for (const f of this.fallers) {
      f.vy += px(1800) * (1 / 60);
      f.y += f.vy * (1 / 60);
      f.life -= 1 / 60;
      g.globalAlpha = Math.max(0, f.life);
      this.spiderBody(f.x, f.y, 0, true);
      g.globalAlpha = 1;
    }
    this.fallers = this.fallers.filter((f) => f.life > 0 && f.y < LOGICAL_H + 50);
  }

  private spiderBody(x: number, y: number, wiggle: number, upsideDown = false, scale = 1): void {
    const g = this.ctx;
    g.save();
    g.translate(x, y);
    g.scale((scale * SPIDER_R) / 22, (scale * SPIDER_R) / 22); // body drawn at radius 22
    if (upsideDown) g.rotate(Math.PI);
    g.strokeStyle = '#cbb8ee';
    g.lineWidth = 3.5;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const a = -0.9 + i * 0.6 + wiggle * (i % 2 ? 1 : -1);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(side * Math.cos(a) * 22, Math.sin(a) * 18);
        g.lineTo(side * Math.cos(a) * 34, Math.sin(a) * 18 + 12);
        g.stroke();
      }
    }
    g.fillStyle = '#8a6fc2';
    g.beginPath(); g.ellipse(0, 4, 22 * 0.7, 22 * 0.8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#a58ad8';
    g.beginPath(); g.arc(0, -12, 10, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ff4466';
    g.beginPath(); g.arc(-4, -14, 2.5, 0, Math.PI * 2); g.arc(4, -14, 2.5, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  private drawFlashes(dt: number): void {
    const g = this.ctx;
    for (const f of this.flashes) {
      f.life -= dt;
      g.globalAlpha = Math.max(0, f.life * 4);
      if (f.kind === 'h') { g.fillStyle = '#fff36b'; g.fillRect(0, cellY(f.r) + CELL / 2 - px(6), W, px(12)); }
      else if (f.kind === 'v') { g.fillStyle = '#fff36b'; g.fillRect(cellX(f.c) + CELL / 2 - px(6), 0, px(12), cellY(0) + CELL); }
      else { g.fillStyle = '#ffb347'; g.beginPath(); g.arc(cellX(f.c) + CELL / 2, cellY(f.r) + CELL / 2, CELL * 1.5, 0, Math.PI * 2); g.fill(); }
    }
    g.globalAlpha = 1;
    this.flashes = this.flashes.filter((f) => f.life > 0);
  }

  private drawBalls(w: World): void {
    const g = this.ctx;
    g.fillStyle = w.madness ? PAL.madBall : PAL.ball;
    g.beginPath();
    for (const b of w.balls) {
      if (b.state !== 'flying') continue;
      g.moveTo(b.x + BALL_R, b.y);
      g.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
    }
    g.fill();
    // Mutated balls get a coloured ring.
    for (const b of w.balls) {
      if (b.state !== 'flying' || !b.mutation) continue;
      g.strokeStyle = b.mutation === 'fire' ? '#ff4b3a' : b.mutation === 'ice' ? '#7fd8ff' : '#9a7b5c';
      g.lineWidth = 2;
      g.beginPath(); g.arc(b.x, b.y, BALL_R + 2, 0, Math.PI * 2); g.stroke();
    }
  }

  private drawParticles(dt: number): void {
    const g = this.ctx;
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += px(900) * dt;
      g.globalAlpha = Math.max(0, p.life * 2);
      g.fillStyle = p.color;
      g.fillRect(p.x - px(5), p.y - px(5), px(10), px(10));
    }
    g.globalAlpha = 1;
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  private drawLauncher(w: World, ov: Overlay): void {
    const g = this.ctx;
    const x = w.launcherX, y = LAUNCH_Y - BALL_R - 0.5;
    const L = CELL * 0.55;
    if (w.phase === 'aiming') {
      g.strokeStyle = ov.cancel ? '#ff5a6e' : '#ffcf5a';
      g.lineWidth = CELL * 0.12;
      g.beginPath();
      g.moveTo(x - L, y - L); g.lineTo(x, y + BALL_R); g.lineTo(x + L, y - L);
      g.stroke();
      g.fillStyle = w.madnessReady ? PAL.madBall : PAL.ball;
      g.beginPath(); g.arc(x, y, BALL_R, 0, Math.PI * 2); g.fill();
      const n = Math.max(1, w.volley - w.captured);
      this.text(ov.cancel ? 'release to cancel' : `×${n}`, x + (x > W - CELL * 3 ? -CELL * 1.8 : CELL * 1.8), y - CELL * 0.2, CELL * 0.5, ov.cancel ? '#ff5a6e' : '#ffcf5a');
    }
    if (ov.secondaryReady > 0 && w.firstReturnX !== null) {
      const sx = w.firstReturnX;
      const pulse = 1 + 0.15 * Math.sin(this.time * 10);
      g.strokeStyle = '#2fd1a5';
      g.lineWidth = CELL * 0.1;
      g.beginPath(); g.arc(sx, y, CELL * 0.5 * pulse, 0, Math.PI * 2); g.stroke();
      this.text(`2nd ×${ov.secondaryReady}`, sx + (sx > W - CELL * 4 ? -CELL * 2 : CELL * 2), y - CELL * 0.2, CELL * 0.5, '#2fd1a5');
    }
  }

  private drawPreview(pts: { x: number; y: number }[], secondary: boolean): void {
    const g = this.ctx;
    g.fillStyle = secondary ? '#2fd1a5' : 'rgba(255,255,255,0.85)';
    const gap = CELL * 0.4, rad = CELL * 0.07;
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const l = Math.hypot(dx, dy);
      if (l === 0) continue;
      for (let d = (gap - acc) % gap; d < l; d += gap) {
        const t = d / l;
        g.beginPath(); g.arc(a.x + dx * t, a.y + dy * t, rad, 0, Math.PI * 2); g.fill();
      }
      acc = (acc + l) % gap;
    }
  }

  private text(s: string, x: number, y: number, size: number, color: string): void {
    const g = this.ctx;
    g.fillStyle = color;
    g.font = `700 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(s, x, y);
  }
}
