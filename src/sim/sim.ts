// Shot state machine (DES-005), secondary volley (DES-010), madness trigger (DES-011),
// spiders (DES-012). Public simulation API.
import { COS_8DEG, SIN_8DEG, normalize } from './math';
import { stepBall } from './physics';
import { Rules, gameHandler } from './rules';
import {
  BALL_R, BALL_SPEED, CELL, CELL_INSET, COLS, DT, FIRE_INTERVAL_STEPS, LAUNCH_Y, PORTAL_R, RECALL_AFTER_STEPS,
  SPIDER_R, SPIDER_SPEED, SPINNER_DECAY_STEPS, VISIBLE_ROWS, W,
  cellX, cellY,
  type Ball, type GameEvent, type Spider, type World, isBreakable,
} from './types';
import { availableBalls, blockAt, breakableCount, emptyRow, forEachCell, makeBall, newId, spawnSpiders } from './world';

export { createWorld } from './world';

/** Clamp an aim direction to at least 8° above horizontal (REQ-002). Returns a unit vector. */
export function clampAim(dir: { x: number; y: number }): { x: number; y: number } {
  const n = normalize(dir);
  if (n.x === 0 && n.y === 0) return { x: 0, y: -1 };
  if (n.y > -SIN_8DEG) return { x: n.x < 0 ? -COS_8DEG : COS_8DEG, y: -SIN_8DEG };
  return n;
}

const clampX = (x: number) => (x < BALL_R ? BALL_R : x > W - BALL_R ? W - BALL_R : x);

function queueBalls(w: World, n: number, x: number, dir: { x: number; y: number }, startAt: number): void {
  for (let i = 0; i < n; i++) {
    const b = makeBall(w, startAt + i * FIRE_INTERVAL_STEPS);
    b.x = x;
    b.vx = dir.x * BALL_SPEED;
    b.vy = dir.y * BALL_SPEED;
    w.balls.push(b);
  }
}

/** Fire the primary volley (REQ-003). */
export function fire(w: World, dir: { x: number; y: number }): GameEvent[] {
  const ev: GameEvent[] = [];
  if (w.phase !== 'aiming') return ev;
  const d = clampAim(dir);
  w.lastDir = d;
  if (w.madnessReady) {
    w.madness = true;
    w.madnessReady = false;
    w.meter.value = 0;
    ev.push({ type: 'madness' });
  }
  w.phase = 'flying';
  w.shotStart = w.time;
  w.firstReturnX = null;
  w.secondary = { armed: false, fired: false, pool: 0 };
  w.freeTurn = false;
  w.canRecall = false;
  w.shotsUsed += 1;
  queueBalls(w, availableBalls(w), w.launcherX, d, w.time + 1);
  for (const s of w.spiders) if (s.state === 'hanging') s.state = 'descending';
  ev.push({ type: 'launch' });
  return ev;
}

export const canFireSecondary = (w: World): boolean =>
  w.phase === 'flying' && w.secondary.armed && !w.secondary.fired && w.secondary.pool > 0;

/** Fire the secondary volley from the first ball's landing point (REQ-022). */
export function fireSecondary(w: World, dir: { x: number; y: number }): GameEvent[] {
  if (!canFireSecondary(w)) return [];
  const d = clampAim(dir);
  const n = w.secondary.pool;
  w.secondary = { armed: false, fired: true, pool: 0 };
  queueBalls(w, n, w.firstReturnX ?? w.launcherX, d, w.time + 1);
  return [{ type: 'launch' }];
}

/** Return every ball in flight (REQ-013). */
export function recall(w: World): void {
  if (w.phase !== 'flying' || !w.canRecall) return;
  for (const b of w.balls) {
    if (b.state !== 'flying' && b.state !== 'queued') continue;
    if (w.firstReturnX === null) w.firstReturnX = clampX(b.state === 'flying' ? b.x : w.launcherX);
    b.state = 'returned';
  }
  w.balls = w.balls.filter((b) => b.state === 'flying' || b.state === 'queued');
}

function topmostTarget(w: World, col: number): number | null {
  for (let r = VISIBLE_ROWS - 1; r >= 0; r--) {
    const b = blockAt(w, r, col);
    if (b && isBreakable(b) && b.webId === null) return r;
    if (b && b.kind === 'steel') return null; // steel shields the column below
  }
  return null;
}

function stepSpiders(w: World, ev: GameEvent[]): void {
  for (const s of w.spiders.slice()) {
    if (s.state === 'descending') {
      const r = topmostTarget(w, s.col);
      if (r === null) { s.state = 'leaving'; continue; }
      const targetY = cellY(r) + CELL_INSET - SPIDER_R;
      s.y += SPIDER_SPEED * DT;
      if (s.y >= targetY) {
        s.y = targetY;
        makeWeb(w, s, r, ev);
      }
    } else if (s.state === 'leaving') {
      s.y -= SPIDER_SPEED * DT;
      if (s.y < -SPIDER_R) w.spiders = w.spiders.filter((x) => x !== s);
    }
  }
}

function makeWeb(w: World, s: Spider, r: number, ev: GameEvent[]): void {
  const id = newId(w);
  const target = blockAt(w, r, s.col)!;
  target.webId = id;
  if (s.span === 2) {
    for (const c of [s.col + 1, s.col - 1]) {
      const nb = blockAt(w, r, c);
      if (nb && isBreakable(nb) && nb.webId === null) { nb.webId = id; break; }
    }
  }
  w.webs.push({ id, hp: s.webHp, maxHp: s.webHp, capture: s.capture, held: 0, spiderId: s.id });
  s.state = 'webbing';
  s.webId = id;
  ev.push({ type: 'web', webId: id });
}

/** Keep webbing spiders sitting on their web's first block. */
function syncWebSpiders(w: World): void {
  for (const s of w.spiders) {
    if (s.state !== 'webbing') continue;
    forEachCell(w, (cell, r, c) => {
      if (cell.t === 'block' && cell.webId === s.webId && c === s.col) {
        s.x = cellX(c) + CELL / 2;
        s.y = cellY(r) + CELL_INSET - SPIDER_R;
      }
    });
  }
}

/** Advance the simulation by one fixed step. Only does work while balls are in flight. */
export function step(w: World): GameEvent[] {
  const ev: GameEvent[] = [];
  if (w.phase !== 'flying') return ev;
  w.time += 1;
  const rules = new Rules(w, ev);
  const spawned: Ball[] = [];
  const h = gameHandler(w, rules, ev, spawned);

  for (const b of w.balls) if (b.state === 'queued' && b.fireAt <= w.time) b.state = 'flying';

  for (const b of w.balls) {
    if (b.state !== 'flying') continue;
    const alive = stepBall(w, b, h);
    if (!alive) continue;
    if (b.portalLock !== null) {
      const p = findPortal(w, b.portalLock);
      const dx = b.x - (p?.x ?? 0), dy = b.y - (p?.y ?? 0), lim = PORTAL_R + BALL_R;
      if (!p || dx * dx + dy * dy > lim * lim) b.portalLock = null;
    }
    if (b.y >= LAUNCH_Y - BALL_R && b.vy > 0) {
      b.state = 'returned';
      if (w.firstReturnX === null) w.firstReturnX = clampX(b.x);
      if (w.secondary.armed && !w.secondary.fired) w.secondary.pool += 1;
      ev.push({ type: 'return', x: b.x });
    }
  }
  if (spawned.length) w.balls.push(...spawned);
  w.balls = w.balls.filter((b) => b.state === 'flying' || b.state === 'queued');

  stepSpiders(w, ev);
  forEachCell(w, (cell) => {
    if (cell.t === 'spinner' && cell.spin > 0) {
      cell.angle += cell.spin * 0.35;
      const next = cell.spin - 1 / SPINNER_DECAY_STEPS;
      cell.spin = next < 0.5 / SPINNER_DECAY_STEPS ? 0 : next;
    }
  });
  if (w.time - w.shotStart >= RECALL_AFTER_STEPS) w.canRecall = true;
  if (w.balls.length === 0) resolve(w, ev);
  return ev;
}

function findPortal(w: World, id: number): { x: number; y: number } | null {
  for (let r = 0; r < w.grid.length; r++)
    for (let c = 0; c < COLS; c++) {
      const cell = w.grid[r][c];
      if (cell && cell.id === id) return { x: cellX(c) + CELL / 2, y: cellY(r) + CELL / 2 };
    }
  return null;
}

/** End-of-shot resolution (DES-005 "resolving"). */
function resolve(w: World, ev: GameEvent[]): void {
  forEachCell(w, (cell, r, c) => {
    if (cell.t === 'laser' && cell.touched) w.grid[r][c] = null;
    if (cell.t === 'spinner') cell.spin = 0;
  });
  w.madness = false;
  if (w.firstReturnX !== null) w.launcherX = w.firstReturnX;

  if (breakableCount(w) === 0) {
    w.phase = 'cleared';
    ev.push({ type: 'clear' });
    return;
  }

  w.freeTurn = w.secondary.armed && !w.secondary.fired;
  if (w.freeTurn) ev.push({ type: 'freeTurn' });
  else {
    w.grid.shift();
    w.grid.push(emptyRow());
    for (const m of w.walls) m.row -= 1;
    ev.push({ type: 'advance' });
  }
  for (const m of w.walls) {
    m.step = (m.step + 1) % m.route.length;
    m.col = m.route[m.step];
  }
  w.walls = w.walls.filter((m) => m.row > 0);
  for (let c = 0; c < COLS; c++) {
    const cell = w.grid[0][c];
    if (cell && !isBreakable(cell)) w.grid[0][c] = null;
  }
  syncWebSpiders(w);

  if (w.grid[0].some((cell) => isBreakable(cell))) {
    w.phase = 'failed';
    ev.push({ type: 'fail' });
    return;
  }
  forEachCell(w, (cell) => { if (cell.t === 'block' && cell.frozen > 0) cell.frozen -= 1; });
  w.shot += 1;
  w.secondary = { armed: false, fired: false, pool: 0 };
  w.canRecall = false;
  w.phase = 'aiming';
  spawnSpiders(w, ev);
}

/** Run until the current shot is resolved (headless helper). Auto-recalls stuck shots. */
export function runShot(w: World, maxSteps = 240 * 120): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < maxSteps && w.phase === 'flying'; i++) {
    all.push(...step(w));
    if (w.canRecall) recall(w);
  }
  return all;
}
