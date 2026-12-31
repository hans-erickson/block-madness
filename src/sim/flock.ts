// The rescue flock (REQ-143, DES-076): on a level that names it, birds or bats come for trapped balls instead of
// the tornado. One takes each ball and carries it to its own spot in sight of a block; the rest wheel about meanwhile.
import { rotate, sq } from './math';
import { Rng } from './rng';
import { AWAY, SIDE_OUT, drop, fling, releaseSpots } from './tornado';
import { CELL, DT, W, cellY, type Ball, type Flock, type FlockBird, type FlockKind, type GameEvent, type World } from './types';
import { newId } from './world';

/** At least this many come, so that even one ball is fetched by a flock, and at least this many carry nothing. */
export const FLOCK_MIN = 7;
export const FLOCK_SPARE = 3;
/** Flying speed (units/s) and how fast it can change (units/s²). */
export const FLOCK_SPEED = 640;
const TURN = 4200;
/** A bird this near its ball snatches it; one that hasn't managed to by this long takes it anyway (steps). */
const SNATCH = 1.2 * CELL;
export const FETCH_MAX = 4 * 240;
/** The ball hangs this far below its bird; a snatched one swings in over this many steps. */
const CLAWS = 19;
const SWING = 40;
/** The birds without a ball circle the trap: tan(θ/2) of about 4 radians a second (DEC-018). */
const WHEEL_T = 0.00833;
/** They wheel about the trap until this long after they set out, then go in for the balls one by one (steps). */
export const DIVE_AT = Math.round(1.5 * 240);
const DIVE_GAP = 40;
/** Balls are let go in this row or higher where there is such a spot, so they don't drop straight home. */
const LOW_ROW = 3;
/** Release spots are at least this far apart, so the balls come back in different places. */
const APART = 2.5 * CELL;
/** Birds nearer than this push each other away. */
const ROOM = 0.75 * CELL;
/** Any bird still about after this long is gone (steps), so that the shot always ends. */
const STAY_MAX = 15 * 240;

type Place = { x: number; y: number; plane?: 0 | 1 };

/**
 * `n` release spots: the best one, then the next best that are well apart from those before. Empty when no spot sees a block.
 * On two boards they are on the ball's own board where they can be, then on the other, then on its own near the trap.
 */
function spotsFor(w: World, plane: 0 | 1, near: { x: number; y: number }, n: number, taken: Place[] = []): Place[] {
  const other = plane ? 0 : 1;
  let all: ReturnType<typeof releaseSpots> = [], on: 0 | 1 = plane;
  for (const [p, away] of [[plane, AWAY], ...(w.back ? [[other, 0]] : []), [plane, 0]] as [0 | 1, number][]) {
    all = releaseSpots(w, on = p, near, away);
    if (all.length) break;
  }
  if (!all.length) return [];
  taken = taken.filter((u) => (u.plane ?? 0) === on);
  const high = all.filter((s) => s.y < cellY(LOW_ROW - 1));
  if (high.length) all = high;
  all.sort((p, q) => q.score - p.score || p.d - q.d || q.y - p.y || p.x - q.x);
  const used: { x: number; y: number }[] = [...taken], out: Place[] = [];
  while (out.length < n) {
    const s = all.find((p) => used.every((u) => sq(p.x - u.x) + sq(p.y - u.y) >= APART * APART)) ?? all[out.length % all.length];
    used.push(s);
    out.push({ x: s.x, y: s.y, ...(w.back ? { plane: on } : {}) });
  }
  return out;
}

/** Did something just come for trapped balls: the tornado, or a flock (REQ-138, REQ-143)? */
export const isRescue = (e: GameEvent): boolean => e.type === 'tornado' || e.type === 'starlings' || e.type === 'gulls' || e.type === 'bats';
/** One bird rescue in this many is made by seagulls. */
export const GULLS_ONE_IN = 8;
/**
 * Whether seagulls come this time. The level's own random numbers start the same in every attempt, so the moment is mixed
 * in; they are not used up, and a replay still matches (REQ-036).
 */
export const gullsCome = (w: World): boolean => new Rng(w.rng.state ^ Math.imul(w.time + 1, 0x9e3779b1)).int(GULLS_ONE_IN) === 0;

/** Call the flock for these balls. False if there is nowhere to take them. */
export function summonFlock(w: World, group: Ball[], at: { x: number; y: number }, rescue: FlockKind | 'birds', ev: GameEvent[]): boolean {
  const plane = group[0].plane ?? 0, two = w.back ? { plane } : {};
  const spots = spotsFor(w, plane, at, group.length);
  if (!spots.length) return false;
  const side = at.x < W / 2 ? -1 : 1, n = Math.max(FLOCK_MIN, group.length + FLOCK_SPARE);
  const birds: FlockBird[] = [];
  for (let i = 0; i < n; i++) {
    // They come in as a ragged wedge from the nearer side.
    const back = (1.2 + 0.75 * i) * CELL, x = side < 0 ? -back : W + back;
    const y = Math.max(CELL, at.y + (((i * 5) % 7) - 3) * 0.6 * CELL);
    const o = rotate({ x: (1.5 + 0.35 * (i % 3)) * CELL, y: 0 }, Math.max(-20, Math.min(20, i - n / 2 + 0.25)));
    const b = group[i];
    birds.push({ id: newId(w), x, y, vx: -side * FLOCK_SPEED, vy: 0, dir: side < 0 ? 1 : -1, ball: null, ox: o.x, oy: o.y, ...two, ...(b ? { target: b.id, aim: { x: b.x, y: b.y }, dest: spots[i] } : {}) });
  }
  const kind = rescue !== 'birds' ? rescue : gullsCome(w) ? 'gulls' : 'starlings';
  w.flock = { kind, side, x: at.x, y: at.y, t: 0, birds, ...two };
  w.tornadoes = (w.tornadoes ?? 0) + 1;
  ev.push({ type: kind, x: birds[0].x, y: at.y });
  return true;
}

/** Another ball is trapped while the flock is here: a bird without one goes for it. If all are busy, it waits. */
export function joinFlock(w: World, b: Ball): void {
  const f = w.flock!;
  if (f.birds.some((d) => d.target === b.id)) return;
  const free = f.birds.find((d) => d.target === undefined && !d.ball && !d.leaving);
  const spot = free && spotsFor(w, b.plane ?? 0, b, 1, f.birds.flatMap((d) => (d.dest ? [d.dest] : [])))[0];
  if (free && spot) { free.target = b.id; free.aim = { x: b.x, y: b.y }; free.dest = spot; }
}

/** Recall or the final halt: they drop what they hold and leave. */
export function dropFlock(w: World): void {
  for (const d of w.flock?.birds ?? []) {
    if (d.ball) {
      d.ball.x = Math.max(d.ball.r, Math.min(W - d.ball.r, d.ball.x));
      drop(d.ball);
      w.balls.push(d.ball);
      d.ball = null;
    }
    leave(d);
  }
}

function leave(d: FlockBird): void {
  d.leaving = true;
  delete d.target; delete d.aim; delete d.dest;
}

/** Steer toward (x, y), slowing down for it unless it is only on the way. */
function steer(f: Flock, d: FlockBird, x: number, y: number, through = false): void {
  const dx = x - d.x, dy = y - d.y, n = Math.sqrt(dx * dx + dy * dy) || 1;
  const s = through ? FLOCK_SPEED : Math.min(FLOCK_SPEED, n * 9);
  let gx = (dx / n) * s, gy = (dy / n) * s;
  if (!d.ball) for (const o of f.birds) {
    const ex = d.x - o.x, ey = d.y - o.y, m = Math.sqrt(ex * ex + ey * ey);
    if (o !== d && o.plane === d.plane && m > 1e-6 && m < ROOM) { gx += (ex / m) * (1 - m / ROOM) * 320; gy += (ey / m) * (1 - m / ROOM) * 320; }
  }
  const ax = gx - d.vx, ay = gy - d.vy, a = Math.sqrt(ax * ax + ay * ay), k = a > TURN * DT ? (TURN * DT) / a : 1;
  d.vx += ax * k; d.vy += ay * k;
  d.x += d.vx * DT; d.y += d.vy * DT;
  if (Math.abs(d.vx) > 80) d.dir = d.vx > 0 ? 1 : -1;
}

/** Make for (x, y) on a board. From the other one it goes out past the nearer side and comes in from the opposite one, as the tornado does (REQ-099). */
function flyTo(f: Flock, d: FlockBird, x: number, y: number, plane: 0 | 1 | undefined): void {
  if (d.plane === plane) return steer(f, d, x, y);
  const left = d.x < W / 2;
  steer(f, d, left ? -SIDE_OUT - CELL : W + SIDE_OUT + CELL, y, true);
  if (left ? d.x > -SIDE_OUT : d.x < W + SIDE_OUT) return;
  d.x = W - d.x;
  d.plane = plane;
  if (d.ball) d.ball.plane = plane;
}

/** One sim step of the flock; call after the balls have moved. */
export function stepFlock(w: World, ev: GameEvent[]): void {
  const f = w.flock;
  if (!f) return;
  f.t += 1;
  const fetching = f.birds.some((d) => d.target !== undefined);
  let turn = 0;
  for (const d of f.birds) {
    if (d.ball) {
      flyTo(f, d, d.dest!.x, d.dest!.y - CLAWS, d.dest!.plane);
      d.swing = Math.max(0, (d.swing ?? 0) - 1);
      const k = d.swing / SWING;
      d.ball.x = d.x + d.ox * k; d.ball.y = d.y + CLAWS + d.oy * k;
      if (d.plane === d.dest!.plane && sq(d.dest!.x - d.x) + sq(d.dest!.y - CLAWS - d.y) < 16 && !d.swing) {
        // In its own pseudo-random direction, like the tornado's (REQ-079).
        ev.push({ type: 'birdRelease', x: d.ball.x, y: d.ball.y });
        fling(w, d.ball, d.dest!.x, d.dest!.y, 0);
        d.ball = null;
        leave(d);
      }
    } else if (d.target !== undefined && f.t >= DIVE_AT + DIVE_GAP * turn++) {
      const b = w.balls.find((o) => o.id === d.target && o.state === 'flying');
      if (!b) { delete d.target; delete d.aim; delete d.dest; continue; } // it got out by itself
      // It makes for the middle of the ball's path, not after every bounce.
      d.aim!.x += (b.x - d.aim!.x) * 0.02; d.aim!.y += (b.y - d.aim!.y) * 0.02;
      const on = w.back ? b.plane ?? 0 : undefined;
      flyTo(f, d, d.aim!.x, d.aim!.y - CLAWS, on);
      if (d.plane !== on) continue;
      d.wait = (d.wait ?? 0) + 1;
      if (sq(b.x - d.x) + sq(b.y - d.y - CLAWS) < SNATCH * SNATCH || d.wait >= FETCH_MAX) {
        w.balls = w.balls.filter((o) => o !== b);
        d.ball = b;
        d.ox = b.x - d.x; d.oy = b.y - d.y - CLAWS; d.swing = SWING;
        delete d.target; delete d.aim;
        ev.push({ type: 'birdCatch', x: b.x, y: b.y });
      }
    } else if (d.leaving) steer(f, d, f.side < 0 ? W + 4 * CELL : -4 * CELL, Math.min(d.y, f.y) - 2 * CELL, true); // on, up and out the far side
    else {
      if (!fetching && f.t > 1) { leave(d); continue; }
      const o = rotate({ x: d.ox, y: d.oy }, WHEEL_T);
      d.ox = o.x; d.oy = o.y;
      flyTo(f, d, f.x + o.x, f.y + o.y * 0.7, f.plane);
    }
  }
  f.birds = f.birds.filter((d) => d.ball || !d.leaving || (d.x > -CELL && d.x < W + CELL && d.y > -2 * CELL));
  if (f.t >= STAY_MAX) { dropFlock(w); f.birds = []; }
  if (!f.birds.length) w.flock = undefined;
}
