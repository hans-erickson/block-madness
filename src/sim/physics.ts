// Ball physics and collision (DES-004, DEC-003).
import { SIN_5DEG, normalize, reflect, sq } from './math';
import { HEX_W, centerX, centerY, hexContact, shortRow } from './hex';
import { paddleContact } from './paddles';
import { wallOccupies } from './world';
import {
  ACCEL_R, BALL_R, BALL_SPEED, BUMPER_R, LAUNCH_Y, CELL, CELL_INSET, COLS, DT, GATE_HALF, PICKUP_R, PORTAL_R, ROTOR_SIDE, SPIDER_R, SPINNER_R, TUNNEL_R,
  WELL_PULL, WELL_RANGE,
  VISIBLE_ROWS, W, cellX, cellY,
  type Ball, type Cell, type MovingWall, type Pole, type Spider, type World, isAngled, isBreakable, wallRect,
} from './types';

export type SolidKind = 'block' | 'wall' | 'spinner' | 'bumper' | 'spider' | 'accel' | 'gate' | 'switch' | 'door' | 'paddle' | 'fuseLine';
export type TriggerKind = 'pickup' | 'laser' | 'portal' | 'tunnel' | 'channel';

export interface Contact {
  id: number;
  nx: number;
  ny: number;
  depth: number;
  r: number;
  c: number;
  cell: Cell | null;
  wall: MovingWall | null;
  spider: Spider | null;
  /** Velocity of the surface where it touches: a swinging paddle (REQ-097). */
  ux?: number;
  uy?: number;
}

export type SolidResult = 'reflect' | 'pass' | 'absorb';

export interface Handler {
  solid(kind: SolidKind, k: Contact, ball: Ball, isNew: boolean): SolidResult;
  trigger(kind: TriggerKind, k: Contact, ball: Ball, isNew: boolean): void;
  /** Called after a reflection off a solid, with the final velocity set. */
  reflected?(kind: SolidKind, k: Contact, ball: Ball, isNew: boolean): void;
}

function rectContact(bx: number, by: number, R: number, x0: number, y0: number, x1: number, y1: number) {
  const qx = bx < x0 ? x0 : bx > x1 ? x1 : bx;
  const qy = by < y0 ? y0 : by > y1 ? y1 : by;
  const dx = bx - qx, dy = by - qy;
  const d2 = dx * dx + dy * dy;
  if (d2 > 0) {
    if (d2 >= R * R) return null;
    const d = Math.sqrt(d2);
    return { nx: dx / d, ny: dy / d, depth: R - d };
  }
  // Centre inside the rectangle: push out along the axis of least penetration.
  const pl = bx - x0, pr = x1 - bx, pt = by - y0, pb = y1 - by;
  const m = Math.min(pl, pr, pt, pb);
  if (m === pt) return { nx: 0, ny: -1, depth: R + pt };
  if (m === pb) return { nx: 0, ny: 1, depth: R + pb };
  if (m === pl) return { nx: -1, ny: 0, depth: R + pl };
  return { nx: 1, ny: 0, depth: R + pr };
}

/** Contact with a square of half-side h centered at (cx, cy), turned 45° (standing on a corner). */
function diamondContact(bx: number, by: number, R: number, cx: number, cy: number, h: number) {
  const s = Math.SQRT1_2;
  const dx = bx - cx, dy = by - cy;
  const u = (dx + dy) * s, v = (dy - dx) * s; // the square's own axes
  const k = rectContact(u, v, R, -h, -h, h, h);
  if (!k) return null;
  return { nx: (k.nx - k.ny) * s, ny: (k.nx + k.ny) * s, depth: k.depth };
}

/** Contact with an angled gate (REQ-142): a bar of half length `h` along the cell's diagonal, falling to the right (`falls`) or rising. */
function slantContact(bx: number, by: number, R: number, cx: number, cy: number, h: number, falls: boolean) {
  const s = Math.SQRT1_2, dx = bx - cx, dy = by - cy;
  const hu = falls ? h : GATE_HALF, hv = falls ? GATE_HALF : h; // its half sizes along the two diagonals
  const k = rectContact((dx + dy) * s, (dy - dx) * s, R, -hu, -hv, hu, hv);
  return k && { nx: (k.nx - k.ny) * s, ny: (k.nx + k.ny) * s, depth: k.depth };
}

/**
 * Contact with angled steel (REQ-084): the right triangle of the inset cell whose right angle is at the
 * corner `slope` (0 lower-left, 1 lower-right, 2 upper-left, 3 upper-right; y grows downward).
 */
export function triangleContact(bx: number, by: number, R: number, x0: number, y0: number, x1: number, y1: number, slope: number) {
  const corners: [number, number][] = [[x0, y1], [x1, y1], [x0, y0], [x1, y0]]; // lower-left, lower-right, upper-left, upper-right
  const right = corners[slope];
  // The two corners beside the right angle, in the same row and the same column.
  const a = corners[slope ^ 1], b = corners[slope ^ 2];
  const pts = [right, a, b];
  const cx = (right[0] + a[0] + b[0]) / 3, cy = (right[1] + a[1] + b[1]) / 3;
  let inside = true, best: { nx: number; ny: number; depth: number } | null = null;
  let closest: { d2: number; qx: number; qy: number } | null = null;
  let leastPen: { nx: number; ny: number; pen: number } | null = null;
  for (let i = 0; i < 3; i++) {
    const [px0, py0] = pts[i], [px1, py1] = pts[(i + 1) % 3];
    const ex = px1 - px0, ey = py1 - py0, len = Math.sqrt(ex * ex + ey * ey);
    // Outward normal: perpendicular to the edge, away from the centroid.
    let nx = ey / len, ny = -ex / len;
    if ((cx - px0) * nx + (cy - py0) * ny > 0) { nx = -nx; ny = -ny; }
    const dist = (bx - px0) * nx + (by - py0) * ny; // > 0 outside this edge
    if (dist > 0) inside = false;
    if (!leastPen || -dist < leastPen.pen) leastPen = { nx, ny, pen: -dist };
    const t = Math.max(0, Math.min(1, ((bx - px0) * ex + (by - py0) * ey) / (len * len)));
    const qx = px0 + ex * t, qy = py0 + ey * t;
    const d2 = sq(bx - qx) + sq(by - qy);
    if (!closest || d2 < closest.d2) closest = { d2, qx, qy };
  }
  if (inside) best = { nx: leastPen!.nx, ny: leastPen!.ny, depth: R + leastPen!.pen };
  else {
    if (closest!.d2 >= R * R) return null;
    const d = Math.sqrt(closest!.d2);
    best = { nx: (bx - closest!.qx) / d, ny: (by - closest!.qy) / d, depth: R - d };
  }
  return best;
}

function circleContact(bx: number, by: number, R: number, cx: number, cy: number, rad: number) {
  const dx = bx - cx, dy = by - cy;
  const d2 = dx * dx + dy * dy;
  const lim = rad + R;
  if (d2 >= lim * lim) return null;
  const d = Math.sqrt(d2);
  if (d === 0) return { nx: 0, ny: 1, depth: lim };
  return { nx: dx / d, ny: dy / d, depth: lim - d };
}

/** Row index (visible) containing y; may be out of range. */
export const rowOfY = (y: number) => VISIBLE_ROWS - 1 - Math.floor(y / CELL);

interface Found { kind: SolidKind | TriggerKind; k: Contact }

/** Overlaps in a hex level, whose pieces are blocks, pickups, and lasers (block-madness/hex-madness DES-002). */
function hexOverlaps(w: World, ball: Ball, br: number): Found[] {
  const out: Found[] = [];
  for (let r = br - 1; r <= br + 1; r++) {
    if (r < 0 || r >= VISIBLE_ROWS) continue;
    const bc = Math.floor(ball.x / HEX_W - (shortRow(w, r) ? 0.5 : 0));
    for (let c = bc - 1; c <= bc + 1; c++) {
      const cell = w.grid[r][c];
      if (!cell || (cell.t !== 'block' && cell.t !== 'pickup' && cell.t !== 'laser')) continue;
      const cx = centerX(w, r, c), cy = centerY(r);
      const hit = cell.t === 'block' ? hexContact(ball.x, ball.y, ball.r, cx, cy) : circleContact(ball.x, ball.y, ball.r, cx, cy, PICKUP_R);
      if (hit) out.push({ kind: cell.t, k: { id: cell.id, ...hit, r, c, cell, wall: null, spider: null } });
    }
  }
  return out;
}

/** All overlaps for the ball's current position. */
export function overlaps(w: World, ball: Ball): Found[] {
  const out: Found[] = [];
  const br = rowOfY(ball.y), bc = Math.floor(ball.x / CELL);
  if (w.hexOdd !== undefined) return hexOverlaps(w, ball, br);
  for (let r = br - 1; r <= br + 1; r++) {
    if (r < 0 || r >= VISIBLE_ROWS || r >= w.grid.length) continue;
    for (let c = bc - 1; c <= bc + 1; c++) {
      if (c < 0 || c >= COLS) continue;
      const cell = w.grid[r][c];
      if (!cell) continue;
      const x0 = cellX(c), y0 = cellY(r), cx = x0 + CELL / 2, cy = y0 + CELL / 2;
      let hit: { nx: number; ny: number; depth: number } | null = null;
      let kind: Found['kind'];
      switch (cell.t) {
        case 'block':
          kind = 'block';
          if (cell.kind === 'rotor') {
            // A rotating block is a smaller square, upright or on a corner (REQ-059).
            const h = ROTOR_SIDE / 2;
            hit = (cell.turn ?? 0) % 2
              ? diamondContact(ball.x, ball.y, ball.r, cx, cy, h)
              : rectContact(ball.x, ball.y, ball.r, cx - h, cy - h, cx + h, cy + h);
          } else if (cell.slope !== undefined) {
            hit = triangleContact(ball.x, ball.y, ball.r, x0 + CELL_INSET, y0 + CELL_INSET, x0 + CELL - CELL_INSET, y0 + CELL - CELL_INSET, cell.slope);
            const o = cell.other; // the half block in the rest of the cell (REQ-141)
            const hit2 = o && triangleContact(ball.x, ball.y, ball.r, x0 + CELL_INSET, y0 + CELL_INSET, x0 + CELL - CELL_INSET, y0 + CELL - CELL_INSET, o.slope!);
            if (hit2) out.push({ kind, k: { id: o.id, ...hit2, r, c, cell: o, wall: null, spider: null } });
          } else hit = rectContact(ball.x, ball.y, ball.r, x0 + CELL_INSET, y0 + CELL_INSET, x0 + CELL - CELL_INSET, y0 + CELL - CELL_INSET);
          break;
        case 'accel': kind = 'accel'; hit = circleContact(ball.x, ball.y, ball.r, cx, cy, ACCEL_R); break;
        case 'gate': {
          // A thin bar across the middle of the cell (REQ-060).
          kind = 'gate';
          const e = CELL / 2 - CELL_INSET;
          if (isAngled(cell.dir)) hit = slantContact(ball.x, ball.y, ball.r, cx, cy, e * Math.SQRT2 - GATE_HALF, cell.dir === 'ne' || cell.dir === 'sw');
          else hit = cell.dir === 'up' || cell.dir === 'down'
            ? rectContact(ball.x, ball.y, ball.r, cx - e, cy - GATE_HALF, cx + e, cy + GATE_HALF)
            : rectContact(ball.x, ball.y, ball.r, cx - GATE_HALF, cy - e, cx + GATE_HALF, cy + e);
          break;
        }
        case 'well': continue; // not solid; see bendByWells
        case 'emag': kind = 'door'; hit = rectContact(ball.x, ball.y, ball.r, x0 + CELL_INSET, y0 + CELL_INSET, x0 + CELL - CELL_INSET, y0 + CELL - CELL_INSET); break; // plain solid
        case 'switch': kind = 'switch'; hit = rectContact(ball.x, ball.y, ball.r, x0 + CELL_INSET + 4, y0 + CELL_INSET + 4, x0 + CELL - CELL_INSET - 4, y0 + CELL - CELL_INSET - 4); break;
        case 'door':
          if (cell.open || (cell.pole && cell.pole === ball.pole)) continue; // an open door is empty space (REQ-065); so is a filter of the ball's pole (REQ-093)
          kind = 'door'; hit = rectContact(ball.x, ball.y, ball.r, x0 + CELL_INSET, y0 + CELL_INSET, x0 + CELL - CELL_INSET, y0 + CELL - CELL_INSET); break;
        case 'tunnel': {
          kind = 'tunnel';
          const dx = ball.x - cx, dy = ball.y - cy;
          if (dx * dx + dy * dy < TUNNEL_R * TUNNEL_R) hit = { nx: 0, ny: 0, depth: 0 };
          break;
        }
        case 'spinner': kind = 'spinner'; hit = circleContact(ball.x, ball.y, ball.r, cx, cy, SPINNER_R); break;
        case 'bumper': kind = 'bumper'; hit = circleContact(ball.x, ball.y, ball.r, cx, cy, BUMPER_R); break;
        case 'pickup': kind = 'pickup'; hit = circleContact(ball.x, ball.y, ball.r, cx, cy, PICKUP_R); break;
        case 'laser': kind = 'laser'; hit = circleContact(ball.x, ball.y, ball.r, cx, cy, PICKUP_R); break;
        case 'channel': {
          // A channel (REQ-104) takes a ball once its center is inside the cell.
          kind = 'channel';
          if (Math.abs(ball.x - cx) < CELL / 2 && Math.abs(ball.y - cy) < CELL / 2) hit = { nx: 0, ny: 0, depth: 0 };
          break;
        }
        // A fuse line (REQ-124) is laid in steel: solid, like a steel block.
        case 'fuseLine': kind = 'fuseLine'; hit = rectContact(ball.x, ball.y, ball.r, x0 + CELL_INSET, y0 + CELL_INSET, x0 + CELL - CELL_INSET, y0 + CELL - CELL_INSET); break;
        case 'portal': {
          kind = 'portal';
          // Teleport only when the ball centre is inside the portal.
          const dx = ball.x - cx, dy = ball.y - cy;
          if (dx * dx + dy * dy < PORTAL_R * PORTAL_R) hit = { nx: 0, ny: 0, depth: 0 };
          break;
        }
      }
      if (hit) out.push({ kind, k: { id: cell.id, ...hit, r, c, cell, wall: null, spider: null } });
    }
  }
  for (const m of w.walls) {
    const q = wallRect(m);
    if (q.y1 <= 0 || q.y0 >= VISIBLE_ROWS * CELL) continue;
    const hit = rectContact(ball.x, ball.y, ball.r, q.x0 + CELL_INSET, q.y0 + CELL_INSET, q.x1 - CELL_INSET, q.y1 - CELL_INSET);
    if (hit) out.push({ kind: 'wall', k: { id: m.id, ...hit, r: m.row, c: Math.floor(q.x0 / CELL), cell: null, wall: m, spider: null } });
  }
  for (const p of w.paddles ?? []) {
    const hit = paddleContact(p, ball.x, ball.y, ball.r);
    if (hit) out.push({ kind: 'paddle', k: { id: p.id, ...hit, r: p.row, c: p.col, cell: null, wall: null, spider: null } });
  }
  for (const s of w.spiders) {
    if (s.state === 'webbing') continue;
    const hit = circleContact(ball.x, ball.y, ball.r, s.x, s.y, SPIDER_R);
    if (hit) out.push({ kind: 'spider', k: { id: s.id, ...hit, r: rowOfY(s.y), c: s.col, cell: null, wall: null, spider: s } });
  }
  return out;
}

const isSolid = (k: Found['kind']): k is SolidKind =>
  k === 'block' || k === 'wall' || k === 'spinner' || k === 'bumper' || k === 'spider' || k === 'accel' || k === 'gate' || k === 'switch' || k === 'door' || k === 'paddle' || k === 'fuseLine';

export interface Pull { x: number; y: number; pole?: Pole }
/** Centers of the gravity wells (REQ-057) and magnets (REQ-094) on the field. */
export function wellsOf(w: World): Pull[] {
  const out: Pull[] = [];
  for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++)
    for (let c = 0; c < COLS; c++) {
      const cell = w.grid[r][c];
      if (cell?.t === 'well' && !cell.off) out.push({ x: cellX(c) + CELL / 2, y: cellY(r) + CELL / 2, ...(cell.pole ? { pole: cell.pole } : {}) });
    }
  return out;
}

/**
 * Gravity wells bend a ball's path toward them (REQ-057, DES-024): within WELL_RANGE the pull grows
 * linearly toward the center. Only the direction changes; the speed stays the same.
 */
export function bendByWells(ball: Ball, wells: Pull[], dist = 1): void {
  let bent = false;
  for (const p of wells) {
    if (p.pole && !ball.pole) continue; // magnets ignore neutral balls (REQ-094)
    const dx = p.x - ball.x, dy = p.y - ball.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= WELL_RANGE * WELL_RANGE || d2 < 1) continue;
    const d = Math.sqrt(d2);
    const a = (p.pole && p.pole === ball.pole ? -1 : 1) * WELL_PULL * (1 - d / WELL_RANGE) * DT * dist; // like poles push
    ball.vx += (dx / d) * a;
    ball.vy += (dy / d) * a;
    bent = true;
  }
  if (bent) fixVelocity(ball);
}

/** Magnet madness (REQ-096): how far a ball senses blocks, and the radius of the tightest curve it can fly. */
const HOME_CELLS = 7; // more than the turning circle's width, or a ball loses its block halfway around
const HOME_RADIUS = 3 * CELL;
/**
 * Curve the ball toward the nearest breakable block it can see, even one behind it, so it comes back for
 * more after a bounce. Blocks inside its turning circle are skipped: steering toward those made balls orbit.
 * With no block in sight it heads for the way in: the open cell in sight that is the fewest steps from a block.
 * It lasts HOME_STEPS per ball, so shots still end.
 */
export const HOME_STEPS = 3 * 240;
export function homeIn(w: World, ball: Ball, dist = 1): void {
  ball.home = (ball.home ?? HOME_STEPS) - dist;
  if (ball.home <= 0) return;
  steerToBlocks(w, ball, dist);
}

/** A bird's throw curves toward nearby blocks for its first second, as Magnet madness does (REQ-103). */
export const THROW_HOMING_STEPS = 1 * 240;
export function homeThrown(w: World, ball: Ball, dist = 1): void {
  ball.homing = (ball.homing ?? 0) - dist;
  if (ball.homing <= 0) { delete ball.homing; return; }
  steerToBlocks(w, ball, dist);
}

/** A cell a ball flies through: empty, a pickup, a laser, or an open door, and not under a wall or paddle. */
function open(w: World, r: number, c: number): boolean {
  if (r < 0 || r >= VISIBLE_ROWS || c < 0 || c >= COLS) return false;
  const cell = w.grid[r]?.[c] ?? null;
  if (cell && cell.t !== 'pickup' && cell.t !== 'laser' && !(cell.t === 'door' && cell.open)) return false;
  return !wallOccupies(w, r, c);
}

/** Can the ball see the center of cell (r, c)? Every cell on the way there must be open. */
function sees(w: World, x0: number, y0: number, r: number, c: number): boolean {
  const dx = cellX(c) + CELL / 2 - x0, dy = cellY(r) + CELL / 2 - y0, n = Math.ceil(Math.sqrt(dx * dx + dy * dy) / (CELL / 4));
  for (let i = 1; i < n; i++) {
    const rr = rowOfY(y0 + (dy * i) / n), cc = Math.floor((x0 + (dx * i) / n) / CELL);
    if (rr === r && cc === c) return true;
    if (!open(w, rr, cc)) return false;
  }
  return true;
}

/** Steps from each open cell to the nearest breakable block (-1: none reachable), worked out once per step. */
const fields = new WeakMap<World, { time: number; d: Int16Array }>();
function stepsToBlocks(w: World): Int16Array {
  const f = fields.get(w);
  if (f && f.time === w.time) return f.d;
  const d = new Int16Array(VISIBLE_ROWS * COLS).fill(-1), q: number[] = [];
  for (let r = 0; r < VISIBLE_ROWS; r++) for (let c = 0; c < COLS; c++) if (isBreakable(w.grid[r]?.[c] ?? null)) { d[r * COLS + c] = 0; q.push(r * COLS + c); }
  for (let i = 0; i < q.length; i++) {
    const k = q[i], r = Math.floor(k / COLS), c = k % COLS;
    for (const [nr, nc] of [[r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]] as const) {
      const n = nr * COLS + nc;
      if (nc < 0 || nc >= COLS || nr < 0 || nr >= VISIBLE_ROWS || d[n] >= 0 || !open(w, nr, nc)) continue;
      d[n] = d[k] + 1;
      q.push(n);
    }
  }
  fields.set(w, { time: w.time, d });
  return d;
}

function steerToBlocks(w: World, ball: Ball, dist: number): void {
  const br = rowOfY(ball.y), bc = Math.floor(ball.x / CELL), R = HOME_CELLS * CELL;
  const v = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy), ux = ball.vx / v, uy = ball.vy / v;
  // Cells in range and outside the turning circle: blocks first (nearest first), then the way in (fewest steps first).
  const blocks: [number, number, number, number, number][] = [], ways: [number, number, number, number, number][] = [];
  const field = stepsToBlocks(w);
  for (let r = Math.max(0, br - HOME_CELLS); r <= Math.min(VISIBLE_ROWS - 1, br + HOME_CELLS); r++)
    for (let c = Math.max(0, bc - HOME_CELLS); c <= Math.min(COLS - 1, bc + HOME_CELLS); c++) {
      const dx = cellX(c) + CELL / 2 - ball.x, dy = cellY(r) + CELL / 2 - ball.y, d2 = dx * dx + dy * dy;
      const off = ux * dy - uy * dx; // how far the cell lies to the side of the ball's path
      if (d2 >= R * R || d2 < 2 * HOME_RADIUS * Math.abs(off)) continue;
      if (isBreakable(w.grid[r]?.[c] ?? null)) blocks.push([d2, r, c, dx, dy]);
      else if (field[r * COLS + c] > 0) ways.push([field[r * COLS + c] * 1e7 + d2, r, c, dx, dy]);
    }
  blocks.sort((a, b) => a[0] - b[0]);
  ways.sort((a, b) => a[0] - b[0]);
  let t: [number, number, number, number, number] | undefined;
  for (const x of blocks) if (sees(w, ball.x, ball.y, x[1], x[2])) { t = x; break; }
  if (!t) for (const x of ways) if (sees(w, ball.x, ball.y, x[1], x[2])) { t = x; break; }
  if (!t) return;
  const side = ux * t[4] - uy * t[3], ahead = t[3] * ux + t[4] * uy > 0;
  if (ahead && Math.abs(side) < CELL / 4) return; // on course
  const a = (side < 0 ? -1 : 1) * ((BALL_SPEED * BALL_SPEED) / HOME_RADIUS) * DT * dist;
  const before = ball.vy;
  ball.vx -= uy * a;
  ball.vy += ux * a;
  // Turning toward level inside the 5° band of fixVelocity: skip across it, or the ball could never turn past level.
  if (Math.abs(ball.vy) < SIN_5DEG * v && Math.abs(ball.vy) < Math.abs(before)) ball.vy = -Math.sign(before) * Math.abs(ball.vy);
  fixVelocity(ball);
}

/** Solid things the ball overlaps right now: it passes out of them instead of bouncing (a door closing on it, a plane switch). */
export function letPassOut(w: World, ball: Ball): void {
  const ids = overlaps(w, ball).filter((f) => isSolid(f.kind)).map((f) => f.k.id);
  ball.contacts = [...new Set([...ball.contacts, ...ids])];
  ball.passing = [...new Set([...ball.passing, ...ids])];
}

/** Keep speed constant and stop near-horizontal paths (DES-004 step 5). */
export function fixVelocity(ball: Ball): void {
  const n = normalize({ x: ball.vx, y: ball.vy });
  let vx = n.x, vy = n.y;
  if (Math.abs(vy) < SIN_5DEG) {
    const sy = vy > 0 ? 1 : -1;
    vy = sy * SIN_5DEG;
    const sx = vx < 0 ? -1 : 1;
    vx = sx * Math.sqrt(1 - vy * vy);
  }
  ball.vx = vx * BALL_SPEED;
  ball.vy = vy * BALL_SPEED;
}

/**
 * Advance one ball by one step. Returns false if the ball was absorbed (captured).
 */
export function stepBall(w: World, ball: Ball, h: Handler, dist = 1): boolean {
  ball.x += ball.vx * DT * dist;
  ball.y += ball.vy * DT * dist;
  let bounced = false;

  // Side walls and ceiling.
  const R = ball.r;
  if (ball.x < R) { ball.x = R; if (ball.vx < 0) { ball.vx = -ball.vx; bounced = true; } }
  else if (ball.x > W - R) { ball.x = W - R; if (ball.vx > 0) { ball.vx = -ball.vx; bounced = true; } }
  if (ball.y < R) { ball.y = R; if (ball.vy < 0) { ball.vy = -ball.vy; bounced = true; } }
  // Wall and ceiling bounces count toward being trapped too (REQ-079): a ball flying wall to wall in an
  // emptied room may hardly ever touch an object.
  if (bounced && ball.idle !== undefined) ball.idleHits = (ball.idleHits ?? 0) + 1;

  const prev = ball.contacts;
  const touched: number[] = [];
  const passingNow: number[] = [];
  const excluded = new Set<number>();

  for (let iter = 0; iter < 3; iter++) {
    let best: Found | null = null;
    for (const f of overlaps(w, ball)) {
      if (!isSolid(f.kind) || excluded.has(f.k.id)) continue;
      if (!best || f.k.depth > best.k.depth) best = f;
    }
    if (!best) break;
    const kind = best.kind as SolidKind;
    const k = best.k;
    const isNew = !prev.includes(k.id);
    if (!touched.includes(k.id)) touched.push(k.id);
    if (!isNew && ball.passing.includes(k.id)) {
      passingNow.push(k.id);
      excluded.add(k.id);
      continue;
    }
    const res = h.solid(kind, k, ball, isNew);
    if (res === 'absorb') return false;
    if (res === 'pass') {
      passingNow.push(k.id);
      excluded.add(k.id);
      continue;
    }
    // Reflect: push out, reflect velocity if moving into the surface.
    ball.x += k.nx * (k.depth + 0.01);
    ball.y += k.ny * (k.depth + 0.01);
    const v = { x: ball.vx, y: ball.vy };
    const ux = k.ux ?? 0, uy = k.uy ?? 0; // reflect relative to the surface, so a swinging paddle bats the ball
    if ((v.x - ux) * k.nx + (v.y - uy) * k.ny < 0) {
      const rv = reflect({ x: v.x - ux, y: v.y - uy }, { x: k.nx, y: k.ny });
      ball.vx = rv.x + ux;
      ball.vy = rv.y + uy;
      bounced = true;
      h.reflected?.(kind, k, ball, isNew);
    }
    excluded.add(k.id);
  }

  for (const f of overlaps(w, ball)) {
    if (isSolid(f.kind)) continue;
    if (!touched.includes(f.k.id)) touched.push(f.k.id);
    h.trigger(f.kind as TriggerKind, f.k, ball, !prev.includes(f.k.id));
  }

  ball.contacts = touched;
  ball.passing = passingNow;
  if (bounced) fixVelocity(ball);
  return true;
}

/** Trajectory preview (DES-008): path points from the launcher until `maxBounces` solid contacts. */
export function previewPath(w: World, dir: { x: number; y: number }, maxBounces = 2, maxSteps = 900, start?: { x: number; y: number }): { x: number; y: number }[] {
  // Two planes (REQ-067): shots launch onto the plane in front, so the path is traced against it.
  if (w.back && w.flipped) w = { ...w, grid: w.back.grid, walls: w.back.walls, spiders: w.back.spiders, webs: w.back.webs, paddles: w.back.paddles, back: undefined };
  const ball: Ball = {
    id: -1, x: w.launcherX, y: 0, vx: dir.x * BALL_SPEED, vy: dir.y * BALL_SPEED, state: 'flying', fireAt: 0,
    split: false, extra: false, charged: false, mutation: null, pierce: 0, r: BALL_R, mad: [], meteor: 0, contacts: [], passing: [], portalLock: null,
    passes: 0, lastPair: null, boost: 1, twin: false, mutual: false, accel: 1,
  };
  ball.y = LAUNCH_Y - BALL_R - 0.5;
  if (start) { ball.x = start.x; ball.y = start.y; } // a twin volley's start (REQ-063)
  const pts = [{ x: ball.x, y: ball.y }];
  let bounces = 0;
  const h: Handler = {
    solid: () => 'reflect',
    trigger: () => {},
    reflected: () => { bounces++; },
  };
  const wells = wellsOf(w);
  for (let i = 0; i < maxSteps; i++) {
    if (wells.length) bendByWells(ball, wells);
    const vx = ball.vx, vy = ball.vy;
    const wallBounce = ball.x + vx * DT < BALL_R || ball.x + vx * DT > W - BALL_R || ball.y + vy * DT < BALL_R;
    stepBall(w, ball, h);
    if (wallBounce) bounces++;
    if (i % 6 === 0 || vx !== ball.vx || vy !== ball.vy) pts.push({ x: ball.x, y: ball.y });
    if (bounces >= maxBounces || ball.y >= LAUNCH_Y - BALL_R) break;
  }
  pts.push({ x: ball.x, y: ball.y });
  return pts;
}
