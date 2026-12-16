// Birds (REQ-086, DES-047): they fly back and forth above the board during a shot. A ball that touches one
// is caught, carried a moment, and thrown at a block in sight, or else at the way out.
import { PI, dir } from './math';
import { THROW_HOMING_STEPS, fixVelocity, letPassOut, overlaps } from './physics';
import { BALL_R, CELL, COLS, DT, VISIBLE_ROWS, W, cellX, cellY, isBreakable, type Ball, type GameEvent, type World } from './types';
import { trapSteps } from './tornado';
import { wallOccupies } from './world';

export const BIRD_R = 15;
/** Carrying time, the longest extra wait for clear air and something to throw at, and the rest before the next catch (steps). */
export const CARRY_STEPS = Math.round(0.9 * 240);
export const CLEAR_STEPS = 3 * 240;
export const REST_STEPS = Math.round(0.6 * 240);
/** Release angle below the horizontal when there is nothing to aim at, in radians: 25° to 65°. */
const ANGLE_MIN = (25 * PI) / 180, ANGLE_MAX = (65 * PI) / 180;

/** Dives (REQ-086): one every DIVE_EVERY steps, DIVE_STEPS long, down to DIVE_DEPTH, never closer to what is below than
 * a carried ball needs; a bird moves up or down at most CLIMB a step. */
export const DIVE_EVERY = Math.round(3.2 * 240);
export const DIVE_STEPS = 240;
export const DIVE_DEPTH = 1.6 * CELL;
const CLIMB = (5 * CELL) / 240;

/** How far a bird at x can go below y0 before it, or a ball in its claws, would touch anything. */
function room(w: World, x: number, y0: number): number {
  const c0 = Math.max(0, Math.floor((x - BIRD_R) / CELL)), c1 = Math.min(COLS - 1, Math.floor((x + BIRD_R) / CELL));
  for (let r = Math.min(w.grid.length, VISIBLE_ROWS) - 1; r >= 0; r--) {
    const top = cellY(r);
    if (top + CELL < y0) continue; // above the bird
    for (let c = c0; c <= c1; c++) if (w.grid[r][c] || wallOccupies(w, r, c)) return top - y0 - BIRD_R - 2.2 * BALL_R;
  }
  return DIVE_DEPTH;
}

/** While it waits, a bird looks for something to throw at this often (steps). */
const LOOK_STEPS = 12;
/** Throws are at least this steep (sine of the angle to the horizontal, about 10°). */
const STEEP = 0.17;

/** Can a ball of radius `rad` fly straight from (x0, y0) into cell (r, c)? Open doors, pickups, and lasers don't stop it. */
function clearPath(w: World, x0: number, y0: number, rad: number, r: number, c: number): boolean {
  const dx = cellX(c) + CELL / 2 - x0, dy = cellY(r) + CELL / 2 - y0, d = Math.sqrt(dx * dx + dy * dy);
  if (Math.abs(dy) < STEEP * d) return false;
  const n = Math.ceil(d / (CELL / 8)), px = (-dy / d) * rad, py = (dx / d) * rad;
  for (let i = 0; i <= n; i++) for (const side of [0, -1, 1]) {
    const x = x0 + (dx * i) / n + px * side, y = y0 + (dy * i) / n + py * side;
    const cc = Math.floor(x / CELL), rr = Math.floor((cellY(0) + CELL - y) / CELL);
    if (rr === r && cc === c) { if (side === 0) return true; continue; }
    if (cc < 0 || cc >= COLS) return false;
    const cell = w.grid[rr]?.[cc];
    if (side !== 0 && isBreakable(cell)) continue; // grazing another block is fine
    if (cell && cell.t !== 'pickup' && cell.t !== 'laser' && !(cell.t === 'door' && cell.open)) return false;
    if (wallOccupies(w, rr, cc)) return false;
  }
  return true;
}

/**
 * Where a bird throws its ball: a pseudo-random breakable, non-gem block in sight; with none, a spot in sight
 * under the lowest row with anything in it (and under the bird), so that the ball gets out. Null when it can see neither.
 */
export function birdTarget(w: World, b: Ball): { x: number; y: number } | null {
  const blocks: [number, number][] = [], exits: [number, number][] = [];
  const rows = Math.min(VISIBLE_ROWS, w.grid.length);
  const low = w.grid.findIndex((row) => row.some((cell) => cell !== null));
  for (let r = 0; r < rows; r++) for (let c = 0; c < COLS; c++) if (isBreakable(w.grid[r][c]) && clearPath(w, b.x, b.y, b.r, r, c)) blocks.push([r, c]);
  const out = Math.max(0, Math.min(low - 1, Math.floor((cellY(0) + CELL - b.y) / CELL) - 3));
  if (!blocks.length) for (let c = 0; c < COLS; c++) if (clearPath(w, b.x, b.y, b.r, out, c)) exits.push([out, c]);
  const all = blocks.length ? blocks : exits;
  if (!all.length) return null;
  const [r, c] = all[Math.floor(w.rng.next() * all.length)];
  return { x: cellX(c) + CELL / 2, y: cellY(r) + CELL / 2 };
}

/** Recall or the final halt: birds drop what they carry. */
export function dropBirds(w: World): void {
  for (const d of w.birds ?? []) {
    if (!d.ball) continue;
    d.ball.state = 'falling';
    d.ball.vx = 0;
    d.ball.vy = 0;
    w.balls.push(d.ball);
    d.ball = null;
    d.t = 0;
  }
}

/** One sim step of every bird; call after the balls have moved. */
export function stepBirds(w: World, ev: GameEvent[]): void {
  for (const d of w.birds ?? []) {
    d.t += 1;
    d.x += d.dir * d.speed * DT;
    if (d.x <= BIRD_R) { d.x = BIRD_R; d.dir = 1; }
    if (d.x >= W - BIRD_R) { d.x = W - BIRD_R; d.dir = -1; }
    // A dive: down and back up along a parabola, only as deep as there is room below.
    const k = (w.time + d.phase) % DIVE_EVERY;
    const s = k < DIVE_STEPS ? k / DIVE_STEPS : 0;
    const goal = d.y0 + Math.max(0, Math.min(DIVE_DEPTH * 4 * s * (1 - s), room(w, d.x, d.y0)));
    d.y += Math.max(-CLIMB, Math.min(CLIMB, goal - d.y));
    const b: Ball | null = d.ball;
    if (b) {
      b.x = d.x;
      b.y = d.y + BIRD_R + b.r * 0.5;
      b.idle = (b.idle ?? 0) + 1; // a ride is no progress, so balls that birds keep in the air still call the tornado
      if (d.t < CARRY_STEPS) continue;
      const late = d.t >= CARRY_STEPS + CLEAR_STEPS;
      if (!late && ((d.t - CARRY_STEPS) % LOOK_STEPS || overlaps(w, b).length)) continue; // wait for clear air
      const at = birdTarget(w, b);
      if (at) {
        const dx = at.x - b.x, dy = at.y - b.y, n = Math.sqrt(dx * dx + dy * dy);
        b.vx = dx / n;
        b.vy = dy / n;
      } else {
        if (!late) continue; // carry it on until there is something to throw at
        const v = dir(ANGLE_MIN + w.rng.next() * (ANGLE_MAX - ANGLE_MIN));
        b.vx = v.x * (w.rng.next() < 0.5 ? -1 : 1);
        b.vy = v.y;
      }
      fixVelocity(b);
      b.contacts = []; b.passing = []; b.portalLock = null;
      // What a carried ball gains (REQ-103): a talon strike, a second of homing, and (drawn only) an owl's eye.
      b.thrown = true; b.talon = true; b.homing = THROW_HOMING_STEPS;
      if (late) letPassOut(w, b);
      w.balls.push(b);
      d.ball = null;
      d.t = 0;
      ev.push({ type: 'birdRelease', x: b.x, y: b.y });
      continue;
    }
    if (d.t < REST_STEPS) continue;
    // A ball trapped for long enough is left for the tornado.
    const hit = w.balls.find((o) => o.state === 'flying' && (o.idle ?? 0) < trapSteps(w) && (o.x - d.x) ** 2 + (o.y - d.y) ** 2 < (BIRD_R + o.r) ** 2);
    if (!hit) continue;
    w.balls = w.balls.filter((o) => o !== hit);
    d.ball = hit;
    d.t = 0;
    ev.push({ type: 'birdCatch', x: d.x, y: d.y });
  }
}
