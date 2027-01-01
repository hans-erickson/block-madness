// Midnight (REQ-070, DES-033): the board is dark except near light. A darkness mask covers the field;
// lights are cut out of it with a soft round sprite, then warm light is added on top. Drawing only:
// the simulation never knows about it.
import { BACK_SCALE, CELL, VISIBLE_ROWS, W, cellX, cellY, type World } from '../../sim/types';
import { frontPlane } from '../../sim/world';

type BallT = World['balls'][number];
interface Light { x: number; y: number; r: number; t: number; life: number; a: number; warm: number; plane: 0 | 1 }

/** Mask resolution relative to logical units: light is soft anyway, so half resolution is enough. */
const RES = 0.5;
const FIELD_H = VISIBLE_ROWS * CELL;
/** How dark the unlit board is (opacity of the mask). */
const DARK = 0.965;
/** Light radii in cells (REQ-070). */
export const LIGHT = { ball: 1.5, hot: 2.6, backBall: 0.8, glow: 1.0, faint: 0.7, flare: 5, flareBreak: 6, bomb: 3.5, melt: 2.5, overload: 4, web: 1.6, laser: 0.9, owl: 3.2, tunnel: 1.1, spinner: 2.8, bulb: 5.5, moon: 1.5, moonBall: 2.2, burn: 2.0 } as const;

function sprite(rgb: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${rgb},1)`); grad.addColorStop(0.35, `rgba(${rgb},0.9)`);
  grad.addColorStop(0.7, `rgba(${rgb},0.35)`); grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** How many shots after its own a Moonlight volley's light lasts (REQ-102). */
const MOON_SHOTS = 2;

const isHot = (b: BallT) => b.mutation === 'fire' || b.mad.includes('magma') || (b.meteor > 0 && b.mad.includes('meteor'));

export class Midnight {
  on = false;
  private lights: Light[] = [];
  /** Blocks glowing after a hit: id → 1 fading to 0 over GLOW_S. */
  private glow = new Map<number, number>();
  private mask: HTMLCanvasElement | null = null;
  private white: CanvasImageSource | null = null;
  private warm: CanvasImageSource | null = null;
  private cool: CanvasImageSource | null = null;
  /** Blocks hit during a Moonlight volley (REQ-102): id → the last shot it stays lit through, and its light (1, fading to 0 after). */
  private moonlit = new Map<number, { until: number; a: number }>();
  /** Blocks hit since the last draw, to be moonlit if the shot has Moonlight madness. */
  private fresh: number[] = [];
  /** Blocks hit by balls that carry moonlight (REQ-106), since the last draw. */
  private freshMoon: number[] = [];

  /** Lights for this frame only (fireflies, spotlights), cleared after each draw. */
  private steady: { x: number; y: number; r: number; a: number; warm: number; plane: 0 | 1 }[] = [];
  /** Polygons of light for this frame only (a beam's lit area, REQ-134): x, y pairs. */
  private polys: { pts: number[]; a: number; plane: 0 | 1 }[] = [];
  /** The only dark board of two (REQ-105), or null when every board is dark. */
  only: 0 | 1 | null = null;
  /** Spinners that glow, by id, 0..1 (REQ-108). */
  spins = new Map<number, number>();
  /** The board in front, where a light falls unless it names the other. */
  plane: 0 | 1 = 0;

  reset(mode: boolean | 'A' | 'B'): void {
    this.on = !!mode;
    this.only = mode === 'A' ? 0 : mode === 'B' ? 1 : null;
    this.plane = 0;
    this.lights = [];
    this.steady = [];
    this.polys = [];
    this.glow.clear();
    this.moonlit.clear();
    this.fresh = [];
    this.freshMoon = [];
  }

  /** A light at (x, y) of `cells` radius that fades over `life` seconds; `warm` adds a warm tint on top. */
  light(x: number, y: number, cells: number, life: number, a = 1, warm = 0, plane = this.plane): void {
    if (this.on && this.lights.length < 120) this.lights.push({ x, y, r: cells * CELL, t: 0, life, a, warm, plane });
  }

  /** A light for this frame only, `cells` in radius. */
  glowAt(x: number, y: number, cells: number, a: number, warm = 0, plane = this.plane): void {
    if (this.on && this.steady.length < 200) this.steady.push({ x, y, r: cells * CELL, a, warm, plane });
  }

  /** A polygon of light for this frame only, given as x, y pairs. */
  glowPoly(pts: number[], a: number, plane = this.plane): void {
    if (this.on && this.polys.length < 400 && pts.length >= 6) this.polys.push({ pts, a, plane });
  }

  /** A ball carrying moonlight hit a block (REQ-106): it stays lit as after a Moonlight volley. */
  moonHit(id: number): void { if (this.on) this.freshMoon.push(id); }

  /** A block was hit: it glows for a moment and fades. */
  blockHit(id: number): void {
    if (!this.on) return;
    this.glow.set(id, 1);
    this.fresh.push(id);
  }

  /**
   * Draw the darkness over the field with every light cut out of it, then the warm glows. `front` are
   * the balls on the plane in front, `back` those behind (drawn smaller); `off` is the row-advance offset and `alpha` fades it during a flip.
   */
  draw(g: CanvasRenderingContext2D, w: World, front: BallT[], back: BallT[], off: number, dt: number, alpha = 1): void {
    if (!this.on) return;
    const here = (l: { plane: 0 | 1 }) => this.only === null || l.plane === this.only;
    if (!this.mask) {
      this.mask = document.createElement('canvas');
      this.mask.width = Math.ceil(W * RES); this.mask.height = Math.ceil(FIELD_H * RES);
      this.white = sprite('255,255,255');
      this.warm = sprite('255,176,96');
      this.cool = sprite('190,210,255');
      // As bitmaps when they are ready: see pictures.ts.
      if (typeof createImageBitmap === 'function') for (const k of ['white', 'warm', 'cool'] as const) void createImageBitmap(this[k] as HTMLCanvasElement).then((b) => { this[k] = b; }, () => { /* it stays a canvas */ });
    }
    // Moonlight (REQ-102): what the volley hits stays lit until the shot ends, then fades.
    const moon = w.madness.includes('moonlight');
    // A block lit by Moonlight stays lit through the next MOON_SHOTS shots, so later shots can be aimed by it.
    for (const id of moon ? [...this.fresh, ...this.freshMoon] : this.freshMoon) this.moonlit.set(id, { until: w.shot + MOON_SHOTS, a: 1 });
    for (const [id, m] of this.moonlit) {
      if (w.shot <= m.until) continue;
      m.a -= dt / 0.8;
      if (m.a <= 0) this.moonlit.delete(id);
    }
    this.fresh = [];
    this.freshMoon = [];
    for (const [id, v] of this.glow) { const n = v - dt / 0.6; if (n <= 0) this.glow.delete(id); else this.glow.set(id, n); }
    for (const l of this.lights) l.t += dt;
    this.lights = this.lights.filter((l) => l.t < l.life);

    const m = this.mask.getContext('2d')!;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.globalCompositeOperation = 'source-over';
    m.globalAlpha = 1;
    m.clearRect(0, 0, this.mask.width, this.mask.height);
    m.fillStyle = `rgba(2,3,9,${DARK})`;
    // Only the rows above the red line go dark: the line and the launcher below stay visible.
    m.fillRect(0, 0, this.mask.width, cellY(0) * RES);
    m.setTransform(RES, 0, 0, RES, 0, 0);
    m.globalCompositeOperation = 'destination-out';
    const spr = this.white!;
    const cut = (x: number, y: number, r: number, a: number) => {
      if (a <= 0) return;
      m.globalAlpha = Math.min(1, a);
      m.drawImage(spr, x - r, y - r, 2 * r, 2 * r);
    };
    const warmGlows: { x: number; y: number; r: number; a: number }[] = [];
    const coolGlows: { x: number; y: number; r: number; a: number }[] = [];

    for (const b of front) {
      if (b.state !== 'flying' && b.state !== 'falling') continue;
      if (isHot(b)) { cut(b.x, b.y, LIGHT.hot * CELL, 1); cut(b.x, b.y, LIGHT.hot * CELL * 0.6, 1); warmGlows.push({ x: b.x, y: b.y, r: CELL * 1.3, a: 0.35 }); }
      else cut(b.x, b.y, LIGHT.ball * CELL, 0.95);
      // Owl's eye (REQ-103): a ball a bird has thrown lights a wide circle until it comes home.
      if (b.thrown) { cut(b.x, b.y, LIGHT.owl * CELL, 0.9); warmGlows.push({ x: b.x, y: b.y, r: CELL * 0.9, a: 0.2 }); }
      if (b.lantern) cut(b.x, b.y, LIGHT.hot * CELL, 1);
      if (b.moon || b.mad.includes('moonlight')) { cut(b.x, b.y, LIGHT.moonBall * CELL, 0.9); coolGlows.push({ x: b.x, y: b.y, r: CELL, a: 0.3 }); }
    }
    for (const b of back) {
      if (b.state !== 'flying') continue;
      const x = W / 2 + (b.x - W / 2) * BACK_SCALE, y = FIELD_H / 2 + (b.y - FIELD_H / 2) * BACK_SCALE;
      cut(x, y, LIGHT.backBall * CELL, 0.5);
    }
    for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++) for (let c = 0; c < w.grid[r].length; c++) {
      const cell = w.grid[r][c];
      if (!cell) continue;
      const cx = cellX(c) + CELL / 2, cy = cellY(r) + CELL / 2 + off;
      if (cell.t === 'block') {
        const o = cell.other; // half blocks share the cell's light (REQ-141)
        const gl = Math.max(this.glow.get(cell.id) ?? 0, o ? this.glow.get(o.id) ?? 0 : 0);
        if (gl > 0) { cut(cx, cy, LIGHT.glow * CELL, gl); warmGlows.push({ x: cx, y: cy, r: CELL * 0.6, a: 0.25 * gl }); }
        if (cell.heat) cut(cx, cy, (0.8 + 1.2 * cell.heat) * CELL, 0.3 + 0.7 * cell.heat);
        // A burning block (Magma, fire balls) lights its neighbors with a warm glow; a fire block smolders.
        if (cell.burn > 0 || (o && o.burn > 0)) { cut(cx, cy, LIGHT.burn * CELL, 0.85); warmGlows.push({ x: cx, y: cy, r: CELL * 0.9, a: 0.25 }); }
        if (cell.kind === 'fire' || o?.kind === 'fire') { cut(cx, cy, 0.9 * CELL, 0.5); warmGlows.push({ x: cx, y: cy, r: CELL * 0.5, a: 0.12 }); }
        const ml = Math.max(this.moonlit.get(cell.id)?.a ?? 0, o ? this.moonlit.get(o.id)?.a ?? 0 : 0);
        if (ml > 0) { cut(cx, cy, LIGHT.moon * CELL, ml); coolGlows.push({ x: cx, y: cy, r: CELL * 0.7, a: 0.22 * ml }); }
        // A bulb lights its part of the board while its switch is on (REQ-105).
        if (cell.bulb) {
          const on = !!w.channels?.[cell.lamp!];
          cut(cx, cy, (on ? LIGHT.bulb : LIGHT.faint) * CELL, on ? 1 : 0.12);
          if (on) { cut(cx, cy, LIGHT.bulb * CELL * 0.8, 0.9); warmGlows.push({ x: cx, y: cy, r: CELL * 2.2, a: 0.22 }); }
        }
        if (cell.beacon) cut(cx, cy, LIGHT.glow * CELL, 0.6); // a beacon's lamp (REQ-134)
        if (cell.kind === 'flare' || o?.kind === 'flare' || cell.kind === 'gem' || cell.kind === 'jar' || cell.kind === 'moon') cut(cx, cy, LIGHT.faint * CELL, cell.kind === 'gem' ? 0.5 : 0.35);
      } else if (cell.t === 'spinner' && this.spins.has(cell.id)) {
        // A spinning spinner lights the blocks around it, and fades as it slows (REQ-108).
        const v = this.spins.get(cell.id)!;
        cut(cx, cy, LIGHT.spinner * CELL, v);
        warmGlows.push({ x: cx, y: cy, r: CELL * 1.2, a: 0.28 * v });
      } else if (cell.t === 'tunnel' && this.only !== null) {
        // Light from the bright board falls through the tunnel (REQ-105).
        cut(cx, cy, LIGHT.tunnel * CELL, 0.55);
        coolGlows.push({ x: cx, y: cy, r: CELL * 0.7, a: 0.1 });
      } else if (cell.t === 'fuseLine' && cell.lit !== undefined) {
        // A burning fuse line lights its way (REQ-124).
        cut(cx, cy, LIGHT.spinner * CELL, 0.8);
        warmGlows.push({ x: cx, y: cy, r: CELL, a: 0.3 });
      } else if (cell.t === 'portal' || cell.t === 'channel' || cell.t === 'pickup' || cell.t === 'switch' || cell.t === 'tunnel') {
        cut(cx, cy, LIGHT.faint * CELL, 0.35);
      }
    }
    // The tornado (REQ-079) carries a dim light, and its held balls light their own way.
    if (w.tornado) {
      // On the board behind (REQ-067) it is drawn smaller and its light is weaker, as for the balls there.
      const behind = !!w.back && w.tornado.plane !== frontPlane(w), s = behind ? BACK_SCALE : 1, k = behind ? 0.6 : 1;
      const lit = (x: number, y: number, r: number, a: number) => cut(W / 2 + (x - W / 2) * s, FIELD_H / 2 + (y - FIELD_H / 2) * s, r * s, a * k);
      lit(w.tornado.x, w.tornado.y - CELL * 0.4, 2.2 * CELL, 0.45);
      for (const h of w.tornado.held) lit(h.ball.x, h.ball.y, LIGHT.ball * CELL, 0.8);
    }
    for (const l of this.steady.filter(here)) { cut(l.x, l.y, l.r, l.a); if (l.warm) warmGlows.push({ x: l.x, y: l.y, r: l.r * 0.5, a: l.warm }); }
    this.steady = [];
    for (const p of this.polys.filter(here)) {
      m.globalAlpha = Math.min(1, p.a);
      m.beginPath();
      m.moveTo(p.pts[0], p.pts[1]);
      for (let i = 2; i < p.pts.length; i += 2) m.lineTo(p.pts[i], p.pts[i + 1]);
      m.closePath();
      m.fill();
    }
    this.polys = [];
    for (const l of this.lights.filter(here)) {
      const k = 1 - l.t / l.life;
      const a = l.a * Math.sqrt(k); // holds bright, then fades
      cut(l.x, l.y, l.r, a);
      if (l.warm) warmGlows.push({ x: l.x, y: l.y, r: l.r * 0.5, a: l.warm * k });
    }

    g.save();
    g.globalAlpha = alpha;
    g.drawImage(this.mask, 0, 0, W, FIELD_H);
    g.globalCompositeOperation = 'lighter';
    for (const s of warmGlows) {
      g.globalAlpha = alpha * Math.min(1, s.a);
      g.drawImage(this.warm!, s.x - s.r, s.y - s.r, 2 * s.r, 2 * s.r);
    }
    for (const s of coolGlows) {
      g.globalAlpha = alpha * Math.min(1, s.a);
      g.drawImage(this.cool!, s.x - s.r, s.y - s.r, 2 * s.r, 2 * s.r);
    }
    g.restore();
  }
}
