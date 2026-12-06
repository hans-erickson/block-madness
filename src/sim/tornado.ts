// The tornado (REQ-079, DES-041): it rescues balls trapped where they can do nothing. It sweeps in from
// the nearer side, gathers the trapped ball and other long-idle balls, carries them to a spot that can
// see a breakable block, and flings them out in pseudo-random directions before it dissipates.
import { PI, dir, rotate } from './math';
import { fixVelocity } from './physics';
import {
  CELL, COLS, DT, VISIBLE_ROWS, W, cellX, cellY, isBreakable,
  type Ball, type GameEvent, type Tornado, type World,
} from './types';
import { onPlane, wallOccupies } from './world';

/** Balls idle this long (and bouncing, TRAP_HITS) summon a tornado (REQ-079). */
export const RELEASE_STEPS = 12 * 240;
/** Other balls idle at least this long ride along. */
export const GATHER_STEPS = 5 * 240;
export const TORNADO_MAX = 12;
/** Travel speed (units/s), radius the held balls orbit at, and how fast they are pulled in. */
export const TORNADO_SPEED = 520;
export const ORBIT_R = CELL * 0.45;
const PULL_SPEED = 900;
/** Funnel rotation per step (radians, for drawing): about two turns a second. */
const SPIN = (2 * 2 * PI) / 240;
/** Held balls orbit a little faster than the funnel: tan(θ/2) of 1.3·SPIN, for `rotate` (DEC-018). */
const ORBIT_T = 0.03404706;
/** The swirl is squashed vertically so it reads as 3-D. */
const SQUASH = 0.45;
export const IN_MAX_STEPS = 4 * 240;
export const HOLD_STEPS = Math.round(0.45 * 240);
export const OUT_STEPS = Math.round(0.6 * 240);
/** The release spot is at least this far from the trapped balls. */
export const AWAY = 3 * CELL;

/** A ball stops colliding and drops straight down (as in Recall, DES-004). */
function drop(b: Ball): void {
  b.state = 'falling';
  b.vx = 0;
  b.vy = Math.max(0, b.vy);
}

const centroid = (bs: Ball[]) => ({ x: bs.reduce((s, b) => s + b.x, 0) / bs.length, y: bs.reduce((s, b) => s + b.y, 0) / bs.length });

/** Can a ball fly in a straight line from (x0, y0) to the center of cell (r, c)? Any other object blocks. */
function sees(w: World, x0: number, y0: number, r: number, c: number): boolean {
  const x1 = cellX(c) + CELL / 2, y1 = cellY(r) + CELL / 2;
  const n = Math.ceil(Math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2) / (CELL / 4));
  for (let i = 1; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
    const cc = Math.floor(x / CELL), rr = Math.floor((cellY(0) + CELL - y) / CELL);
    if (rr === r && cc === c) return true;
    if (rr < 0 || rr >= w.grid.length || cc < 0 || cc >= COLS) return false;
    if (w.grid[rr][cc] || wallOccupies(w, rr, cc)) return false;
  }
  return true;
}

/**
 * The release spot (DES-041): the empty visible cell that sees the most breakable, non-gem blocks; cells
 * within AWAY of the trapped balls (`near`) are skipped, so the balls never go back where they were stuck;
 * ties go to the cell nearest `near`, then the lowest row and column. Null when no cell sees any.
 */
export function findRelease(w: World, plane: 0 | 1, near: { x: number; y: number }): { x: number; y: number } | null {
  return onPlane(w, plane, () => {
    const rows = Math.min(VISIBLE_ROWS, w.grid.length);
    const targets: [number, number][] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < COLS; c++) if (isBreakable(w.grid[r][c])) targets.push([r, c]);
    if (!targets.length) return null;
    let best: { x: number; y: number; score: number; d: number } | null = null;
    for (let r = 0; r < rows; r++) for (let c = 0; c < COLS; c++) {
      if (w.grid[r][c] || wallOccupies(w, r, c)) continue;
      const x = cellX(c) + CELL / 2, y = cellY(r) + CELL / 2;
      const d = Math.sqrt((x - near.x) ** 2 + (y - near.y) ** 2);
      if (d < AWAY) continue;
      let score = 0;
      for (const [tr, tc] of targets) if (sees(w, x, y, tr, tc)) score++;
      if (!score) continue;
      if (!best || score > best.score || (score === best.score && d < best.d - 1e-9)) best = { x, y, score, d };
    }
    return best && { x: best.x, y: best.y };
  });
}

/** A trapped ball calls for the tornado. Returns false if there's nowhere to take it (it should drop). */
export function summonTornado(w: World, b: Ball, ev: GameEvent[]): boolean {
  const plane = b.plane ?? 0;
  const t = w.tornado;
  if (t) {
    // One at a time: a tornado still arriving takes this ball too; a busy one leaves it for later.
    if (t.phase === 'in' && t.plane === plane && !t.targets.includes(b.id) && t.targets.length + t.held.length < TORNADO_MAX) t.targets.push(b.id);
    return true;
  }
  const riders = w.balls
    .filter((o) => o !== b && o.state === 'flying' && (o.plane ?? 0) === plane && (o.idle ?? 0) >= GATHER_STEPS)
    .sort((p, q) => (q.idle ?? 0) - (p.idle ?? 0) || p.id - q.id)
    .slice(0, TORNADO_MAX - 1);
  const group = [b, ...riders];
  const at = centroid(group);
  const dest = findRelease(w, plane, at);
  if (!dest) return false;
  const x = at.x < W / 2 ? -1.5 * CELL : W + 1.5 * CELL;
  w.tornado = { phase: 'in', x, y: at.y, plane, t: 0, spin: 0, dest, targets: group.map((o) => o.id), held: [] };
  ev.push({ type: 'tornado', x, y: at.y });
  return true;
}

function moveToward(t: Tornado, x: number, y: number): boolean {
  const dx = x - t.x, dy = y - t.y, d = Math.sqrt(dx * dx + dy * dy), s = TORNADO_SPEED * DT;
  if (d <= s) { t.x = x; t.y = y; return true; }
  t.x += (dx / d) * s; t.y += (dy / d) * s;
  return false;
}

/** Recall or the final halt: the tornado drops what it holds and dissipates. */
export function dropTornado(w: World): void {
  const t = w.tornado;
  if (!t || t.phase === 'out') return;
  for (const h of t.held) { drop(h.ball); w.balls.push(h.ball); }
  t.held = [];
  t.targets = [];
  t.phase = 'out';
  t.t = 0;
}

/** One sim step of the tornado; call after the balls have moved. */
export function stepTornado(w: World, ev: GameEvent[]): void {
  const t = w.tornado;
  if (!t) return;
  t.t += 1;
  t.spin += SPIN;
  if (t.phase === 'in') {
    const live = w.balls.filter((b) => t.targets.includes(b.id) && b.state === 'flying');
    if (!live.length) { t.targets = []; t.phase = t.held.length ? 'carry' : 'out'; t.t = 0; }
    else {
      const at = centroid(live);
      if (moveToward(t, at.x, at.y) || (at.x - t.x) ** 2 + (at.y - t.y) ** 2 < CELL * CELL || t.t >= IN_MAX_STEPS) {
        // It takes them all at once; each spirals in from where it was.
        for (const b of live) t.held.push({ ball: b, ox: b.x - t.x, oy: (b.y - t.y) / SQUASH });
        w.balls = w.balls.filter((b) => !live.includes(b));
        t.targets = [];
        ev.push({ type: 'tornadoGrab', x: t.x, y: t.y, n: live.length });
        t.phase = 'carry';
        t.t = 0;
      }
    }
  } else if (t.phase === 'carry') {
    if (moveToward(t, t.dest.x, t.dest.y) && t.held.every((h) => h.ox * h.ox + h.oy * h.oy <= (ORBIT_R + 1e-6) ** 2)) { t.phase = 'release'; t.t = 0; }
  } else if (t.phase === 'release') {
    if (t.t >= HOLD_STEPS) {
      // Chaos: each ball leaves in its own pseudo-random direction (REQ-079, REQ-036).
      for (const h of t.held) {
        const b = h.ball, d = dir(w.rng.next() * 2 * PI);
        b.vx = d.x; b.vy = d.y;
        fixVelocity(b);
        const n = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        b.x = t.x + (b.vx / n) * CELL * 0.3;
        b.y = t.y + (b.vy / n) * CELL * 0.3;
        b.state = 'flying';
        b.idle = 0; b.idleHits = 0; b.portalLock = null; b.contacts = [];
        w.balls.push(b);
      }
      ev.push({ type: 'tornadoRelease', x: t.x, y: t.y, n: t.held.length });
      t.held = [];
      t.phase = 'out';
      t.t = 0;
    }
  } else if (t.t >= OUT_STEPS) {
    w.tornado = undefined;
    ev.push({ type: 'tornadoGone' });
    return;
  }
  // Held balls orbit, pulled in toward the funnel; squashed vertically so the swirl reads as 3-D.
  for (const h of t.held) {
    let o = rotate({ x: h.ox, y: h.oy }, ORBIT_T);
    const n = Math.sqrt(o.x * o.x + o.y * o.y);
    if (n < 1e-9) o = { x: ORBIT_R, y: 0 };
    else if (n > ORBIT_R) { const k = Math.max(ORBIT_R, n - PULL_SPEED * DT) / n; o = { x: o.x * k, y: o.y * k }; }
    h.ox = o.x; h.oy = o.y;
    h.ball.x = t.x + h.ox;
    h.ball.y = t.y + h.oy * SQUASH;
  }
}
