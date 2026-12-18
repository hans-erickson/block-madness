// Birds (REQ-086, DES-047): they fly back and forth above the board during a shot. A ball that touches one
// is caught, carried a moment, and thrown at a block in sight, or else at the way out.
import { PI, dir } from './math';
import { THROW_HOMING_STEPS, fixVelocity, letPassOut, overlaps } from './physics';
import { BALL_R, CELL, COLS, DT, VISIBLE_ROWS, W, cellX, cellY, isBreakable, type Ball, type Bird, type GameEvent, type World } from './types';
import { trapSteps } from './tornado';
import { frontPlane, onPlane, wallOccupies } from './world';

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
  const c0 = Math.floor(x0 / CELL), r0 = Math.floor((cellY(0) + CELL - y0) / CELL);
  const n = Math.ceil(d / (CELL / 8)), px = (-dy / d) * rad, py = (dx / d) * rad;
  for (let i = 0; i <= n; i++) for (const side of [0, -1, 1]) {
    const x = x0 + (dx * i) / n + px * side, y = y0 + (dy * i) / n + py * side;
    const cc = Math.floor(x / CELL), rr = Math.floor((cellY(0) + CELL - y) / CELL);
    if (rr === r && cc === c) { if (side === 0) return true; continue; }
    if (cc < 0 || cc >= COLS) return false;
    const cell = w.grid[rr]?.[cc];
    if (cell?.t === 'tunnel' && rr === r0 && cc === c0) continue; // the tunnel it has come out of (REQ-107)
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
    delete d.grab;
    if (d.trip) d.trip = d.plane === d.home ? undefined : 'back';
  }
}

/** Smuggling (REQ-107): how fast a bird flies to a tunnel (px a second), and its pauses before a throw and before going home (steps). */
const FERRY = 8 * CELL;
const DROP_STEPS = 60, LEAVE_STEPS = 72, LOOK_MAX = 72; // it looks for a clear line no longer than LOOK_MAX

/** The tunnel nearest to a point on the active board, or null. */
function nearestTunnel(w: World, x: number, y: number): { r: number; c: number; x: number; y: number } | null {
  let best: { r: number; c: number; x: number; y: number } | null = null, bd = Infinity;
  for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++) for (let c = 0; c < COLS; c++) {
    if (w.grid[r][c]?.t !== 'tunnel') continue;
    const tx = cellX(c) + CELL / 2, ty = cellY(r) + CELL / 2, q = (tx - x) ** 2 + (ty - y) ** 2;
    if (q < bd) { bd = q; best = { r, c, x: tx, y: ty }; }
  }
  return best;
}

/** A snatched ball is drawn into the claws over this many steps (REQ-109). */
const GRAB_STEPS = 24;
function hold(d: Bird, b: Ball): void {
  b.x = d.x;
  b.y = d.y + BIRD_R + b.r * 0.5;
  if (!d.grab) return;
  d.grab.k -= 1 / GRAB_STEPS;
  if (d.grab.k <= 0) { delete d.grab; return; }
  b.x += d.grab.x * d.grab.k;
  b.y += d.grab.y * d.grab.k;
}

/** Is there a block to break on the other board? */
const workBehind = (w: World): boolean => !!w.back && w.back.grid.some((row) => row.some((c) => isBreakable(c)));

/** Throw the carried ball at something in sight; `late`: let it go even with nothing in sight. Returns whether it went. */
function throwBall(w: World, d: Bird, b: Ball, late: boolean, ev: GameEvent[]): boolean {
  let at = birdTarget(w, b);
  if (!at && late && d.trip) {
    // On a delivery it throws toward some block, even with no clear line to it (REQ-107).
    const blocks: [number, number][] = [];
    for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++) for (let c = 0; c < COLS; c++) if (isBreakable(w.grid[r][c])) blocks.push([r, c]);
    if (blocks.length) { const [r, c] = blocks[Math.floor(w.rng.next() * blocks.length)]; at = { x: cellX(c) + CELL / 2, y: cellY(r) + CELL / 2 }; }
  }
  if (at) {
    const dx = at.x - b.x, dy = at.y - b.y, n = Math.sqrt(dx * dx + dy * dy);
    b.vx = dx / n;
    b.vy = dy / n;
  } else {
    if (!late) return false; // carry it on until there is something to throw at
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
  delete d.grab;
  d.ball = null;
  d.t = 0;
  ev.push({ type: 'birdRelease', x: b.x, y: b.y });
  return true;
}

/**
 * A smuggling trip (REQ-107): over everything to the nearest tunnel, through it, a throw on the other board,
 * and home the same way. Returns whether the bird is on one.
 */
function stepTrip(w: World, d: Bird, ev: GameEvent[]): boolean {
  const b = d.ball;
  if (d.trip === 'back') {
    if (d.t >= LEAVE_STEPS) { d.plane = d.home; d.trip = undefined; d.t = 0; } // it climbs to its lane from here
    return true;
  }
  if (!b) { d.trip = undefined; return false; }
  b.idle = (b.idle ?? 0) + 1;
  if (d.trip === 'drop') {
    hold(d, b);
    const late = d.t >= DROP_STEPS + LOOK_MAX;
    if (d.t < DROP_STEPS || (!late && ((d.t - DROP_STEPS) % LOOK_STEPS || overlaps(w, b).some((f) => f.kind !== 'tunnel')))) return true;
    if (throwBall(w, d, b, late, ev)) d.trip = 'back';
    return true;
  }
  const to = nearestTunnel(w, d.x, d.y + BIRD_R + b.r * 0.5);
  if (!to) { d.trip = undefined; return false; }
  const ty = to.y - BIRD_R - b.r * 0.5, dx = to.x - d.x, dy = ty - d.y, n = Math.sqrt(dx * dx + dy * dy), go = FERRY * DT;
  if (Math.abs(dx) > CELL / 4) d.dir = dx > 0 ? 1 : -1;
  if (n > go) { d.x += (dx / n) * go; d.y += (dy / n) * go; hold(d, b); return true; }
  d.x = to.x; d.y = ty;
  hold(d, b);
  d.plane = d.plane ? 0 : 1;
  b.plane = d.plane;
  b.tunnelLock = to.r * COLS + to.c; // it has just come through, so it doesn't go straight back
  d.trip = 'drop';
  d.t = 0;
  ev.push({ type: 'tunnel', to: d.plane, r: to.r, c: to.c });
  return true;
}

/** One sim step of every bird; call after the balls have moved. */
export function stepBirds(w: World, ev: GameEvent[]): void {
  for (const d of w.birds ?? []) {
    const plane = d.plane ?? 0, n0 = ev.length;
    onPlane(w, plane, () => stepBird(w, d, ev));
    // Seen only on the board in front; a bird going through a tunnel shows on either.
    if (plane !== frontPlane(w)) for (let k = n0; k < ev.length; k++) if (ev[k].type !== 'tunnel') ev[k].plane = 1;
  }
}

function stepBird(w: World, d: Bird, ev: GameEvent[]): void {
  d.t += 1;
  if (d.trip && stepTrip(w, d, ev)) return;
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
    hold(d, b);
    b.idle = (b.idle ?? 0) + 1; // a ride is no progress, so balls that birds keep in the air still call the tornado
    if (d.t < CARRY_STEPS) return;
    const late = d.t >= CARRY_STEPS + CLEAR_STEPS;
    if (!late && ((d.t - CARRY_STEPS) % LOOK_STEPS || overlaps(w, b).length)) return; // wait for clear air
    throwBall(w, d, b, late, ev);
    return;
  }
  if (d.t < REST_STEPS) return;
  // A ball trapped for long enough is left for the tornado. With a reach, it snatches the nearest ball that comes close (REQ-109).
  let hit: Ball | undefined, best = Infinity;
  for (const o of w.balls) {
    if (o.state !== 'flying' || (o.plane ?? 0) !== (d.plane ?? 0) || (o.idle ?? 0) >= trapSteps(w)) continue;
    const q = (o.x - d.x) ** 2 + (o.y - d.y) ** 2;
    if (q >= (BIRD_R + o.r + (d.reach ?? 0)) ** 2) continue;
    if (!d.reach) { hit = o; break; }
    if (q < best) { best = q; hit = o; }
  }
  if (!hit) return;
  const got = hit;
  w.balls = w.balls.filter((o) => o !== got);
  d.ball = got;
  d.t = 0;
  if (d.reach) d.grab = { x: got.x - d.x, y: got.y - (d.y + BIRD_R + got.r * 0.5), k: 1 };
  if (workBehind(w) && nearestTunnel(w, d.x, d.y)) d.trip = 'out';
  ev.push({ type: 'birdCatch', x: d.x, y: d.y });
}
