// The tornado (REQ-079, REQ-099, DES-041): it rescues balls trapped where they can do nothing. It sweeps in from
// the nearer side, gathers the trapped ball and other long-idle balls, carries them to a spot that can
// see a breakable block, and flings them out in pseudo-random directions before it dissipates.
import { paddleAt } from './paddles';
import { joinFlock, summonFlock } from './flock';
import { cellAt, centerX, centerY, neighbors, rowLength } from './hex';
import { PI, dir, rotate, sq } from './math';
import { fixVelocity } from './physics';
import {
  CELL, COLS, DT, GATE_VEC, VISIBLE_ROWS, W, cellX, cellY, isAngled, isBreakable,
  type Ball, type GameEvent, type GateDir, type Tornado, type World,
} from './types';
import { newId, onPlane, wallOccupies } from './world';

/** Balls idle this long (and bouncing, TRAP_HITS) summon a tornado (REQ-079). */
export const RELEASE_STEPS = 8 * 240;
/** Other balls idle at least this long ride along. */
export const GATHER_STEPS = 5 * 240;
/** After the attempt's first tornado, later ones come sooner, and take riders sooner (REQ-079). */
export const AGAIN_STEPS = 4 * 240;
export const AGAIN_GATHER = Math.round(2.5 * 240);
export const trapSteps = (w: World): number => ((w.tornadoes ?? 0) > 0 ? AGAIN_STEPS : RELEASE_STEPS);
const gatherSteps = (w: World): number => ((w.tornadoes ?? 0) > 0 ? AGAIN_GATHER : GATHER_STEPS);
/** It stays this long at each gate it fills with rubble (REQ-091), and the stones take this long to settle. */
export const TOUCH_STEPS = Math.round(0.4 * 240);
export const SETTLE_STEPS = Math.round(2.2 * 240);
export const TORNADO_MAX = 12;
/** Travel speed (units/s), radius the held balls orbit at, and how fast they are pulled in. */
export const TORNADO_SPEED = 520;
export const ORBIT_R = CELL * 0.45;
const PULL_SPEED = 900;
/** A ball the funnel touches without taking it is thrown another way (REQ-079): how near its center that is, besides the ball's radius. */
export const TOUCH_R = CELL;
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
/** Changing boards (REQ-099): how far past the side edge it goes, how long it takes through a tunnel, and per ball dropped. */
export const SIDE_OUT = 3.5 * CELL;
export const DIVE_STEPS = Math.round(0.9 * 240);
export const FEED_STEPS = Math.round(0.22 * 240);
/** The funnel's size, 1 except while it passes through a tunnel. */
export const tornadoScale = (t: Tornado): number => (t.phase === 'dive' ? Math.abs(1 - (2 * t.t) / DIVE_STEPS) : 1);

/** A ball stops colliding and drops straight down (as in Recall, DES-004). */
export function drop(b: Ball): void {
  b.state = 'falling';
  b.vx = 0;
  b.vy = Math.max(0, b.vy);
}

const key = (r: number, c: number) => r * COLS + c;
/** The cell a ball or spider is in. */
const keyAt = (w: World, o: { x: number; y: number }) => key(...cellAt(w, o.x, o.y));
/** Grid steps for a gate's direction: rows grow upward. */
const UP: [number, number] = [1, 0], DOWN: [number, number] = [-1, 0], LEFT: [number, number] = [0, -1], RIGHT: [number, number] = [0, 1];
/** An angled gate (REQ-142) lets balls out into two cells. */
const STEP: Record<GateDir, [number, number][]> = { up: [UP], down: [DOWN], left: [LEFT], right: [RIGHT], ne: [UP, RIGHT], nw: [UP, LEFT], se: [DOWN, RIGHT], sw: [DOWN, LEFT] };
/** The cells on each side of an angled gate at (r, c): the side it lets balls out to, then the other. */
const sides = (r: number, c: number, dir: GateDir): [number, number][][] => {
  const out = STEP[dir].map(([dr, dc]): [number, number] => [r + dr, c + dc]);
  return [out, out.map(([a, b]): [number, number] => [2 * r - a, 2 * c - b])];
};

/** A closed room a trapped ball is in (DES-041). */
export interface TrapRoom {
  cells: Set<number>;
  /** A breakable block, gem, or spider on its edge or inside: something left to do there. */
  hasWork: boolean;
  /** Gates on its edge that let balls in but not out. */
  gates: { r: number; c: number }[];
}

/**
 * The room a ball is trapped in: a flood fill from its cell through empty cells (and pickups and
 * lasers). Null when the room is open: the fill leaves the bottom of the grid or meets a portal, tunnel,
 * well, door, or moving wall. Gates are part of its edge, whichever way they point.
 */
export function trapRoom(w: World, b: Ball): TrapRoom | null {
  return onPlane(w, b.plane ?? 0, () => {
    const at = (r: number, c: number) => w.grid[r]?.[c] ?? null;
    const [r0, c0] = cellAt(w, b.x, b.y);
    const cells = new Set<number>();
    const edgeGates: { r: number; c: number; dir: GateDir }[] = [];
    let hasWork = false;
    // A ball beside an angled gate, in its cell: the cells on its side of the slant.
    const own = at(r0, c0), slant = own?.t === 'gate' && isAngled(own.dir) ? own.dir : null;
    const past = slant && (b.x - cellX(c0) - CELL / 2) * GATE_VEC[slant][0] + (b.y - cellY(r0) - CELL / 2) * GATE_VEC[slant][1] > 0;
    const stack: [number, number][] = slant ? sides(r0, c0, slant)[past ? 0 : 1] : [[r0, c0]];
    while (stack.length) {
      const [r, c] = stack.pop()!;
      if (c < 0 || c >= rowLength(w, r) || r >= VISIBLE_ROWS) continue; // side walls and ceiling
      if (r < 0) return null; // reaches the field below the grid
      if (cells.has(key(r, c))) continue;
      const cell = at(r, c);
      if (wallOccupies(w, r, c)) return null;
      if (!cell || cell.t === 'pickup' || cell.t === 'laser') {
        cells.add(key(r, c));
        if (w.hexOdd !== undefined) stack.push(...neighbors(w, r, c));
        else stack.push([r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]);
        continue;
      }
      if (r === r0 && c === c0 && !slant) return null; // the ball overlaps an object: no clear room
      if (cell.t === 'portal' || cell.t === 'channel' || cell.t === 'fuseLine' || cell.t === 'tunnel' || cell.t === 'well' || cell.t === 'door') return null;
      if (cell.t === 'gate') { if (!edgeGates.some((g) => g.r === r && g.c === c)) edgeGates.push({ r, c, dir: cell.dir });
        // The two cells on one side of a slant are one space.
        if (isAngled(cell.dir)) for (const side of sides(r, c, cell.dir)) if (side.some(([a, d]) => cells.has(key(a, d)))) stack.push(...side.filter(([a, d]) => !cells.has(key(a, d)) && at(a, d)?.t !== 'gate'));
        continue;
      }
      if ((cell.t === 'block' && cell.kind === 'gem') || isBreakable(cell)) hasWork = true;
    }
    const gates: { r: number; c: number }[] = [];
    for (const g of edgeGates) {
      // Gates leading out don't open the room: balls rarely find them.
      if (STEP[g.dir].some(([dr, dc]) => cells.has(key(g.r + dr, g.c + dc)))) gates.push({ r: g.r, c: g.c });
    }
    for (const s of w.spiders) if (cells.has(keyAt(w, s))) hasWork = true;
    return { cells, hasWork, gates };
  });
}

const centroid = (bs: Ball[]) => ({ x: bs.reduce((s, b) => s + b.x, 0) / bs.length, y: bs.reduce((s, b) => s + b.y, 0) / bs.length });

/** Can a ball fly in a straight line from (x0, y0) to the center of cell (r, c)? Any other object blocks. */
function sees(w: World, x0: number, y0: number, r: number, c: number): boolean {
  const x1 = centerX(w, r, c), y1 = centerY(r);
  const [r0, c0] = cellAt(w, x0, y0);
  const n = Math.ceil(Math.sqrt(sq(x1 - x0) + sq(y1 - y0)) / (CELL / 4));
  for (let i = 1; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
    const [rr, cc] = cellAt(w, x, y);
    if (rr === r && cc === c) return true;
    if (rr < 0 || rr >= w.grid.length || cc < 0 || cc >= rowLength(w, rr)) return false;
    if (rr === r0 && cc === c0) continue; // its own cell (a tunnel's end) doesn't block it
    const g = w.grid[rr][cc];
    if ((g && !(g.t === 'door' && g.open)) || wallOccupies(w, rr, cc)) return false; // an open door is empty space (REQ-065)
  }
  return true;
}

/**
 * The cells no ball can reach from below yet (REQ-154), on a level whose rooms have to be opened in order. Open doors and raised or
 * lowered paddles let the search through; a one-way gate never does.
 */
function lockedRooms(w: World): Set<number> {
  const STEP = [[0, 1], [-1, 0], [0, -1], [1, 0]]; // right, down, left, up, as in paddles.ts
  const bars = new Set<number>();
  for (const p of w.paddles ?? []) { const [dr, dc] = STEP[(p.from + (p.on ? p.turn : 0) + 4) % 4]; for (let i = 0; i < p.len; i++) bars.add(key(p.row + dr * i, p.col + dc * i)); }
  const free = (r: number, c: number): boolean => { const g = w.grid[r]?.[c]; return (!g || g.t === 'pickup' || g.t === 'laser' || g.t === 'channel' || (g.t === 'door' && !!g.open)) && !bars.has(key(r, c)) && (paddleAt(w, r, c) || !wallOccupies(w, r, c)); }; // of a paddle's sweep, only the bar is in the way
  const reached = new Set<number>(), stack: [number, number][] = [];
  for (let c = 0; c < COLS; c++) stack.push([0, c]);
  while (stack.length) {
    const [r, c] = stack.pop()!;
    if (r < 0 || c < 0 || r >= VISIBLE_ROWS || c >= COLS || reached.has(key(r, c)) || !free(r, c)) continue;
    reached.add(key(r, c));
    stack.push(...neighbors(w, r, c));
  }
  const out = new Set<number>();
  for (let r = 0; r < VISIBLE_ROWS; r++) for (let c = 0; c < COLS; c++) if (!reached.has(key(r, c))) out.add(key(r, c));
  return out;
}

/**
 * The cells of every closed room with a gem on its edge (REQ-079): a rescue sets no ball down there, since the way in is what the
 * player has to find. A flood fill from the free cells beside each gem; every object is an edge, and so is a door, open or not.
 * A gem that can be reached from below the grid through free cells has no room.
 */
export function gemRooms(w: World): Set<number> {
  const free = (r: number, c: number): boolean => { const t = w.grid[r]?.[c]?.t; return (!t || t === 'pickup' || t === 'laser') && !wallOccupies(w, r, c); };
  const closed = w.level.locked ? lockedRooms(w) : new Set<number>(), seen = new Set<number>();
  const rows = Math.min(VISIBLE_ROWS, w.grid.length);
  for (let r = 0; r < rows; r++) for (let c = 0; c < COLS; c++) {
    const gem = w.grid[r][c];
    if (gem?.t !== 'block' || gem.kind !== 'gem') continue;
    for (const from of neighbors(w, r, c)) {
      const room: number[] = [], stack = [from];
      let open = false;
      while (stack.length) {
        const [a, b] = stack.pop()!;
        if (b < 0 || b >= rowLength(w, a) || a >= VISIBLE_ROWS) continue; // side walls and ceiling
        if (a < 0) { open = true; continue; }
        if (seen.has(key(a, b)) || !free(a, b)) continue;
        seen.add(key(a, b));
        room.push(key(a, b));
        stack.push(...neighbors(w, a, b));
      }
      if (!open) for (const k of room) closed.add(k);
    }
  }
  return closed;
}

/** Every breakable, non-gem block in the visible rows of the active plane. */
function breakables(w: World): [number, number][] {
  const out: [number, number][] = [];
  for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++) for (let c = 0; c < COLS; c++) if (isBreakable(w.grid[r][c])) out.push([r, c]);
  return out;
}

/**
 * The release spot (DES-041): the empty visible cell that sees the most breakable, non-gem blocks; cells
 * within AWAY of the trapped balls (`near`) are skipped, so the balls never go back where they were stuck;
 * ties go to the cell nearest `near`, then the lowest row and column. Null when no cell sees any.
 * Cells of a gem's closed room are skipped too (`gemRooms`). On the other board (REQ-099) nothing is near the trap, so `away` is 0.
 */
export function findRelease(w: World, plane: 0 | 1, near: { x: number; y: number }, away = AWAY): { x: number; y: number } | null {
  let best: Spot | null = null;
  for (const s of releaseSpots(w, plane, near, away)) if (!best || s.score > best.score || (s.score === best.score && s.d < best.d - 1e-9)) best = s;
  return best && { x: best.x, y: best.y };
}
interface Spot { x: number; y: number; score: number; d: number }
/** Every cell a ball can be released in: how many blocks it sees, and how far it is from `near`. */
export function releaseSpots(w: World, plane: 0 | 1, near: { x: number; y: number }, away = AWAY): Spot[] {
  return onPlane(w, plane, () => {
    const rows = Math.min(VISIBLE_ROWS, w.grid.length);
    const targets = breakables(w);
    const out: Spot[] = [];
    if (!targets.length) return out;
    const barred = gemRooms(w);
    for (let r = 0; r < rows; r++) for (let c = 0; c < rowLength(w, r); c++) {
      if (w.grid[r][c] || wallOccupies(w, r, c) || barred.has(key(r, c))) continue;
      const x = centerX(w, r, c), y = centerY(r);
      const d = Math.sqrt(sq(x - near.x) + sq(y - near.y));
      if (d < away) continue;
      let score = 0;
      for (const [tr, tc] of targets) if (sees(w, x, y, tr, tc)) score++;
      if (score) out.push({ x, y, score, d });
    }
    return out;
  });
}

/**
 * The way to the other board (REQ-099), on a level that has one: where the tornado changes boards and
 * where it ends up. It drops the balls into the nearest tunnel with a block in sight of its other end (so
 * never into a gem's sealed room), or goes around the side when there is none; the level can name the way
 * instead. Null when no spot on the other board sees a block, or the named way needs a tunnel and there is none.
 */
function crossing(w: World, plane: 0 | 1, at: { x: number; y: number }): { via: NonNullable<Tornado['via']>; dest: { x: number; y: number } } | null {
  if (!w.back) return null;
  const other = plane ? 0 : 1;
  const spot = findRelease(w, other, at, 0);
  if (!spot) return null;
  const named = w.level.cross;
  // The nearest tunnel (both boards have one at the same cell).
  let via: NonNullable<Tornado['via']> | null = null, best = Infinity;
  const kind = named ?? 'drop';
  for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++) for (let c = 0; c < COLS; c++) {
    if (w.grid[r][c]?.t !== 'tunnel') continue;
    const x = cellX(c) + CELL / 2, y = cellY(r) + CELL / 2, d = sq(x - at.x) + sq(y - at.y);
    if (d >= best) continue;
    if (kind === 'drop' && !onPlane(w, other, () => {
      const barred = gemRooms(w);
      return breakables(w).some(([tr, tc]) => sees(w, x, y, tr, tc)) && !neighbors(w, r, c).some(([a, d]) => barred.has(key(a, d)));
    })) continue;
    best = d;
    via = { kind, x, y, r, c };
  }
  if (named === 'side' || (!named && !via)) return { via: { kind: 'side', x: at.x < W / 2 ? -SIDE_OUT : W + SIDE_OUT, y: at.y, r: -1, c: -1 }, dest: spot };
  return via && { via, dest: kind === 'drop' ? { x: via.x, y: via.y } : spot };
}

/** A trapped ball calls for the tornado. Returns false if there's nowhere to take it (it should drop). */
export function summonTornado(w: World, b: Ball, ev: GameEvent[]): boolean {
  const plane = b.plane ?? 0;
  if (w.flock) { joinFlock(w, b); return true; }
  const t = w.tornado;
  if (t) {
    // One at a time: a tornado still arriving takes this ball too; a busy one leaves it for later.
    if (t.phase === 'in' && t.plane === plane && !t.targets.includes(b.id) && t.targets.length + t.held.length < TORNADO_MAX) t.targets.push(b.id);
    return true;
  }
  // Every ball in the same closed room comes along, then balls idle a while elsewhere on the plane.
  const room = trapRoom(w, b);
  const others = w.balls.filter((o) => o !== b && o.state === 'flying' && (o.plane ?? 0) === plane);
  const mates = room ? others.filter((o) => room.cells.has(keyAt(w, o))) : [];
  const riders = others
    .filter((o) => !mates.includes(o) && (o.idle ?? 0) >= gatherSteps(w))
    .sort((p, q) => (q.idle ?? 0) - (p.idle ?? 0) || p.id - q.id);
  const group = [b, ...mates, ...riders].slice(0, TORNADO_MAX);
  const at = centroid(group);
  if (w.level.rescue && summonFlock(w, group, at, w.level.rescue, ev)) return true;
  const here = findRelease(w, plane, at);
  const cross = here ? null : crossing(w, plane, at);
  // In a small room every spot is near; with nowhere else to go, one of those will do (the directions are random).
  const dest = here ?? cross?.dest ?? findRelease(w, plane, at, 0);
  if (!dest) return false;
  // On a sealing level it takes the balls to each gate into an emptied room and fills it with rubble (REQ-091).
  // Leaving for the other board, it lets the gates be.
  const seal = !cross && w.level.seal && room && !room.hasWork && room.gates.length ? room.gates : undefined;
  const x = at.x < W / 2 ? -1.5 * CELL : W + 1.5 * CELL;
  w.tornado = { phase: 'in', x, y: at.y, plane, t: 0, spin: 0, dest, targets: group.map((o) => o.id), held: [], ...(seal ? { seal } : {}), ...(cross ? { via: cross.via } : {}) };
  w.tornadoes = (w.tornadoes ?? 0) + 1;
  ev.push({ type: 'tornado', x, y: at.y });
  return true;
}

function moveToward(t: Tornado, x: number, y: number): boolean {
  const dx = x - t.x, dy = y - t.y, d = Math.sqrt(dx * dx + dy * dy), s = TORNADO_SPEED * DT;
  if (d <= s) { t.x = x; t.y = y; return true; }
  t.x += (dx / d) * s; t.y += (dy / d) * s;
  return false;
}

/** The tornado and the balls it holds are on the other board now (REQ-099). */
function changeBoard(t: Tornado): void {
  t.plane = t.plane ? 0 : 1;
  for (const h of t.held) h.ball.plane = t.plane;
}

/** A held ball leaves the tornado from (x, y) in its own pseudo-random direction (REQ-079, REQ-036). */
export function fling(w: World, b: Ball, x: number, y: number, off: number): void {
  const d = dir(w.rng.next() * 2 * PI);
  b.vx = d.x; b.vy = d.y;
  fixVelocity(b);
  const n = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
  b.x = x + (b.vx / n) * off;
  b.y = y + (b.vy / n) * off;
  b.state = 'flying';
  b.idle = 0; b.idleHits = 0; b.portalLock = null; b.contacts = [];
  w.balls.push(b);
}

/** Recall or the final halt: the tornado drops what it holds and dissipates. */
export function dropTornado(w: World): void {
  const t = w.tornado;
  if (!t || t.phase === 'out') return;
  // Past the side edge (REQ-099), they drop just inside it.
  for (const h of t.held) { h.ball.x = Math.max(h.ball.r, Math.min(W - h.ball.r, h.ball.x)); drop(h.ball); w.balls.push(h.ball); }
  t.held = [];
  t.targets = [];
  t.phase = 'out';
  t.t = 0;
}

/**
 * The funnel throws aside every ball it touches but doesn't take, once each: a new pseudo-random direction, and a fresh start for its
 * trap timer (REQ-079). So a ball that only keeps to the same round leaves it, even when the tornado is full.
 */
function throwAside(w: World, t: Tornado): void {
  for (const b of w.balls) {
    if (b.state !== 'flying' || (b.plane ?? 0) !== t.plane || t.targets.includes(b.id) || t.touched?.includes(b.id)) continue;
    if (sq(b.x - t.x) + sq(b.y - t.y) > sq(TOUCH_R + b.r)) continue;
    (t.touched ??= []).push(b.id);
    const d = dir(w.rng.next() * 2 * PI);
    b.vx = d.x; b.vy = d.y;
    fixVelocity(b);
    b.idle = 0; b.idleHits = 0;
  }
}

/** One sim step of the tornado; call after the balls have moved. */
export function stepTornado(w: World, ev: GameEvent[]): void {
  const t = w.tornado;
  if (!t) return;
  t.t += 1;
  t.spin += SPIN;
  if (t.phase !== 'out' && t.phase !== 'dive') throwAside(w, t);
  if (t.phase === 'in') {
    const live = w.balls.filter((b) => t.targets.includes(b.id) && b.state === 'flying');
    if (!live.length) { t.targets = []; t.phase = t.held.length ? 'carry' : 'out'; t.t = 0; }
    else {
      const at = centroid(live);
      if (moveToward(t, at.x, at.y) || sq(at.x - t.x) + sq(at.y - t.y) < CELL * CELL || t.t >= IN_MAX_STEPS) {
        // It takes them all at once; each spirals in from where it was.
        for (const b of live) t.held.push({ ball: b, ox: b.x - t.x, oy: (b.y - t.y) / SQUASH });
        w.balls = w.balls.filter((b) => !live.includes(b));
        t.targets = [];
        ev.push({ type: 'tornadoGrab', x: t.x, y: t.y, n: live.length });
        t.phase = t.seal?.length ? 'seal' : 'carry';
        t.t = 0;
      }
    }
  } else if (t.phase === 'seal') {
    // Still holding the balls, it touches each gate, the nearest first, and leaves loose rubble there (REQ-091).
    const far = (g: { r: number; c: number }) => sq(cellX(g.c) + CELL / 2 - t.x) + sq(cellY(g.r) + CELL / 2 - t.y);
    const g = t.seal!.reduce((a, b) => (far(b) < far(a) - 1e-9 ? b : a));
    if (!moveToward(t, cellX(g.c) + CELL / 2, cellY(g.r) + CELL / 2)) t.t = 0;
    else {
      onPlane(w, t.plane, () => {
        if (w.grid[g.r]?.[g.c]?.t !== 'gate') return;
        w.grid[g.r][g.c] = { t: 'block', id: newId(w), kind: 'steel', hp: 1, maxHp: 1, hidesSpinner: false, webId: null, frozen: 0, burn: 0, rubble: true, laid: w.time };
        ev.push({ type: 'rubble', r: g.r, c: g.c });
      });
      if (t.t >= TOUCH_STEPS) {
        t.seal = t.seal!.filter((o) => o !== g);
        t.t = 0;
        if (!t.seal.length) t.phase = 'carry';
      }
    }
  } else if (t.phase === 'carry' && t.via) {
    // To the other board (REQ-099): past one side edge and in from the opposite one, or to a tunnel.
    if (moveToward(t, t.via.x, t.via.y)) {
      t.t = 0;
      if (t.via.kind === 'side') { changeBoard(t); t.x = W - t.x; delete t.via; }
      else t.phase = t.via.kind === 'tunnel' ? 'dive' : 'feed';
    }
  } else if (t.phase === 'dive') {
    if (t.via && t.t * 2 >= DIVE_STEPS) {
      changeBoard(t);
      ev.push({ type: 'tunnel', to: t.plane, r: t.via.r, c: t.via.c });
      delete t.via;
    }
    if (t.t >= DIVE_STEPS) { t.phase = 'carry'; t.t = 0; }
  } else if (t.phase === 'feed') {
    if (t.t >= FEED_STEPS) {
      const v = t.via!, h = t.held.shift();
      t.t = 0;
      if (h) {
        h.ball.plane = t.plane ? 0 : 1;
        h.ball.tunnelLock = v.r * COLS + v.c; // it has just come through, so it doesn't go straight back
        fling(w, h.ball, v.x, v.y, 0);
        ev.push({ type: 'tunnel', to: h.ball.plane, r: v.r, c: v.c });
      }
      if (!t.held.length) t.phase = 'out';
    }
  } else if (t.phase === 'carry') {
    if (moveToward(t, t.dest.x, t.dest.y) && t.held.every((h) => h.ox * h.ox + h.oy * h.oy <= sq(ORBIT_R + 1e-6))) { t.phase = 'release'; t.t = 0; }
  } else if (t.phase === 'release') {
    if (t.t >= HOLD_STEPS) {
      // Chaos: each ball leaves in its own pseudo-random direction (REQ-079, REQ-036).
      for (const h of t.held) fling(w, h.ball, t.x, t.y, CELL * 0.3);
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
  const size = tornadoScale(t);
  for (const [i, h] of t.held.entries()) {
    // The next ball to drop into the tunnel sinks toward its middle (REQ-099).
    const k1 = t.phase === 'feed' && i === 0 ? 1 - t.t / FEED_STEPS : size;
    let o = rotate({ x: h.ox, y: h.oy }, ORBIT_T);
    const n = Math.sqrt(o.x * o.x + o.y * o.y);
    if (n < 1e-9) o = { x: ORBIT_R, y: 0 };
    else if (n > ORBIT_R) { const k = Math.max(ORBIT_R, n - PULL_SPEED * DT) / n; o = { x: o.x * k, y: o.y * k }; }
    h.ox = o.x; h.oy = o.y;
    h.ball.x = t.x + h.ox * k1;
    h.ball.y = t.y + h.oy * SQUASH * k1;
  }
}
