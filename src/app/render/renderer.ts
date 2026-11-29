// Canvas 2D renderer (DES-013). Reads world state; never mutates it.
import {
  BALL_R, BUMPER_R, CELL, CELL_INSET, COLS, LAUNCH_Y, PICKUP_R, PORTAL_R, SPIDER_R, SPINNER_R, VISIBLE_ROWS, W,
  cellX, cellY,
  type Block, type GameEvent, type MadnessKind, type World,
} from '../../sim/types';

export const LOGICAL_W = W;
export const LOGICAL_H = LAUNCH_Y;

interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string }
interface Flash { kind: 'h' | 'v'; r: number; c: number; life: number }
interface Blast { x: number; y: number; t: number }
interface Floater { text: string; x: number; y: number; t: number; life: number; color: string; size: number; pop: boolean }
interface Faller { x: number; y: number; vy: number; life: number }

export interface Overlay {
  preview: { x: number; y: number }[] | null;
  aiming: boolean;
  cancel: boolean;
  /** Aiming the instant reserve during flight (DES-010). */
  aimingInstant: boolean;
  /** An instant reserve is held. */
  instantHeld: boolean;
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
  failLine: '#ff3b55',
  web: 'rgba(235,235,255,0.85)',
};

function blockColor(b: Block, maxHp: number): string {
  switch (b.kind) {
    case 'steel': return PAL.steel;
    case 'bomb': return '#ff7a2f';
    case 'push': return '#4f6fa8';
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

/** Madness type colors (DES-011), shared with the HUD. */
export const MADNESS_COLOR: Record<MadnessKind, string> = {
  split: '#ff5fa2', mirror: '#3fd8ff', mega: '#ffa53a', pierce: '#7dff6a', inferno: '#ff4030', instant: '#ffd23a',
};
const ELEMENT_COLOR = { fire: '#ff6a2b', ice: '#8fe3ff', heavy: '#b9a48c' } as const;

const portalColor = (pair: string) => `hsl(${(pair.charCodeAt(0) * 47) % 360}, 85%, 62%)`;

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private scale = 1;
  private particles: Particle[] = [];
  private flashes: Flash[] = [];
  private fallers: Faller[] = [];
  private blasts: Blast[] = [];
  private floaters: Floater[] = [];
  /** Pushed stacks sliding up (REQ-050): k goes 1 → 0 over 0.15 s. */
  private slides: { c: number; r0: number; r1: number; k: number }[] = [];
  private shake = 0;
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
    this.blasts = [];
    this.floaters = [];
    this.slides = [];
    this.shake = 0;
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
      else if (e.type === 'bomb') this.explode(cellX(e.c) + CELL / 2, cellY(e.r) + CELL / 2);
      else if (e.type === 'dmg' && this.floaters.length < 80)
        this.floaters.push({ text: `−${e.amount}`, x: cellX(e.c) + CELL / 2, y: cellY(e.r) + CELL * 0.3, t: 0, life: 0.9, color: '#ffd0a0', size: CELL * 0.42, pop: false });
      else if (e.type === 'allClear')
        this.floaters.push({ text: 'Success!', x: W / 2, y: LOGICAL_H * 0.42, t: 0, life: 1.6, color: '#7CFFB2', size: CELL * 1.6, pop: true });
      else if (e.type === 'spiderFall') this.fallers.push({ x: e.x, y: e.y, vy: 0, life: 1.2 });
      else if (e.type === 'advance') this.advanceT = 1;
      else if (e.type === 'push') this.slides.push({ c: e.c, r0: e.r0 + 1, r1: e.r1 + 1, k: 1 });
    }
  }

  /** Bomb explosion: flash, two shock-wave rings, debris and sparks, screen shake (DES-013). */
  private explode(x: number, y: number): void {
    this.blasts.push({ x, y, t: 0 });
    this.shake = Math.max(this.shake, 0.25);
    const colors = ['#ffdd57', '#ff9a3c', '#ff5a2b', '#9aa0aa', '#ffffff'];
    for (let i = 0; i < 30 && this.particles.length < 300; i++) {
      const a = (i / 30) * Math.PI * 2 + (i % 3) * 0.4;
      const sp = px(300 + ((i * 97) % 700));
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - px(200), life: 0.5 + (i % 5) * 0.1, color: colors[i % colors.length] });
    }
  }

  draw(w: World, ov: Overlay, dt: number): void {
    this.time += dt;
    const g = this.ctx;
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    g.fillStyle = PAL.bg;
    g.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

    // Screen shake after explosions.
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const m = px(14) * (this.shake / 0.25);
      g.translate(Math.sin(this.time * 91) * m, Math.cos(this.time * 77) * m);
    }

    // Grid.
    g.strokeStyle = PAL.grid;
    g.lineWidth = 1;
    g.beginPath();
    for (let c = 1; c < COLS; c++) { g.moveTo(c * CELL, 0); g.lineTo(c * CELL, cellY(0)); }
    for (let r = 0; r < VISIBLE_ROWS; r++) { g.moveTo(0, r * CELL); g.lineTo(W, r * CELL); }
    g.stroke();
    // The bottom row is out of bounds; the fail line is its top edge (REQ-009): the only limit drawn.
    g.fillStyle = PAL.danger;
    g.fillRect(0, cellY(0), W, CELL);
    g.save();
    g.shadowColor = PAL.failLine;
    g.shadowBlur = px(24);
    g.strokeStyle = PAL.failLine;
    g.lineWidth = px(7);
    g.beginPath(); g.moveTo(0, cellY(0)); g.lineTo(W, cellY(0)); g.stroke();
    g.restore();

    // Row-advance tween: draw the grid shifted up and ease down.
    this.advanceT = Math.max(0, this.advanceT - dt / 0.2);
    const off = -CELL * this.advanceT * this.advanceT;
    g.save();
    g.translate(0, off);
    this.drawCells(w, dt);
    this.drawWalls(w);
    this.drawWebs(w);
    g.restore();
    this.drawSpiders(w, off);
    this.drawFlashes(dt);
    this.drawBlasts(dt);
    this.drawBalls(w);
    this.drawParticles(dt);
    this.drawFloaters(dt);
    this.drawLauncher(w, ov);
    if (ov.preview) this.drawPreview(ov.preview, ov.aimingInstant);
    if (ov.showFps !== null) {
      g.fillStyle = '#8f8';
      g.font = `${px(24) * 2}px monospace`;
      g.textAlign = 'left';
      g.fillText(`${ov.showFps.toFixed(0)} fps  balls ${w.balls.length}`, 8, px(30) * 2);
    }
  }

  private drawCells(w: World, dt = 0): void {
    const g = this.ctx;
    for (const s of this.slides) s.k = Math.max(0, s.k - dt / 0.15);
    this.slides = this.slides.filter((s) => s.k > 0);
    const slide = (r: number, c: number) => {
      for (const s of this.slides) if (s.c === c && r >= s.r0 && r <= s.r1) return CELL * s.k * s.k;
      return 0;
    };
    for (let r = 0; r < Math.min(VISIBLE_ROWS + 1, w.grid.length); r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = w.grid[r][c];
        if (!cell) continue;
        const x0 = cellX(c), y0 = cellY(r) + (this.slides.length ? slide(r, c) : 0), cx = x0 + CELL / 2, cy = y0 + CELL / 2;
        switch (cell.t) {
          case 'block': this.drawBlock(cell, x0, y0, r); break;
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

  private drawBlock(b: Block, x0: number, y0: number, row: number): void {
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
      case 'push':
        // A faint up arrow behind the HP number (REQ-050).
        g.fillStyle = 'rgba(255,255,255,0.32)';
        g.beginPath();
        g.moveTo(cx, y + q(12)); g.lineTo(cx + q(22), y + q(38)); g.lineTo(cx + q(9), y + q(38));
        g.lineTo(cx + q(9), y + s - q(12)); g.lineTo(cx - q(9), y + s - q(12)); g.lineTo(cx - q(9), y + q(38));
        g.lineTo(cx - q(22), y + q(38)); g.closePath(); g.fill();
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
      case 'fire': case 'ice': case 'heavy':
        this.elementIcon(b.kind, cx, cy, q(34));
        break;
    }
    if (b.frozen > 0) {
      // Frost overlay with ice crystals (REQ-030).
      g.fillStyle = 'rgba(190,235,255,0.55)';
      g.beginPath(); g.roundRect(x, y, s, s, q(10)); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.lineWidth = q(3);
      g.beginPath();
      for (const [ax, ay, l] of [[x + q(18), y + q(20), 14], [x + s - q(20), y + s - q(22), 12], [x + s - q(22), y + q(18), 9]]) {
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI) / 3;
          g.moveTo(ax - Math.cos(a) * q(l), ay - Math.sin(a) * q(l)); g.lineTo(ax + Math.cos(a) * q(l), ay + Math.sin(a) * q(l));
        }
      }
      g.stroke();
    }
    if (b.burn > 0) this.flames(x, y, s, b.id);
    if (row === 1) {
      // One row above the fail line: pulsing danger outline.
      g.strokeStyle = `rgba(255,59,85,${0.55 + 0.45 * Math.sin(this.time * 8)})`;
      g.lineWidth = q(7);
      g.beginPath(); g.roundRect(x + q(3), y + q(3), s - q(6), s - q(6), q(9)); g.stroke();
    }
    if (b.hidesSpinner) {
      g.fillStyle = 'rgba(255,209,102,0.35)';
      g.beginPath(); g.arc(cx, cy, q(30), 0, Math.PI * 2); g.fill();
    }
    if (b.kind === 'web') return; // drawWebs labels it with the web's HP
    this.text(String(b.hp), cx, cy + q(2), b.hp >= 100 ? q(30) : q(40), PAL.text);
  }

  /** Element symbols: flame, snowflake, weight (REQ-030). */
  private elementIcon(kind: 'fire' | 'ice' | 'heavy', cx: number, cy: number, r: number): void {
    const g = this.ctx;
    g.save();
    g.globalAlpha = 0.55;
    g.translate(cx, cy);
    if (kind === 'fire') {
      g.fillStyle = '#ffe08a';
      g.beginPath();
      g.moveTo(0, -r);
      g.bezierCurveTo(r * 0.9, -r * 0.2, r * 0.8, r * 0.9, 0, r);
      g.bezierCurveTo(-r * 0.8, r * 0.9, -r * 0.9, -r * 0.1, -r * 0.2, -r * 0.4);
      g.bezierCurveTo(-r * 0.1, -r * 0.1, 0, -r * 0.5, 0, -r);
      g.fill();
    } else if (kind === 'ice') {
      g.strokeStyle = '#ffffff';
      g.lineWidth = r * 0.16;
      g.lineCap = 'round';
      g.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3 + Math.PI / 2;
        const dx = Math.cos(a) * r, dy = Math.sin(a) * r;
        g.moveTo(-dx, -dy); g.lineTo(dx, dy);
        for (const sgn of [1, -1]) {
          const bx = dx * 0.6 * sgn, by = dy * 0.6 * sgn;
          g.moveTo(bx, by); g.lineTo(bx + (Math.cos(a + 0.8) * r * 0.3) * sgn, by + (Math.sin(a + 0.8) * r * 0.3) * sgn);
          g.moveTo(bx, by); g.lineTo(bx + (Math.cos(a - 0.8) * r * 0.3) * sgn, by + (Math.sin(a - 0.8) * r * 0.3) * sgn);
        }
      }
      g.stroke();
    } else {
      g.fillStyle = '#2b241d';
      g.beginPath();
      g.moveTo(-r * 0.55, -r * 0.35); g.lineTo(r * 0.55, -r * 0.35); g.lineTo(r * 0.85, r * 0.8); g.lineTo(-r * 0.85, r * 0.8);
      g.closePath(); g.fill();
      g.strokeStyle = '#2b241d';
      g.lineWidth = r * 0.18;
      g.beginPath(); g.arc(0, -r * 0.55, r * 0.3, Math.PI, 0); g.stroke();
    }
    g.restore();
  }

  /** Animated flames over a burning block (REQ-044). */
  private flames(x: number, y: number, s: number, seed: number): void {
    const g = this.ctx;
    g.fillStyle = 'rgba(255,110,30,0.28)';
    g.beginPath(); g.roundRect(x, y, s, s, px(10)); g.fill();
    for (let i = 0; i < 4; i++) {
      const fx = x + s * (0.15 + i * 0.23);
      const h = s * (0.35 + 0.2 * Math.sin(this.time * 13 + seed + i * 1.7));
      const base = y + s * 0.95;
      g.fillStyle = i % 2 ? 'rgba(255,200,60,0.9)' : 'rgba(255,90,20,0.9)';
      g.beginPath();
      g.moveTo(fx - s * 0.1, base);
      g.quadraticCurveTo(fx - s * 0.08, base - h * 0.6, fx + Math.sin(this.time * 9 + i) * s * 0.04, base - h);
      g.quadraticCurveTo(fx + s * 0.08, base - h * 0.6, fx + s * 0.1, base);
      g.fill();
    }
  }

  private drawWalls(w: World): void {
    const g = this.ctx;
    for (const m of w.walls) {
      if (m.axis === 'h' && m.row >= VISIBLE_ROWS) continue;
      g.save();
      // Draw in a local frame where the wall travels along +x (DES-013): vertical walls are the same
      // beam turned upright, local x measured upward from the bottom of row 0.
      let bx: number, r0: number, r1: number;
      if (m.axis === 'h') {
        g.translate(0, cellY(m.row) + CELL / 2);
        bx = m.x; r0 = cellX(m.min); r1 = cellX(m.max) + m.len * CELL;
      } else {
        const base = cellY(0) + CELL;
        g.translate(cellX(m.col) + CELL / 2, base);
        g.rotate(-Math.PI / 2);
        bx = base - (m.y + m.len * CELL); r0 = m.min * CELL; r1 = (m.max + m.len) * CELL;
      }
      this.drawBeam(bx, m.len * CELL, r0, r1, m.max > m.min ? m.dir : 0);
      g.restore();
    }
  }

  /** A machine-like beam from local x = bx, `len` long, centred on y = 0, with a rail from r0 to r1. */
  private drawBeam(bx: number, len: number, r0: number, r1: number, dir: number): void {
    const g = this.ctx;
    const wd = len - 2 * CELL_INSET, x = bx + CELL_INSET, h = CELL - 2 * CELL_INSET, y = -h / 2;
    // Rail showing the range of travel.
    g.strokeStyle = 'rgba(150,160,185,0.35)';
    g.lineWidth = px(6);
    g.beginPath(); g.moveTo(r0 + px(10), 0); g.lineTo(r1 - px(10), 0); g.stroke();
    g.fillStyle = 'rgba(150,160,185,0.5)';
    for (const rx of [r0 + px(10), r1 - px(10)]) { g.beginPath(); g.arc(rx, 0, px(7), 0, Math.PI * 2); g.fill(); }
    // Beam body with a metallic gradient.
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#c9d0de'); grad.addColorStop(0.5, '#7d869b'); grad.addColorStop(1, '#4b5264');
    g.fillStyle = grad;
    g.beginPath(); g.roundRect(x, y, wd, h, px(10)); g.fill();
    // Hazard stripes along both long bands.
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
    if (dir) {
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = px(5);
      const mid = x + wd / 2;
      for (const k of [-1, 0, 1]) {
        const ax = mid + k * px(22);
        g.beginPath(); g.moveTo(ax - dir * px(7), -px(9)); g.lineTo(ax + dir * px(7), 0); g.lineTo(ax - dir * px(7), px(9)); g.stroke();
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
      const curled = s.curl > 0;
      const y = s.y + (onGrid ? off : 0);
      if (!onGrid) {
        g.strokeStyle = 'rgba(220,220,240,0.6)';
        g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(s.x, 0); g.lineTo(s.x, y); g.stroke();
      }
      const moving = !curled && s.state !== 'hanging' && s.state !== 'webbing';
      const speed = s.state === 'crawling' ? 10 : 18;
      if (s.state === 'webbing') this.spiderBody(s.x, y - px(8), 0, false, 0.8);
      else if (curled) {
        g.globalAlpha = 0.75;
        this.spiderBody(s.x, y + px(6), 0, false, 0.8, true);
        g.globalAlpha = 1;
      } else this.spiderBody(s.x, y, moving ? Math.sin(this.time * speed) * 0.25 : 0);
      if (s.state !== 'webbing') {
        // Hit points as pips above the spider.
        g.fillStyle = curled ? 'rgba(255,255,255,0.4)' : '#ff8fb0';
        // Above the spider, or below it when it hangs at the top edge.
        const py = y - SPIDER_R - px(16) < px(10) ? y + SPIDER_R + px(18) : y - SPIDER_R - px(16);
        for (let i = 0; i < s.hp; i++) {
          g.beginPath(); g.arc(s.x + (i - (s.hp - 1) / 2) * px(16), py, px(5), 0, Math.PI * 2); g.fill();
        }
      }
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

  private spiderBody(x: number, y: number, wiggle: number, upsideDown = false, scale = 1, curled = false): void {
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
        if (curled) {
          // Legs folded in over the body.
          g.lineTo(side * Math.cos(a) * 14, Math.sin(a) * 10);
          g.lineTo(side * 4, Math.sin(a) * 6 + 4);
        } else {
          g.lineTo(side * Math.cos(a) * 22, Math.sin(a) * 18);
          g.lineTo(side * Math.cos(a) * 34, Math.sin(a) * 18 + 12);
        }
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
    }
    g.globalAlpha = 1;
    this.flashes = this.flashes.filter((f) => f.life > 0);
  }

  private drawBlasts(dt: number): void {
    const g = this.ctx;
    for (const b of this.blasts) {
      b.t += dt;
      const R = CELL * 2.6; // covers the 5 × 5 blast
      if (b.t < 0.12) {
        g.fillStyle = `rgba(255,255,240,${0.85 * (1 - b.t / 0.12)})`;
        g.beginPath(); g.arc(b.x, b.y, R * 0.9, 0, Math.PI * 2); g.fill();
      }
      const fire = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, R * Math.min(1, b.t / 0.15));
      const a = Math.max(0, 1 - b.t / 0.45);
      fire.addColorStop(0, `rgba(255,240,170,${a})`);
      fire.addColorStop(0.5, `rgba(255,140,40,${a * 0.8})`);
      fire.addColorStop(1, 'rgba(255,60,20,0)');
      g.fillStyle = fire;
      g.beginPath(); g.arc(b.x, b.y, R, 0, Math.PI * 2); g.fill();
      for (const [delay, color] of [[0, '255,230,160'], [0.08, '255,120,60']] as const) {
        const t = (b.t - delay) / 0.45;
        if (t <= 0 || t >= 1) continue;
        g.strokeStyle = `rgba(${color},${1 - t})`;
        g.lineWidth = px(14) * (1 - t) + px(2);
        g.beginPath(); g.arc(b.x, b.y, R * (0.3 + t), 0, Math.PI * 2); g.stroke();
      }
    }
    this.blasts = this.blasts.filter((b) => b.t < 0.6);
  }

  private drawFloaters(dt: number): void {
    const g = this.ctx;
    for (const f of this.floaters) {
      f.t += dt;
      const k = f.t / f.life;
      g.globalAlpha = Math.max(0, k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
      const size = f.pop ? f.size * (k < 0.15 ? 0.5 + (k / 0.15) * 0.6 : k < 0.25 ? 1.1 - ((k - 0.15) / 0.1) * 0.1 : 1) : f.size;
      const y = f.y - (f.pop ? 0 : CELL * 0.9 * k);
      g.save();
      g.lineWidth = size * 0.12;
      g.strokeStyle = 'rgba(10,12,30,0.85)';
      g.font = `800 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.strokeText(f.text, f.x, y);
      g.fillStyle = f.color;
      g.fillText(f.text, f.x, y);
      g.restore();
    }
    g.globalAlpha = 1;
    this.floaters = this.floaters.filter((f) => f.t < f.life);
  }

  private drawBalls(w: World): void {
    const g = this.ctx;
    const mad = w.madness.length ? MADNESS_COLOR[w.madness[0]] : null;
    const mad2 = w.madness.length > 1 ? MADNESS_COLOR[w.madness[1]] : null;
    const colorOf = (b: World['balls'][number]) => (b.mutation ? ELEMENT_COLOR[b.mutation] : mad ?? PAL.ball);
    // Short trails for madness and element balls.
    g.lineCap = 'round';
    for (const b of w.balls) {
      if (b.state !== 'flying' || (!b.mutation && !mad)) continue;
      const tx = b.x - b.vx * 0.03, ty = b.y - b.vy * 0.03;
      const grad = g.createLinearGradient(b.x, b.y, tx, ty);
      grad.addColorStop(0, colorOf(b));
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.strokeStyle = grad;
      g.lineWidth = b.r * 1.6;
      g.globalAlpha = 0.6;
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(tx, ty); g.stroke();
    }
    g.globalAlpha = 1;
    // Batched fill per color.
    const groups = new Map<string, World['balls']>();
    for (const b of w.balls) {
      if (b.state !== 'flying') continue;
      const c = colorOf(b);
      if (!groups.has(c)) groups.set(c, []);
      groups.get(c)!.push(b);
    }
    for (const [c, bs] of groups) {
      g.fillStyle = c;
      g.beginPath();
      for (const b of bs) { g.moveTo(b.x + b.r, b.y); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); }
      g.fill();
    }
    // Combined madness: a ring in the second type's color (DES-011).
    if (mad2) {
      g.strokeStyle = mad2;
      g.lineWidth = BALL_R * 0.5;
      g.beginPath();
      for (const b of w.balls) if (b.state === 'flying' && !b.mutation) { g.moveTo(b.x + b.r, b.y); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); }
      g.stroke();
    }
    // Charged balls glow white, pointing up (REQ-050).
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = BALL_R * 0.4;
    g.beginPath();
    for (const b of w.balls) {
      if (b.state !== 'flying' || !b.charged) continue;
      const rr = b.r + BALL_R * 0.6;
      g.moveTo(b.x - rr * 0.7, b.y - rr * 0.2); g.lineTo(b.x, b.y - rr); g.lineTo(b.x + rr * 0.7, b.y - rr * 0.2);
    }
    g.stroke();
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
      const ready = w.meters.find((m) => m.ready && m.type !== 'instant');
      g.fillStyle = ready ? MADNESS_COLOR[ready.type] : PAL.ball;
      g.beginPath(); g.arc(x, y, BALL_R, 0, Math.PI * 2); g.fill();
      const n = Math.max(1, w.volley - w.captured);
      this.text(ov.cancel ? 'release to cancel' : `×${n}`, x + (x > W - CELL * 3 ? -CELL * 1.8 : CELL * 1.8), y - CELL * 0.2, CELL * 0.5, ov.cancel ? '#ff5a6e' : '#ffcf5a');
    }
    if (ov.instantHeld && w.phase === 'flying') {
      // The instant reserve can be fired now (REQ-045).
      const sx = w.firstReturnX ?? w.launcherX;
      const pulse = 1 + 0.15 * Math.sin(this.time * 10);
      g.strokeStyle = MADNESS_COLOR.instant;
      g.lineWidth = CELL * 0.1;
      g.beginPath(); g.arc(sx, y, CELL * 0.5 * pulse, 0, Math.PI * 2); g.stroke();
      const n = Math.max(1, w.volley - w.captured);
      this.text(`INSTANT ×${n}`, sx + (sx > W - CELL * 4 ? -CELL * 2.4 : CELL * 2.4), y - CELL * 0.2, CELL * 0.5, MADNESS_COLOR.instant);
    }
  }

  private drawPreview(pts: { x: number; y: number }[], secondary: boolean): void {
    const g = this.ctx;
    g.fillStyle = secondary ? MADNESS_COLOR.instant : 'rgba(255,255,255,0.85)';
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
