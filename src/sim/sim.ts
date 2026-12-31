// Shot state machine (DES-005), mutual volley (DES-010), madness volleys (DES-011),
// spiders (DES-012). Public simulation API.
import { rowLength } from './hex';
import { stars } from './stars';
import { COS_8DEG, SIN_8DEG, normalize, sq } from './math';
import { bendByWells, fixVelocity, homeIn, homeThrown, letPassOut, overlaps, stepBall, wellsOf } from './physics';
import { Rules, gameHandler, meterFull, progress, spendMeter, timersBack, type PushReq } from './rules';
import { birdsBusy, dropBirds, endErrands, settleCages, stepBirds } from './birds';
import { advancePaddles, paddleAt, paddleCells, settlePaddles, stepPaddles } from './paddles';
import { dropFlock, stepFlock } from './flock';
import { dropTornado, stepTornado, summonTornado, trapSteps } from './tornado';
import {
  BALL_R, BALL_SPEED, BURN_TICK, PLANE_CH, TRAP_HITS, COOL_STEPS, MELT_MAX_STEPS, MELT_MIN_STEPS, SLAG_HP, WARM_STEPS, FALL_G, FALL_MAX, HALT_STEPS, METEOR_STEPS, CELL, CELL_INSET, COLS, DT, FIRE_INTERVAL_STEPS, LAUNCH_Y, PORTAL_R, RECALL_AFTER_STEPS,
  SPIDER_CRAWL_SPEED, SPIDER_R, SPIDER_SPEED, SPIDER_TYPES, SPINNER_DECAY_STEPS, TUNNEL_R, VISIBLE_ROWS, W,
  MIRROR_KINDS, cellX, cellY, vWallTop,
  type Ball, type Block, type GameEvent, type MadnessKind, type MovingWall, type Spider, type World, isBreakable, wallRect, type Switch,
} from './types';
import { availableBalls, blockWithId, boardBreakables, breakableCount, emptyRow, forEachCell, getCell, frontPlane, makeBall, newId, onActive, onPlane, onPlaneTagged, spawnSpiders, tokenToCell, wallOccupies } from './world';

export { createWorld } from './world';

/** Clamp an aim direction to at least 8° above horizontal (REQ-002). Returns a unit vector. */
export function clampAim(dir: { x: number; y: number }): { x: number; y: number } {
  const n = normalize(dir);
  if (n.x === 0 && n.y === 0) return { x: 0, y: -1 };
  if (n.y > -SIN_8DEG) return { x: n.x < 0 ? -COS_8DEG : COS_8DEG, y: -SIN_8DEG };
  return n;
}

const clampX = (x: number) => (x < BALL_R ? BALL_R : x > W - BALL_R ? W - BALL_R : x);

/** Whether a ball of radius r at (x, y) would overlap any grid object or wall. */
function blockedAt(w: World, x: number, y: number, r: number): boolean {
  return overlaps(w, { x, y, r } as Ball).length > 0; // overlaps reads only the position and radius
}

/**
 * Where a Mirror-family twin starts and which way it goes, for a volley launched from x along dir
 * (REQ-024, REQ-063, DES-026):
 * - mirror: from the launcher, reflected left-right;
 * - mirrorTop: from the top edge above the launcher, reflected top-bottom (heading down);
 * - mirrorSide: from the side wall the aim leans away from (left when straight up), reflected across the
 *   diagonal through that bottom corner: as high up the wall as the launcher is from it, heading into the field.
 * - mirrorBack: as mirror, but on the board behind (queueBalls sets the plane).
 * A start inside an object moves to the nearest free point along that edge.
 */
export function twinStart(w: World, kind: MadnessKind, x: number, dir: { x: number; y: number }, r = BALL_R): { x: number; y: number; dir: { x: number; y: number } } {
  const bottom = LAUNCH_Y - r - 0.5;
  if (kind === 'mirrorTop') {
    const y = r + 0.5;
    let sx = clampX(x);
    for (let d = 0; d <= W; d += 4) {
      const c = [sx - d, sx + d].find((v) => v >= r && v <= W - r && !blockedAt(w, v, y, r));
      if (c !== undefined) { sx = c; break; }
    }
    return { x: sx, y, dir: { x: dir.x, y: -dir.y } };
  }
  if (kind === 'mirrorSide') {
    const left = dir.x >= 0;
    const fromWall = left ? x : W - x;
    const sx = left ? r + 0.5 : W - r - 0.5;
    let sy = Math.max(r, bottom - fromWall);
    for (let d = 0; d <= LAUNCH_Y; d += 4) {
      const c = [sy - d, sy + d].find((v) => v >= r && v <= bottom && !blockedAt(w, sx, v, r));
      if (c !== undefined) { sy = c; break; }
    }
    // Left wall: (x, y) → (−y, −x); right wall: (x, y) → (y, x). Straight up becomes straight into the field.
    const nd = left ? { x: -dir.y, y: -dir.x } : { x: dir.y, y: dir.x };
    const v = { vx: nd.x, vy: nd.y } as Ball;
    fixVelocity(v); // keep it off the horizontal (DES-004); reads and writes only the velocity
    return { x: sx, y: sy, dir: { x: v.vx / BALL_SPEED, y: v.vy / BALL_SPEED } };
  }
  // Plain Mirror starts where every launched ball starts (makeBall's height, whatever the radius).
  return { x, y: LAUNCH_Y - BALL_R - 0.5, dir: { x: -dir.x, y: dir.y } };
}

function queueBalls(w: World, n: number, x: number, dir: { x: number; y: number }, startAt: number, extra = false): void {
  for (let i = 0; i < n; i++) {
    const b = makeBall(w, startAt + i * FIRE_INTERVAL_STEPS);
    b.x = x;
    b.vx = dir.x * BALL_SPEED;
    b.vy = dir.y * BALL_SPEED;
    b.extra = extra;
    b.mutual = extra;
    if (extra) b.volley = w.mutual.fired;
    // The shot's madness is written onto each ball, which keeps it even while captured (DEC-022).
    b.mad = w.madness.slice();
    if (b.mad.includes('mega')) b.r = 2 * BALL_R;
    if (b.mad.includes('meteor')) b.meteor = METEOR_STEPS;
    w.balls.push(b);
    for (const kind of w.madness) {
      if (!MIRROR_KINDS.includes(kind)) continue;
      // Each Mirror-family type adds a twin that counts only for this shot (REQ-024, REQ-063); it can still split (DES-011).
      const st = twinStart(w, kind, x, dir, b.r);
      const t = makeBall(w, b.fireAt);
      t.x = st.x;
      t.y = st.y;
      t.vx = st.dir.x * BALL_SPEED;
      t.vy = st.dir.y * BALL_SPEED;
      t.r = b.r;
      t.mad = b.mad.slice();
      t.meteor = b.meteor;
      t.extra = true;
      t.twin = true;
      if (kind === 'mirrorBack' && w.back) t.plane = b.plane ? 0 : 1; // plays the other board
      t.mutual = b.mutual;
      if (b.volley) t.volley = b.volley;
      w.balls.push(t);
    }
  }
}

/** Fire the primary volley (REQ-003). */
export function fire(w: World, dir: { x: number; y: number }): GameEvent[] {
  const ev: GameEvent[] = [];
  if (w.phase !== 'aiming') return ev;
  const d = clampAim(dir);
  w.lastDir = d;
  // Every full shot-madness meter applies to this shot; two combine (REQ-024, REQ-048).
  w.madness = [];
  for (const m of w.meters) {
    if (!m.ready || m.type === 'mutual') continue;
    w.madness.push(m.type);
    spendMeter(m, w.level.meter);
  }
  if (w.madness.length) {
    w.madnessVolleys += 1;
    ev.push({ type: 'madness', kinds: w.madness.slice() });
  }
  w.phase = 'flying';
  w.shotStart = w.time;
  delete w.called;
  w.firstReturnX = null;
  w.mutual.firedThisShot = false;
  delete w.mutual.fired;
  w.canRecall = false;
  w.haltAt = null;
  w.shotsUsed += 1;
  queueBalls(w, availableBalls(w), w.launcherX, d, w.time + 1);
  for (const s of [...w.spiders, ...(w.back?.spiders ?? [])]) if (s.state === 'hanging') s.state = 'descending';
  ev.push({ type: 'launch' });
  return ev;
}

/** An mutual volley is in reserve and a shot is in flight (REQ-045). */
export const canFireMutual = (w: World): boolean => w.phase === 'flying' && w.mutual.held && w.haltAt === null;

/** Where an mutual volley launches from: the first landing point, else the shot's launch point. */
export const mutualOrigin = (w: World): number => w.firstReturnX ?? w.launcherX;

/** Fire the mutual reserve: a second volley of all the player's balls (DES-010). */
export function fireMutual(w: World, dir: { x: number; y: number }): GameEvent[] {
  if (!canFireMutual(w)) return [];
  const ev: GameEvent[] = [];
  const d = clampAim(dir);
  const n = availableBalls(w);
  w.mutual.held = false;
  w.mutual.firedThisShot = true;
  w.mutual.fired = (w.mutual.fired ?? 0) + 1;
  queueBalls(w, n, mutualOrigin(w), d, w.time + 1, true);
  ev.push({ type: 'mutualFire', n }, { type: 'launch' });
  // A meter that filled while the reserve was held grants the next reserve now.
  for (const m of w.meters) if (m.type === 'mutual' && m.ready) { m.ready = false; meterFull(w, m, ev); }
  return ev;
}

/** A ball stops colliding and drops straight down (DES-004, DEC-023). */
function startFall(b: Ball): void {
  b.state = 'falling';
  b.vx = 0;
  b.vy = Math.max(0, b.vy);
}

const inPlay = (b: Ball) => b.state === 'flying' || b.state === 'queued' || b.state === 'falling';

/** Recall (REQ-013): balls in flight fall with collisions off; balls not yet launched stay in the launcher. */
export function recall(w: World): void {
  if (w.phase !== 'flying' || !w.canRecall) return;
  for (const b of w.balls) {
    if (b.state === 'queued') b.state = 'returned';
    else if (b.state === 'flying') startFall(b);
  }
  dropTornado(w); // held balls fall too (REQ-079)
  dropFlock(w);
  dropBirds(w);
  endErrands(w);
  if (w.birds) w.called = true;
  w.balls = w.balls.filter(inPlay);
}

// --- Spiders (DES-012): descend, crawl on the top of the blocks, settle into a hole as a web block. ---

/** Something solid-ish occupies (r, c): any grid object, a moving wall, or the side walls. */
function occupied(w: World, r: number, c: number): boolean {
  if (c < 0 || c >= COLS) return true;
  if (r < 0) return true;
  if (r >= VISIBLE_ROWS) return false;
  return getCell(w, r, c) !== null || wallOccupies(w, r, c);
}
/** y of a spider standing in `lane`, on top of the cell below. */
const laneY = (lane: number) => cellY(lane) + CELL + CELL_INSET - SPIDER_R;
const colOf = (x: number) => Math.min(COLS - 1, Math.max(0, Math.floor(x / CELL)));

/** Lane (row above the topmost object) in column c; null if the column is empty. */
function landingLane(w: World, c: number): number | null {
  for (let r = VISIBLE_ROWS - 1; r >= 0; r--) if (occupied(w, r, c)) return r + 1;
  return null;
}

function land(s: Spider, lane: number, ev: GameEvent[]): void {
  const c = colOf(s.x);
  s.state = 'crawling';
  s.lane = lane;
  s.col = c;
  s.y = laneY(lane);
  s.dir = c < COLS / 2 ? 1 : -1;
  ev.push({ type: 'spiderLand', id: s.id });
}

/** Nearest column (left first on ties) with something to land on, or null. */
function nearestLandable(w: World, from: number): number | null {
  for (let d = 0; d < COLS; d++)
    for (const c of [from - d, from + d]) if (c >= 0 && c < COLS && landingLane(w, c) !== null) return c;
  return null;
}

/** Spiders still on their way go back up. */
function spidersLeave(w: World): void {
  for (const s of w.spiders) if (s.state !== 'webbing') { s.state = 'leaving'; s.curl = 0; }
}

function stepSpiders(w: World, ev: GameEvent[]): void {
  for (const s of w.spiders.slice()) {
    if (s.curl > 0) { s.curl -= 1; if (s.state !== 'webbing') continue; }
    if (s.state === 'descending' || s.state === 'seeking') {
      const c = colOf(s.x);
      if (landingLane(w, c) === null || s.state === 'seeking') {
        // Nothing to land on here: slide along the top to the nearest column that has something.
        const target = nearestLandable(w, c);
        if (target === null) { s.state = 'leaving'; continue; }
        const cx = cellX(target) + CELL / 2, sp = SPIDER_SPEED * DT;
        s.state = 'seeking';
        s.col = target;
        s.x = Math.abs(cx - s.x) <= sp ? cx : s.x + (cx > s.x ? sp : -sp);
        if (s.x === cx) s.state = 'descending';
        continue;
      }
      const lane = landingLane(w, c)!;
      if (lane >= VISIBLE_ROWS) continue; // blocks fill the top row: wait for room
      const targetY = laneY(lane);
      s.y = Math.min(targetY, s.y + SPIDER_SPEED * DT);
      if (s.y >= targetY) land(s, lane, ev);
    } else if (s.state === 'crawling') {
      const c = colOf(s.x);
      if (occupied(w, s.lane, c)) {
        // Something grew where it stands: climb on top of it.
        const lane = landingLane(w, c);
        if (lane !== null && lane < VISIBLE_ROWS) land(s, lane, ev);
        continue;
      }
      if (!occupied(w, s.lane - 1, c)) { s.state = 'settling'; s.col = c; continue; } // a hole under it
      const nx = s.x + s.dir * SPIDER_CRAWL_SPEED * SPIDER_TYPES[s.type].crawl * DT;
      const lc = Math.floor((nx + s.dir * SPIDER_R) / CELL);
      if (lc !== c) {
        if (lc < 0 || lc >= COLS || occupied(w, s.lane, lc)) { s.dir = s.dir === 1 ? -1 : 1; continue; } // side wall or taller block
        if (!occupied(w, s.lane - 1, lc)) { s.state = 'settling'; s.col = lc; continue; } // the edge of its blocks
      }
      s.x = nx;
    } else if (s.state === 'settling') {
      const r = s.lane - 1, c = s.col;
      if (occupied(w, r, c)) { s.state = 'crawling'; s.y = laneY(s.lane); continue; } // the hole filled up
      const cx = cellX(c) + CELL / 2, step = 2 * SPIDER_CRAWL_SPEED * SPIDER_TYPES[s.type].crawl * DT;
      if (s.x !== cx) { s.x = Math.abs(cx - s.x) <= step ? cx : s.x + (cx > s.x ? step : -step); continue; }
      const cy = cellY(r) + CELL / 2;
      s.y = Math.min(cy, s.y + SPIDER_SPEED * DT);
      if (s.y >= cy) makeWeb(w, s, r, c, ev);
    } else if (s.state === 'leaving') {
      s.y -= SPIDER_SPEED * DT;
      if (s.y < -SPIDER_R) w.spiders = w.spiders.filter((x) => x !== s);
    }
  }
}

/** The spider becomes a web block in the hole (REQ-018). */
function makeWeb(w: World, s: Spider, r: number, c: number, ev: GameEvent[]): void {
  const id = newId(w);
  w.grid[r][c] = { t: 'block', id: newId(w), kind: 'web', hp: s.webHp, maxHp: s.webHp, hidesSpinner: false, webId: id, frozen: 0, burn: 0 };
  w.webs.push({ id, hp: s.webHp, maxHp: s.webHp, capture: s.capture, balls: [], spiderId: s.id });
  s.state = 'webbing';
  s.webId = id;
  s.col = c;
  ev.push({ type: 'web', webId: id });
}

/** After rows advance: spiders on the blocks ride down with them; webbed spiders sit in their web block. */
function syncSpiders(w: World, advanced: boolean): void {
  for (const s of w.spiders) {
    if (advanced && (s.state === 'crawling' || s.state === 'settling')) {
      s.lane -= 1;
      s.y += CELL;
    }
    if (s.state !== 'webbing') continue;
    forEachCell(w, (cell, r, c) => {
      if (cell.t === 'block' && cell.kind === 'web' && cell.webId === s.webId) {
        s.col = c;
        s.x = cellX(c) + CELL / 2;
        s.y = cellY(r) + CELL / 2;
      }
    });
  }
  w.spiders = w.spiders.filter((s) => s.state !== 'crawling' && s.state !== 'settling' || s.lane >= 1);
}

/** Moving walls slide back and forth while balls are in flight (DES-018, REQ-029). */
function stepWalls(w: World): void {
  // Creeping walls step after the others, the one that has crept least first, so when two want the
  // same cells the one still nearest its start (still sealing its chamber) gets them (REQ-066).
  const creeping = (m: MovingWall) => m.axis === 'creep' || m.axis === 'creepX';
  const order = [...w.walls.filter((m) => !creeping(m)), ...w.walls.filter(creeping).sort((a, b) => (a.crept ?? 0) - (b.crept ?? 0))];
  const emags = emagsOf(w);
  for (const m of order) {
    // An electromagnet overrides the wall's own motion while it is on (REQ-095).
    const pull = emags.length ? emagPull(m, emags) : 0;
    if (!pull) { stepWall(w, m); continue; }
    const { dir, speed } = m;
    m.dir = pull;
    m.speed = Math.max(speed, EMAG_SPEED);
    stepWall(w, m);
    m.dir = dir;
    m.speed = speed;
  }
}

/** Speed of a wall pulled by an electromagnet (REQ-095): 5 cells/s. */
const EMAG_SPEED = 5 * CELL;
function emagsOf(w: World): { r: number; c: number }[] {
  const out: { r: number; c: number }[] = [];
  for (let r = 0; r < VISIBLE_ROWS; r++) for (let c = 0; c < COLS; c++) { const x = w.grid[r][c]; if (x?.t === 'emag' && !x.off) out.push({ r, c }); }
  return out;
}
/** Which way the nearest electromagnet in line with the wall's travel pulls it; 0 if none is. */
function emagPull(m: MovingWall, emags: { r: number; c: number }[]): 1 | -1 | 0 {
  const q = wallRect(m), across = m.axis === 'h' || m.axis === 'creepX';
  let best = Infinity, pull: 1 | -1 | 0 = 0;
  for (const e of emags) {
    const x = cellX(e.c) + CELL / 2, y = cellY(e.r) + CELL / 2;
    if (across ? y < q.y0 || y > q.y1 : x < q.x0 || x > q.x1) continue;
    const d = across ? x - (q.x0 + q.x1) / 2 : (q.y0 + q.y1) / 2 - y; // right or up is positive, like `dir`
    if (Math.abs(d) < best) { best = Math.abs(d); pull = d > 0 ? 1 : -1; }
  }
  return pull;
}

function stepWall(w: World, m: MovingWall): void {
    if (m.speed <= 0 || m.max <= m.min) return;
    if (m.axis === 'v') return stepVWall(w, m);
    if (m.axis === 'creep') return stepCreep(w, m);
    if (m.axis === 'creepX') return stepCreepX(w, m);
    const lo = cellX(m.min), hi = cellX(m.max);
    let nx = m.x + m.dir * m.speed * DT;
    if (nx <= lo) nx = lo;
    if (nx >= hi) nx = hi;
    const c0 = Math.floor(nx / CELL), c1 = Math.ceil((nx + m.len * CELL) / CELL) - 1;
    let blocked = false;
    for (let c = c0; c <= c1; c++) if (getCell(w, m.row, c) || paddleAt(w, m.row, c)) blocked = true;
    if (blocked) { m.dir = m.dir === 1 ? -1 : 1; return; }
    m.x = nx;
    if (nx === lo || nx === hi) m.dir = nx === lo ? 1 : -1;
}

/**
 * Push the stack of objects at (r, c) and above up one cell, if the cell above the stack is free of
 * objects, walls, and balls, and inside the visible grid (DES-019, DEC-017, REQ-050).
 */
function push(w: World, p: PushReq, ev: GameEvent[]): void {
  const { c } = p;
  let r0 = p.r;
  if (!blockWithId(w, r0, c, p.id) && getCell(w, r0, c)?.id !== p.id) r0 += 1; // the hit broke the block: push what was above it
  if (!getCell(w, r0, c)) return;
  let r1 = r0;
  while (r1 + 1 < w.grid.length && getCell(w, r1 + 1, c)) r1++;
  // A web in the stack with something solid right above it stays put: the blocks under it press into its cell
  // and crush its spider, and its balls fly out of the cell the column left (REQ-127). A web on top with room
  // above rides up like any block.
  for (let k = r0 + 1; k <= r1; k++) {
    const cell = getCell(w, k, c);
    if (cell?.t !== 'block' || cell.kind !== 'web') continue;
    if (k === r1 && r1 + 1 < VISIBLE_ROWS && !wallOccupies(w, r1 + 1, c)) break;
    const web = w.webs.find((x) => x.id === cell.webId);
    if (!web) break;
    new Rules(w, ev).breakWeb(web, { out: { r: r0, c } });
    for (let r = k - 1; r >= r0; r--) w.grid[r + 1][c] = w.grid[r][c];
    w.grid[r0][c] = null;
    syncSpiders(w, false);
    ev.push({ type: 'push', c, r0, r1: k - 1 });
    return;
  }
  const t = r1 + 1;
  if (t >= VISIBLE_ROWS || wallOccupies(w, t, c)) return;
  const x0 = cellX(c), y0 = cellY(t);
  for (const b of w.balls) {
    if (b.state !== 'flying' || !onActive(w, b)) continue;
    const nx = Math.max(x0, Math.min(b.x, x0 + CELL)), ny = Math.max(y0, Math.min(b.y, y0 + CELL));
    if (sq(b.x - nx) + sq(b.y - ny) < b.r * b.r) return;
  }
  for (let r = r1; r >= r0; r--) w.grid[r + 1][c] = w.grid[r][c];
  w.grid[r0][c] = null;
  // Spiders standing on top of the stack ride up with it; webbed ones follow their block. One pressed into
  // something solid (or the ceiling) is crushed and falls, which pays like any spider knocked down (REQ-127).
  for (const s of [...w.spiders])
    if ((s.state === 'crawling' || s.state === 'settling') && s.lane === t && colOf(s.x) === c) {
      const up = t + 1;
      if (up >= VISIBLE_ROWS || getCell(w, up, c) || wallOccupies(w, up, c)) {
        w.spiders = w.spiders.filter((x) => x !== s);
        ev.push({ type: 'spiderFall', x: s.x, y: s.y, spider: s.type, pays: true, crushed: true });
      } else { s.lane += 1; s.y -= CELL; }
    }
  syncSpiders(w, false);
  ev.push({ type: 'push', c, r0, r1 });
}

/** A vertical wall slides up (dir +1) and down its column between its bottom-row range (REQ-049). */
function stepVWall(w: World, m: MovingWall): void {
  const top = vWallTop(m.max, m.len), bottom = vWallTop(m.min, m.len); // smallest and largest y
  let ny = m.y - m.dir * m.speed * DT;
  if (ny <= top) ny = top;
  if (ny >= bottom) ny = bottom;
  // Rows the wall would cover (row r spans y ∈ [cellY(r), cellY(r) + CELL)).
  const rTop = VISIBLE_ROWS - 1 - Math.floor(ny / CELL), rBot = VISIBLE_ROWS - 1 - (Math.ceil((ny + m.len * CELL) / CELL) - 1);
  let blocked = false;
  for (let r = rBot; r <= rTop; r++) if (getCell(w, r, m.col)) blocked = true;
  if (blocked) { m.dir = m.dir === 1 ? -1 : 1; return; }
  m.y = ny;
  m.row = rBot;
  if (ny === top || ny === bottom) m.dir = ny === top ? -1 : 1;
}

/**
 * A creeping wall (REQ-062, DES-025) moves one row at a time in its direction while the row ahead is
 * free of objects and of balls, stopping at the first row with an object in it; it never enters row 0
 * or leaves the visible rows. A ball in the row ahead pauses it, so it can't trap one.
 */
function stepCreep(w: World, m: MovingWall): void {
  if (m.speed <= 0) return;
  const top = cellY(VISIBLE_ROWS - 1), bottom = cellY(1); // its y range (rows 19..1)
  const aligned = Math.abs(m.y - Math.round(m.y / CELL) * CELL) < 1e-6;
  if (aligned) m.y = Math.round(m.y / CELL) * CELL;
  // The row it is moving into (or would move into next, when aligned).
  const fromRow = VISIBLE_ROWS - 1 - Math.floor((m.y + (m.dir === 1 ? CELL - 1e-6 : 0)) / CELL);
  const ahead = aligned ? fromRow + m.dir : (m.dir === 1 ? VISIBLE_ROWS - 1 - Math.floor(m.y / CELL) : VISIBLE_ROWS - 1 - Math.floor((m.y + CELL) / CELL));
  const yGoal = cellY(ahead);
  if (aligned && (yGoal < top || yGoal > bottom)) return;
  let full = otherWallIn(w, m, cellX(m.col), cellY(ahead), cellX(m.col + m.len), cellY(ahead) + CELL);
  for (let c = m.col; c < m.col + m.len; c++) if (getCell(w, ahead, c)) full = true;
  if (full && aligned) return; // touching something: wait until it is gone
  // A ball anywhere in the row ahead (across the wall's width) pauses it.
  const x0 = cellX(m.col), x1 = x0 + m.len * CELL, y0 = cellY(ahead), y1 = y0 + CELL;
  for (const b of w.balls) {
    if (b.state !== 'flying' || !onActive(w, b)) continue;
    if (b.x + b.r > x0 && b.x - b.r < x1 && b.y + b.r > y0 && b.y - b.r < y1) return;
  }
  const y0m = m.y;
  if (full) {
    // Something appeared in the row it was entering (a spread block, a web): back off to the row it left.
    const back = cellY(ahead - m.dir);
    m.y = m.dir === 1 ? Math.min(back, m.y + m.speed * DT) : Math.max(back, m.y - m.speed * DT);
  } else {
    m.y = m.dir === 1 ? Math.max(yGoal, m.y - m.speed * DT) : Math.min(yGoal, m.y + m.speed * DT);
  }
  m.crept = (m.crept ?? 0) + (m.y - y0m) * -m.dir;
  m.row = VISIBLE_ROWS - 1 - Math.floor((m.y + CELL - 1e-6) / CELL);
}

/** Whether a wall other than m covers any of the box (x0, y0)–(x1, y1); touching edges don't count (REQ-066). */
function otherWallIn(w: World, m: MovingWall, x0: number, y0: number, x1: number, y1: number): boolean {
  const e = 1e-6;
  if (w.paddles?.some((p) => paddleCells(p).some(([r, c]) => cellX(c) < x1 - e && cellX(c) + CELL > x0 + e && cellY(r) < y1 - e && cellY(r) + CELL > y0 + e))) return true;
  return w.walls.some((o) => {
    if (o === m) return false;
    const r = wallRect(o);
    return r.x0 < x1 - e && r.x1 > x0 + e && r.y0 < y1 - e && r.y1 > y0 + e;
  });
}

/**
 * A sideways creeping wall (REQ-066): the same rules as stepCreep, turned on its side. It moves one
 * column at a time into a column that is empty across its height, and waits for any ball there.
 */
function stepCreepX(w: World, m: MovingWall): void {
  if (m.speed <= 0) return;
  const aligned = Math.abs(m.x - Math.round(m.x / CELL) * CELL) < 1e-6;
  if (aligned) m.x = Math.round(m.x / CELL) * CELL;
  const e = 1e-9;
  const ahead = m.dir === 1 ? Math.floor(m.x / CELL + e) + 1 : Math.ceil(m.x / CELL - e) - 1;
  if (ahead < 0 || ahead >= COLS) return;
  let full = otherWallIn(w, m, cellX(ahead), m.y, cellX(ahead) + CELL, m.y + m.len * CELL);
  for (let r = m.row; r < m.row + m.len; r++) if (getCell(w, r, ahead)) full = true;
  if (full && aligned) return;
  const x0 = cellX(ahead), x1 = x0 + CELL, y0 = m.y, y1 = m.y + m.len * CELL;
  for (const b of w.balls) {
    if (b.state !== 'flying' || !onActive(w, b)) continue;
    if (b.x + b.r > x0 && b.x - b.r < x1 && b.y + b.r > y0 && b.y - b.r < y1) return;
  }
  const goal = full ? cellX(ahead - m.dir) : cellX(ahead);
  const x0m = m.x;
  m.x = m.x < goal ? Math.min(goal, m.x + m.speed * DT) : Math.max(goal, m.x - m.speed * DT);
  m.crept = (m.crept ?? 0) + (m.x - x0m) * m.dir;
  m.col = Math.round(m.x / CELL);
}

/** After rows advance: walls move down one row with the grid (DES-018). */
function advanceWalls(w: World): void {
  for (const m of w.walls) {
    if (m.axis === 'h') { m.row -= 1; continue; }
    if (m.axis === 'creep' || m.axis === 'creepX') { m.row -= 1; m.y += CELL; continue; }
    m.min -= 1; m.max -= 1; m.row -= 1; m.y += CELL;
    if (m.min < 1) { m.min = 1; m.y = Math.min(m.y, vWallTop(1, m.len)); m.row = Math.max(m.row, 1); }
  }
  // A vertical wall held up at row 1 could now overlap objects that moved down into it: it is removed.
  const overlaps = (m: MovingWall) => {
    const rTop = VISIBLE_ROWS - 1 - Math.floor(m.y / CELL), rBot = VISIBLE_ROWS - 1 - (Math.ceil((m.y + m.len * CELL) / CELL) - 1);
    for (let r = rBot; r <= rTop; r++) if (getCell(w, r, m.col)) return true;
    return false;
  };
  w.walls = w.walls.filter((m) => (m.axis === 'h' ? m.row > 0 : m.axis === 'creep' ? m.y + CELL <= cellY(0) + 1e-6 : m.axis === 'creepX' ? m.row >= 1 : m.max >= 1 && !overlaps(m)));
}

/** Advance the simulation by one fixed step. Only does work while balls are in flight. */
export function step(w: World): GameEvent[] {
  const ev: GameEvent[] = [];
  if (w.phase !== 'flying') return ev;
  w.time += 1;
  const spawned: Ball[] = [];
  const rules = new Rules(w, ev, spawned);
  for (const pl of planesOf(w)) onPlane(w, pl, () => stepWalls(w));
  eachPlane(w, () => stepPaddles(w));
  const pushes: PushReq[] = [];
  const h = gameHandler(w, rules, ev, spawned, pushes);

  for (const b of w.balls) if (b.state === 'queued' && b.fireAt <= w.time) b.state = 'flying';
  // After the last block breaks, balls slow evenly to a halt, then fall (REQ-010).
  const halt = w.haltAt === null ? 1 : Math.max(0, 1 - (w.time - w.haltAt) / HALT_STEPS);
  const wells = wellsOf(w);
  const backWells = w.back ? onPlane(w, 1, () => wellsOf(w)) : [];
  const front = frontPlane(w);

  for (const b of w.balls) {
    if (b.state === 'falling') {
      b.vy = Math.min(FALL_MAX, b.vy + FALL_G * DT);
      b.y += b.vy * DT;
      if (b.y >= LAUNCH_Y - b.r) ballHome(w, b, ev);
      continue;
    }
    if (b.state !== 'flying') continue;
    if (halt === 0) { startFall(b); continue; }
    b.idle = (b.idle ?? 0) + 1;
    // A ball trapped where it can do nothing (an emptied room, a loop) calls the tornado, or drops home
    // if there is nowhere to take it (REQ-079).
    // Not once the last block is gone: the balls are halting anyway (REQ-010).
    if (w.haltAt === null && b.idle >= trapSteps(w) && (b.idleHits ?? 0) >= TRAP_HITS && !summonTornado(w, b, ev)) {
      startFall(b); ev.push({ type: 'freed', x: b.x, y: b.y }); continue;
    }
    // A boosted or accelerated ball moves in sub-steps so none exceeds the ball radius (DEC-019).
    const speed = b.boost * b.accel;
    const subs = Math.ceil(speed);
    for (let i = 0; i < subs && b.state === 'flying'; i++) {
      // Two planes: a ball plays against its own plane (REQ-067, DES-030).
      const pl = b.plane ?? 0;
      const n0 = ev.length;
      const alive = onPlane(w, pl, () => {
        const ws = pl ? backWells : wells;
        if (ws.length) bendByWells(b, ws, halt / subs);
        if (b.mad.includes('magnet')) homeIn(w, b, halt / subs);
        else if (b.homing) homeThrown(w, b, halt / subs);
        if (!stepBall(w, b, h, (speed * halt) / subs)) return false;
        if (b.portalLock !== null) {
          const p = findPortal(w, b.portalLock);
          const dx = b.x - (p?.x ?? 0), dy = b.y - (p?.y ?? 0), lim = PORTAL_R + b.r;
          // A channel's lock lets go once the ball's center has left its cell (REQ-104).
          if (!p || (p.channel ? Math.abs(dx) >= CELL / 2 || Math.abs(dy) >= CELL / 2 : dx * dx + dy * dy > lim * lim)) b.portalLock = null;
        }
        return true;
      });
      // Events on the plane drawn behind show only as breaks there (fx); the flip itself is shown in front.
      if (pl !== front) for (let k = n0; k < ev.length; k++) if (ev[k].type !== 'planeFlip') ev[k].plane = 1;
      if (!alive) break;
      if (b.tunnelLock != null && !b.tunnelHit) {
        const tr = Math.floor(b.tunnelLock / COLS), tc = b.tunnelLock % COLS;
        const dx = b.x - (cellX(tc) + CELL / 2), dy = b.y - (cellY(tr) + CELL / 2), lim = TUNNEL_R + b.r;
        if (dx * dx + dy * dy > lim * lim) b.tunnelLock = null;
      }
      if (b.tunnelHit) {
        b.tunnelHit = false;
        const tr = Math.floor(b.tunnelLock! / COLS), tc = b.tunnelLock! % COLS;
        b.plane = b.plane ? 0 : 1;
        onPlane(w, b.plane, () => letPassOut(w, b));
        ev.push({ type: 'tunnel', to: b.plane, r: tr, c: tc });
      }
      if (b.y >= LAUNCH_Y - b.r && b.vy > 0) ballHome(w, b, ev);
    }
    if (b.meteor > 0) b.meteor -= 1; // Meteor lasts the ball's first 240 flying steps
  }
  if (spawned.length) w.balls.push(...spawned);
  if (halt === 0) { dropTornado(w); dropFlock(w); dropBirds(w); }
  stepTornado(w, ev);
  stepFlock(w, ev);
  if (w.birds && halt > 0) stepBirds(w, ev);
  if (w.timing) timersBack(w, ev);
  if (halt === 0) for (const b of w.balls) if (b.state === 'flying') startFall(b);
  w.balls = w.balls.filter(inPlay);
  for (const p of pushes) onPlaneTagged(w, p.plane, ev, () => push(w, p, ev));

  if (w.heating) {
    let warm = false;
    for (const pl of planesOf(w)) onPlaneTagged(w, pl, ev, () => { warm = heatSteel(w, ev) || warm; });
    if (!warm) delete w.heating;
  }
  // Burning blocks lose 1 HP per second of game time (REQ-044).
  for (const pl of planesOf(w)) onPlane(w, pl, () => {
    const n0 = ev.length;
    forEachCell(w, (cell, r, c) => {
      if (cell.t !== 'block' || cell.burn <= 0) return;
      cell.burn -= 1;
      if (cell.burn % BURN_TICK === 0) rules.damage(r, c, 1, 'burn', cell.id);
      if (w.fuses) for (const [nr, nc] of [[r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]]) rules.lightFuse(nr, nc); // a burning block lights a fuse line beside it (REQ-124)
    });
    if (w.fuses) rules.burnFuses();
    rules.drain();
    if (pl !== frontPlane(w)) for (let k = n0; k < ev.length; k++) ev[k].plane = 1;
  });
  for (const pl of planesOf(w)) onPlaneTagged(w, pl, ev, () => stepSpiders(w, ev));
  for (const pl of planesOf(w)) onPlane(w, pl, () => forEachCell(w, (cell) => {
    if (cell.t === 'spinner' && cell.spin > 0) {
      cell.angle += cell.spin * 0.35;
      const next = cell.spin - 1 / SPINNER_DECAY_STEPS;
      cell.spin = next < 0.5 / SPINNER_DECAY_STEPS ? 0 : next;
    }
  }));
  if (w.time - w.shotStart >= RECALL_AFTER_STEPS) w.canRecall = true;
  if (w.back && !w.allClear) {
    // One board clear while the other still has blocks: announce it once (REQ-067).
    for (const board of ['A', 'B'] as const) {
      if (w.boardsClear?.includes(board) || boardBreakables(w, board) > 0) continue;
      const rows = board === 'A' ? w.level.rows : w.level.back ?? [];
      if (!rows.flat().some((t) => t.t === 'block' && t.kind !== 'steel' && !t.steel && t.kind !== 'gem')) continue; // never had blocks
      if (boardBreakables(w, board === 'A' ? 'B' : 'A') === 0) continue; // both: only Success!
      (w.boardsClear ??= []).push(board);
      onPlane(w, board === 'A' ? 0 : 1, () => spidersLeave(w)); // a new web would undo it (REQ-144)
      ev.push({ type: 'boardClear', board, front: (board === 'B') === !!w.flipped });
    }
  }
  if (!w.allClear && breakableCount(w) === 0) {
    // Nothing left to break: say so and offer Recall at once (REQ-010, REQ-013).
    w.allClear = true;
    w.canRecall = true;
    w.haltAt = w.time;
    for (const b of w.balls) if (b.state === 'queued') b.state = 'returned';
    w.balls = w.balls.filter(inPlay);
    // Spiders still on their way leave: a new web block would keep the level from clearing.
    eachPlane(w, () => spidersLeave(w));
    ev.push({ type: 'allClear', ...(w.mutual.firedThisShot && stars(w.shotsUsed, w.level.stars) === 3 ? { mutual: true as const } : {}), ...(w.shot === 1 ? { oneShot: true as const } : {}) });
  }
  if (w.balls.length === 0 && !w.tornado && !w.flock && !w.birds?.some((d) => d.ball) && !birdsBusy(w)) resolve(w, ev);
  return ev;
}

/** A ball crosses the launch line: it is back, and the first one sets the next launch point. */
function ballHome(w: World, b: Ball, ev: GameEvent[]): void {
  b.state = 'returned';
  if (w.firstReturnX === null) w.firstReturnX = clampX(b.x);
  ev.push({ type: 'return', x: b.x });
}

function findPortal(w: World, id: number): { x: number; y: number; channel: boolean } | null {
  for (let r = 0; r < w.grid.length; r++)
    for (let c = 0; c < COLS; c++) {
      const cell = w.grid[r][c];
      if (cell && cell.id === id) return { x: cellX(c) + CELL / 2, y: cellY(r) + CELL / 2, channel: cell.t === 'channel' };
    }
  return null;
}

/** End-of-shot resolution (DES-005 "resolving"). */
function resolve(w: World, ev: GameEvent[]): void {
  endErrands(w);
  if (w.timing) timersBack(w, ev, true);
  eachPlane(w, () => settlePaddles(w));
  for (const pl of planesOf(w)) onPlane(w, pl, () => forEachCell(w, (cell, r, c) => {
    if (cell.t === 'laser' && cell.touched) w.grid[r][c] = null;
    if (cell.t === 'spinner') cell.spin = 0;
  }));
  w.madness = [];
  if (w.firstReturnX !== null) w.launcherX = w.firstReturnX;
  // Remaining burn damage is dealt now (DEC-011); frozen blocks have one shot less to thaw (REQ-030).
  for (const pl of planesOf(w)) onPlane(w, pl, () => {
    const rules = new Rules(w, ev), n0 = ev.length;
    if (w.fuses) rules.burnFuses(true); // a lit fuse line burns through at once (REQ-124)
    forEachCell(w, (cell, r, c) => {
      if (cell.t !== 'block' || cell.burn <= 0) return;
      const n = Math.ceil(cell.burn / BURN_TICK);
      cell.burn = 0;
      rules.damage(r, c, n, 'burn', cell.id);
    });
    rules.drain();
    if (pl !== frontPlane(w)) for (let k = n0; k < ev.length; k++) ev[k].plane = 1;
    forEachCell(w, (cell) => {
      if (cell.t !== 'block') return;
      if (cell.frozen > 0) cell.frozen--;
      if (cell.heat !== undefined) { delete cell.heat; delete cell.heatPool; delete cell.warmAt; } // steel cools between shots
    });
  });
  delete w.heating;

  if (breakableCount(w) === 0) {
    w.phase = 'cleared';
    ev.push({ type: 'clear' });
    return;
  }

  for (const pl of planesOf(w)) onPlaneTagged(w, pl, ev, () => new Rules(w, ev).growVines()); // REQ-026

  // Both planes advance; either one reaching the red line ends the level (REQ-067, DEC-034).
  let failed = false;
  // Switches in the bottom row stay there (REQ-065): out of the grid while the rows come down, then back in.
  const parkedTwins = takeTwins(w);
  const parked = planesOf(w).map((pl) => onPlane(w, pl, () => takeSwitches(w)));
  for (const pl of planesOf(w)) onPlane(w, pl, () => {
    w.grid.shift();
    w.grid.push(emptyRow());
    advanceWalls(w);
  });
  if (w.hexOdd !== undefined) w.hexOdd = w.hexOdd ? 0 : 1; // each row keeps its shift
  eachPlane(w, () => advancePaddles(w));
  ev.push({ type: 'advance' });
  for (const pl of planesOf(w)) onPlaneTagged(w, pl, ev, () => wrapPortals(w, ev));
  wrapTwins(w);
  const arrivedTwins = takeTwins(w);
  const late: [number, Switch][][] = [];
  // The top row refills with the level's fixed objects (REQ-092).
  for (const pl of planesOf(w)) onPlane(w, pl, () => (pl ? w.level.refillBack : w.level.refill)?.forEach((t, c) => { if (!w.grid[TOP][c] && !wallOccupies(w, TOP, c)) w.grid[TOP][c] = tokenToCell(w, t); }));
  planesOf(w).forEach((pl, i) => onPlane(w, pl, () => {
    const arrived = takeSwitches(w);
    for (let c = 0; c < COLS; c++) {
      const cell = w.grid[0][c];
      if (cell && !isBreakable(cell) && !servesFilter(w, c)) {
        if ((cell as { kind?: string }).kind === 'gem') ev.push({ type: 'gemLost', r: 0, c }); // missed, never a failure (REQ-074)
        w.grid[0][c] = null;
      }
    }
    if (w.grid[0].some((cell) => isBreakable(cell))) failed = true;
    for (const [c, sw] of parked[i]) { sw.parked = true; parkSwitch(w, c, sw); }
    late.push(arrived);
  }));
  // Those already there keep their cells; then the plane switches that arrive, which need a column free on both boards; then the rest.
  for (const [c, pair] of parkedTwins) { for (const sw of pair) sw.parked = true; parkTwins(w, c, pair); }
  for (const [c, pair] of arrivedTwins) { const to = parkTwins(w, c, pair); if (to !== undefined) ev.push({ type: 'switchStay', id: pair[0].id, c: to }); }
  planesOf(w).forEach((pl, i) => onPlane(w, pl, () => {
    for (const [c, sw] of late[i]) { const to = parkSwitch(w, c, sw); if (to !== undefined) ev.push({ type: 'switchStay', id: sw.id, c: to }); }
  }));
  eachPlane(w, () => syncSpiders(w, true));
  settleCages(w);

  if (failed) {
    w.phase = 'failed';
    ev.push({ type: 'fail' });
    return;
  }
  w.shot += 1;
  w.canRecall = false;
  w.phase = 'aiming';
  spawnSpiders(w, ev);
}

/**
 * Steel heating (REQ-068, DES-031): steel warmed lately (`warmSteel`) heats up, no faster than a melt
 * in MELT_MIN_STEPS and no slower than one in MELT_MAX_STEPS; other steel cools. Steel that reaches
 * full heat melts into a weak slag block, and every ball counts that as progress. Returns whether any
 * steel is still warm.
 */
function heatSteel(w: World, ev: GameEvent[]): boolean {
  let warm = false;
  forEachCell(w, (cell, r, c) => {
    if (cell.t !== 'block' || cell.kind !== 'steel' || cell.heat === undefined) return;
    warm = true;
    if (w.time - (cell.warmAt ?? -Infinity) <= WARM_STEPS) {
      const take = Math.min(cell.heatPool ?? 0, 1 / MELT_MIN_STEPS);
      cell.heatPool = (cell.heatPool ?? 0) - take;
      cell.heat += Math.max(take, 1 / MELT_MAX_STEPS);
    } else {
      cell.heatPool = 0;
      cell.heat -= 1 / COOL_STEPS;
      if (cell.heat <= 0) { delete cell.heat; delete cell.heatPool; delete cell.warmAt; return; }
    }
    if (cell.heat < 1) return;
    const id = newId(w);
    const slag: Block = { t: 'block', id, kind: 'std', hp: SLAG_HP, maxHp: SLAG_HP, hidesSpinner: false, webId: null, frozen: 0, burn: 0, slag: true };
    const host = w.grid[r][c] as Block, rest = host === cell ? cell.other : host;
    if (rest) { delete rest.other; slag.slope = cell.slope; slag.other = rest; } // half of a shared cell melts to half a block of slag (REQ-141)
    w.grid[r][c] = slag;
    ev.push({ type: 'melt', id, r, c });
    for (const b of w.balls) progress(b);
  });
  return warm;
}

/** The planes of the level: [0], or [0, 1] with a back plane. */
const planesOf = (w: World): (0 | 1)[] => (w.back ? [0, 1] : [0]);
const eachPlane = (w: World, fn: () => void): void => { for (const pl of planesOf(w)) onPlane(w, pl, fn); };

const TOP = VISIBLE_ROWS - 1;
/** The free column in the top row nearest to c, if any; `free` decides what counts as free. */
function nearestFree(c: number, free: (cc: number) => boolean): number | undefined {
  for (let d = 0; d < COLS; d++) {
    const to = [c - d, c + d].find((cc) => cc >= 0 && cc < COLS && free(cc));
    if (to !== undefined) return to;
  }
  return undefined;
}

/**
 * Portals (REQ-028) reaching the bottom row wrap to the top visible row, so that a pair keeps working. Tunnels
 * wrap with their twins (wrapTwins); switches stay in the bottom row (parkSwitch, parkTwins).
 */
function wrapPortals(w: World, ev: GameEvent[]): void {
  for (let c = 0; c < COLS; c++) {
    const cell = w.grid[0][c];
    const beacon = cell?.t === 'block' && !!cell.beacon; // a beacon comes back at the top too (REQ-134)
    if (!cell || (cell.t !== 'portal' && !beacon)) continue;
    w.grid[0][c] = null;
    const to = nearestFree(c, (cc) => !w.grid[TOP][cc] && !wallOccupies(w, TOP, cc));
    if (to === undefined) continue;
    w.grid[TOP][to] = cell;
    ev.push({ type: cell.t === 'portal' ? 'portalWrap' : 'beaconWrap', id: cell.id, c: to });
  }
}

/** Does the polarity gate in the bottom row at column c touch a filter of its own side in the row above? Then it stays one more shot (REQ-093). */
function servesFilter(w: World, c: number): boolean {
  const cell = w.grid[0][c];
  return cell?.t === 'pickup' && !!cell.pole && [c - 1, c, c + 1].some((k) => { const up = w.grid[1][k]; return up?.t === 'door' && up.pole === cell.pole; });
}
/** Take the switches (plane switches go in pairs: takeTwins) out of the bottom row, with their columns. */
function takeSwitches(w: World): [number, Switch][] {
  const out: [number, Switch][] = [];
  w.grid[0].forEach((cell, c) => { if (cell?.t === 'switch' && cell.ch !== PLANE_CH) { out.push([c, cell]); w.grid[0][c] = null; } });
  return out;
}
/** Is anything left on either board that channel `ch` works? */
function hasTarget(w: World, ch: string): boolean {
  return [w.grid, w.back?.grid ?? []].some((g) => g.some((row) => row.some((c) => !!c && c.t !== 'switch' && (('ch' in c && c.ch === ch) || (c.t === 'door' && c.and === ch) || (c.t === 'block' && c.lamp === ch)))))
    || [...w.walls, ...(w.back?.walls ?? [])].some((m) => m.ch === ch) || [...(w.paddles ?? []), ...(w.back?.paddles ?? [])].some((p) => p.ch === ch);
}
/**
 * A switch that rides into the bottom row stays there, in its column or the nearest free one, for as long as anything it
 * works is on a board (REQ-065). Returns its column.
 */
function parkSwitch(w: World, c: number, sw: Switch): number | undefined {
  if (!hasTarget(w, sw.ch)) return undefined;
  const to = nearestFree(c, (cc) => cc < rowLength(w, 0) && !w.grid[0][cc] && !wallOccupies(w, 0, cc));
  if (to !== undefined) w.grid[0][to] = sw;
  return to;
}

/** Take the plane switches out of the bottom row of both boards, with their columns. */
function takeTwins(w: World): [number, [Switch, Switch]][] {
  const out: [number, [Switch, Switch]][] = [], b = w.back;
  if (b) for (let c = 0; c < COLS; c++) {
    const f = w.grid[0][c], k = b.grid[0][c];
    if (f?.t !== 'switch' || k?.t !== 'switch' || f.ch !== PLANE_CH || k.ch !== PLANE_CH) continue;
    out.push([c, [f, k]]);
    w.grid[0][c] = null; b.grid[0][c] = null;
  }
  return out;
}
/** The column nearest to c that is free in row r of both boards, so that twins stay together. */
const freeOnBoth = (w: World, r: number, c: number): number | undefined =>
  nearestFree(c, (cc) => !w.grid[r][cc] && !w.back!.grid[r][cc] && !wallOccupies(w, r, cc) && !onPlane(w, 1, () => wallOccupies(w, r, cc)));
/** A plane switch stays in the bottom row for the rest of the level, in one column on both boards (REQ-067). Returns its column. */
function parkTwins(w: World, c: number, [f, k]: [Switch, Switch]): number | undefined {
  const to = freeOnBoth(w, 0, c);
  if (to !== undefined) { w.grid[0][to] = f; w.back!.grid[0][to] = k; }
  return to;
}

/** Tunnels reaching the bottom row wrap to the top like portals, to a column free on both planes, so each keeps its twin (REQ-067). */
function wrapTwins(w: World): void {
  const b = w.back;
  if (!b) return;
  for (let c = 0; c < COLS; c++) {
    const f = w.grid[0][c], k = b.grid[0][c];
    if (f?.t !== 'tunnel' || k?.t !== 'tunnel') continue;
    w.grid[0][c] = null; b.grid[0][c] = null;
    const to = freeOnBoth(w, TOP, c);
    if (to !== undefined) { w.grid[TOP][to] = f; b.grid[TOP][to] = k; }
  }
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
