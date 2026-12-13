// Paddles (REQ-097, DES-050): a long bar on a hinge that swings a quarter turn when its switch channel toggles.
import { dir } from './math';
import { CELL, DT, cellX, cellY, type Paddle, type World } from './types';

/** Half the bar's thickness (its ends are round). */
export const PADDLE_R = 9;
/** The hinge's round hub: wide enough that no ball fits between it and a block in the next cell. */
export const HUB_R = 20;
/** Time for the quarter turn: the tip of a 4-cell paddle moves about as fast as a ball. */
export const SWING_TIME = 0.18;
const QUARTER = 1.5707963267948966;

/** Angle in radians, clockwise on screen from pointing right. */
export const paddleAngle = (p: Paddle, k = p.k): number => (p.from + p.turn * k) * QUARTER;
/** Hinge to the center of the round tip. */
export const paddleLen = (p: Paddle): number => (p.len - 0.5) * CELL - PADDLE_R;

/** The cells a paddle sweeps, at rest or swinging; nothing else may enter them. */
export function paddleCells(p: { row: number; col: number; len: number; from: number; turn: 1 | -1 }): [number, number][] {
  const STEP = [[0, 1], [-1, 0], [0, -1], [1, 0]]; // right, down, left, up, as [row, column]
  const a = STEP[p.from], b = STEP[(p.from + p.turn + 4) % 4], out: [number, number][] = [];
  const near = (i: number) => Math.max(0, i - 0.5) ** 2;
  for (let i = 0; i < p.len; i++) for (let j = 0; j < p.len; j++) {
    if (near(i) + near(j) < (p.len - 0.5) ** 2) out.push([p.row + a[0] * i + b[0] * j, p.col + a[1] * i + b[1] * j]);
  }
  return out;
}
export const paddleAt = (w: World, r: number, c: number): boolean => !!w.paddles?.some((p) => paddleCells(p).some(([pr, pc]) => pr === r && pc === c));

export function stepPaddles(w: World): void {
  for (const p of w.paddles ?? []) p.k = p.on ? Math.min(1, p.k + DT / SWING_TIME) : Math.max(0, p.k - DT / SWING_TIME);
}
/** End of a shot: a swing still under way finishes. */
export function settlePaddles(w: World): void {
  for (const p of w.paddles ?? []) p.k = p.on ? 1 : 0;
}
/** Rows advance: paddles ride down, and one whose sweep would touch the bottom row is gone. */
export function advancePaddles(w: World): void {
  if (!w.paddles) return;
  for (const p of w.paddles) p.row -= 1;
  w.paddles = w.paddles.filter((p) => paddleCells(p).every(([r]) => r >= 1));
}

/** Contact of a circle with the paddle, with the velocity (u/s) of the bar where they touch. */
export function paddleContact(p: Paddle, bx: number, by: number, R: number): { nx: number; ny: number; depth: number; ux: number; uy: number } | null {
  const hx = cellX(p.col) + CELL / 2, hy = cellY(p.row) + CELL / 2, L = paddleLen(p);
  const rx = bx - hx, ry = by - hy, lim = PADDLE_R + R;
  if (rx * rx + ry * ry >= (L + lim) * (L + lim)) return null;
  const d = dir(paddleAngle(p));
  const h2 = rx * rx + ry * ry, hub = HUB_R + R;
  if (h2 > 0 && h2 < hub * hub && rx * d.x + ry * d.y < HUB_R) {
    const h = Math.sqrt(h2);
    return { nx: rx / h, ny: ry / h, depth: hub - h, ux: 0, uy: 0 };
  }
  const s = Math.max(0, Math.min(L, rx * d.x + ry * d.y));
  const dx = rx - d.x * s, dy = ry - d.y * s, d2 = dx * dx + dy * dy;
  if (d2 >= lim * lim) return null;
  const dist = Math.sqrt(d2);
  const way = p.on ? (p.k < 1 ? 1 : 0) : p.k > 0 ? -1 : 0; // still swinging?
  const v = (s * way * p.turn * QUARTER) / SWING_TIME;
  const n = dist > 0 ? { x: dx / dist, y: dy / dist } : { x: -d.y, y: d.x };
  return { nx: n.x, ny: n.y, depth: lim - dist, ux: -d.y * v, uy: d.x * v };
}
