// Birds (REQ-086, DES-047): they fly back and forth above the board during a shot. A ball that touches one
// is caught, carried a moment, and thrown at a block in sight, or else at the way out.
import { PI, dir, sq } from './math';
import { THROW_HOMING_STEPS, fixVelocity, letPassOut, overlaps } from './physics';
import { BALL_R, CELL, COLS, DT, PLANE_CH, VISIBLE_ROWS, W, cellX, cellY, isBreakable, type Ball, type Bird, type GameEvent, type Spider, type World } from './types';
import { hurtSpider, peckSwitch, switchReady, tearWeb } from './rules';
import { trapSteps } from './tornado';
import { findCell, frontPlane, onPlane, wallOccupies } from './world';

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
    const tx = cellX(c) + CELL / 2, ty = cellY(r) + CELL / 2, q = sq(tx - x) + sq(ty - y);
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
  if (d.kind === 'crow') {
    // A crow doesn't aim: any direction at all, with no talon strike and no homing (REQ-110).
    if (!late && overlaps(w, b).length) return false;
    const v = dir(w.rng.next() * 2 * PI);
    b.vx = v.x; b.vy = v.y;
    letGo(w, d, b, late, ev);
    return true;
  }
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
  // What a carried ball gains (REQ-103): a talon strike, a second of homing, and (drawn only) an owl's eye.
  b.talon = true; b.homing = THROW_HOMING_STEPS;
  letGo(w, d, b, late, ev);
  return true;
}

/** The ball leaves the claws the way it is pointed. */
function letGo(w: World, d: Bird, b: Ball, late: boolean, ev: GameEvent[]): void {
  fixVelocity(b);
  b.contacts = []; b.passing = []; b.portalLock = null;
  b.thrown = true;
  if (late) letPassOut(w, b);
  w.balls.push(b);
  delete d.grab;
  d.ball = null;
  d.t = 0;
  ev.push({ type: 'birdRelease', x: b.x, y: b.y });
}

/** Kinds of bird (REQ-110). How far a hawk sees a ball, how fast each kind flies at what it is after, and how long it tries. */
const HUNT_R = 6 * CELL, HUNT_STEPS = 360;
const HUNT_SPEED = { hawk: 13 * CELL, shrike: 8 * CELL, magpie: 7 * CELL };
/** A hawk's reach unless the level gives one; how near a ball startles a dove, and how fast it flees; a magpie's wait at the start of a shot. */
const HAWK_REACH = 0.4 * CELL, SHY_R = 2.5 * CELL, SHY_SPEED = 9 * CELL, MAGPIE_WAIT = 360;

/** Birds pass a ball on at most this many times before it hits a block; then they leave it alone (REQ-110). */
export const MAX_PASSES = 4;
const passable = (b: Ball): boolean => (b.caught ?? 0) <= MAX_PASSES; // the first catch isn't a pass

const near = <T extends { x: number; y: number }>(d: Bird, all: T[], within = Infinity): T | null => {
  let best: T | null = null, bd = within * within;
  for (const o of all) { const q = sq(o.x - d.x) + sq(o.y - d.y); if (q < bd) { bd = q; best = o; } }
  return best;
};
const prey = (w: World, d: Bird): Ball[] => w.balls.filter((o) => o.state === 'flying' && (o.plane ?? 0) === (d.plane ?? 0) && (o.idle ?? 0) < trapSteps(w));

/** Fly straight at a point; true once there. Hunting birds fly over whatever is in the way. */
function flyAt(d: Bird, x: number, y: number, speed: number): boolean {
  const dx = x - d.x, dy = y - d.y, n = Math.sqrt(dx * dx + dy * dy), go = speed * DT;
  if (Math.abs(dx) > CELL / 4) d.dir = dx > 0 ? 1 : -1;
  if (n <= go) { d.x = x; d.y = y; return true; }
  d.x += (dx / n) * go; d.y += (dy / n) * go;
  return false;
}

/** The spiders a shrike can get at: on the blocks, on their way, or in their webs (REQ-112). */
const spidersFor = (w: World): Spider[] => w.spiders.filter((q) => q.y > 0 && q.state !== 'hanging' && q.state !== 'leaving');
/** The switches a magpie can still peck this shot. */
function switchesFor(w: World): { x: number; y: number; r: number; c: number }[] {
  const all: { x: number; y: number; r: number; c: number }[] = [];
  for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++) for (let c = 0; c < COLS; c++) {
    const q = w.grid[r][c];
    if (q?.t === 'switch' && q.ch !== PLANE_CH && switchReady(w, q, 0)) all.push({ x: cellX(c) + CELL / 2, y: cellY(r) + CELL / 2, r, c });
  }
  return all;
}

/** A shot waits for a bird let out of its cage during it (REQ-111), but no longer than this (steps). */
export const ERRAND_STEPS = 12 * 240;
/**
 * Is a bird still on its way to a switch or a spider? Then the shot isn't over, even with every ball home: a bird that got
 * out this shot, and any free magpie, which pecks once every shot however far the rows have carried its switch (REQ-110).
 */
export const birdsBusy = (w: World): boolean => w.haltAt === null && !w.called && !!w.birds?.some((d) => {
  const since = d.out ?? (d.kind === 'magpie' && d.cage === undefined ? w.shotStart : undefined);
  return since !== undefined && w.time - since < ERRAND_STEPS
    && onPlane(w, d.plane, () => (d.kind === 'magpie' ? d.deed !== w.shot && switchesFor(w).length > 0 : d.kind === 'shrike' && spidersFor(w).length > 0));
});
/** The shot is over, or the player called it off: nothing waits for the birds any longer. */
export function endErrands(w: World): void { for (const d of w.birds ?? []) delete d.out; }

/** A caged bird sits in its cage, wherever the rows carry it. Returns false once the cage is open, or gone off the board. */
function sit(w: World, d: Bird): boolean {
  const at = findCell(w, d.cage!);
  if (!at) return false;
  d.x = cellX(at.c) + CELL / 2; d.y = cellY(at.r) + CELL / 2;
  d.y0 = d.y;
  return !(at.cell.t === 'door' && at.cell.open);
}
/** After the rows have moved between shots: caged birds ride along. One whose cage went off the board is free. */
export function settleCages(w: World): void {
  for (const d of w.birds ?? []) if (d.cage !== undefined) onPlane(w, d.plane, () => { if (!findCell(w, d.cage!)) delete d.cage; else sit(w, d); });
}

/** A hawk, shrike, or magpie after its prey. Returns whether it is, so that it isn't flying its lane. */
function hunt(w: World, d: Bird, ev: GameEvent[]): boolean {
  let on = false;
  if (d.t >= REST_STEPS && (d.hunt ?? 0) < HUNT_STEPS) {
    if (d.kind === 'hawk') {
      const b = near(d, prey(w, d).filter(passable), HUNT_R);
      if (b) {
        // It flies to where the ball will be, a little ahead of it.
        const lead = Math.min(0.2, Math.sqrt(sq(b.x - d.x) + sq(b.y - d.y)) / (HUNT_SPEED.hawk + 1500));
        flyAt(d, Math.max(BIRD_R, Math.min(W - BIRD_R, b.x + b.vx * lead)), b.y + b.vy * lead, HUNT_SPEED.hawk);
        on = true;
      }
    } else if (d.kind === 'shrike') {
      // Each shrike picks its own spider while there are enough to go round (REQ-112).
      const all = spidersFor(w).filter((q) => q.curl === 0);
      const s = near(d, all.filter((q) => !w.birds!.some((o) => o !== d && o.mark === q.id))) ?? near(d, all);
      if (s) {
        on = true;
        d.mark = s.id;
        if (flyAt(d, s.x, s.y - BIRD_R, HUNT_SPEED.shrike)) {
          if (s.state === 'webbing') tearWeb(w, s.webId!, Math.floor((cellY(0) + CELL - s.y) / CELL), s.col, ev); // REQ-112
          else hurtSpider(w, s, ev);
          d.t = 0; on = false;
        }
      }
    } else if (d.kind === 'magpie' && d.deed !== w.shot && w.time - w.shotStart >= MAGPIE_WAIT) {
      const s = near(d, switchesFor(w));
      if (s) {
        on = true;
        if (flyAt(d, s.x, s.y - BIRD_R, HUNT_SPEED.magpie)) { peckSwitch(w, s.r, s.c, ev); d.deed = w.shot; d.t = 0; on = false; }
      }
    }
  }
  if (on && d.kind !== 'magpie') d.hunt = (d.hunt ?? 0) + 1; // a switch can't get away, so a magpie keeps at it
  else if (on) d.hunt = 1;
  else if (d.hunt) { if (d.hunt >= HUNT_STEPS) d.t = 0; delete d.hunt; } // it gives up, and rests
  if (!on) delete d.mark;
  return on;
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

/** Back and forth along its lane, with a dive now and then. */
function lane(w: World, d: Bird): void {
  d.x += d.dir * d.speed * DT;
  if (d.kind === 'dove' && !d.ball) {
    // A dove flutters away from any ball that comes near.
    const b = near(d, prey(w, d), SHY_R);
    if (b) {
      const n = Math.sqrt(sq(b.x - d.x) + sq(b.y - d.y)) || 1;
      d.x -= ((b.x - d.x) / n) * SHY_SPEED * DT;
      d.y = Math.max(d.y0 - 2 * CELL, Math.min(d.y0 + Math.max(0, Math.min(2 * CELL, room(w, d.x, d.y0))), d.y - ((b.y - d.y) / n) * SHY_SPEED * DT));
    }
  }
  if (d.x <= BIRD_R) { d.x = BIRD_R; d.dir = 1; }
  if (d.x >= W - BIRD_R) { d.x = W - BIRD_R; d.dir = -1; }
  // A dive: down and back up along a parabola, only as deep as there is room below.
  const k = (w.time + d.phase) % DIVE_EVERY;
  const s = k < DIVE_STEPS ? k / DIVE_STEPS : 0;
  const goal = d.y0 + Math.max(0, Math.min(DIVE_DEPTH * 4 * s * (1 - s), room(w, d.x, d.y0)));
  d.y += Math.max(-CLIMB, Math.min(CLIMB, goal - d.y));
}

function stepBird(w: World, d: Bird, ev: GameEvent[]): void {
  d.t += 1;
  if (d.cage !== undefined) {
    if (sit(w, d)) return;
    const cell = findCell(w, d.cage)?.cell;
    delete d.cage;
    d.out = w.time;
    ev.push({ type: 'uncage', x: d.x, y: d.y, ch: cell?.t === 'door' ? cell.ch : '1', ...(d.kind ? { kind: d.kind } : {}) });
  }
  if (d.trip && stepTrip(w, d, ev)) return;
  const hunting = !!d.kind && !d.ball && hunt(w, d, ev);
  if (!hunting) lane(w, d);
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
  if (d.t < REST_STEPS || d.kind === 'shrike' || d.kind === 'magpie') return; // these two leave balls alone
  if (d.kind === 'dove' && d.deed === w.shot) return; // one ball a shot is enough for a dove
  const reach = d.reach ?? (d.kind === 'hawk' ? HAWK_REACH : 0);
  // A ball trapped for long enough is left for the tornado. With a reach, it snatches the nearest ball that comes close (REQ-109).
  let hit: Ball | undefined, best = Infinity;
  for (const o of w.balls) {
    if (o.state !== 'flying' || (o.plane ?? 0) !== (d.plane ?? 0) || (o.idle ?? 0) >= trapSteps(w) || !passable(o)) continue;
    const q = sq(o.x - d.x) + sq(o.y - d.y);
    if (q >= sq(BIRD_R + o.r + reach)) continue;
    if (!reach) { hit = o; break; }
    if (q < best) { best = q; hit = o; }
  }
  if (!hit) return;
  const got = hit;
  w.balls = w.balls.filter((o) => o !== got);
  d.ball = got;
  got.caught = (got.caught ?? 0) + 1;
  d.t = 0;
  delete d.hunt;
  if (d.kind === 'dove') d.deed = w.shot;
  if (reach) d.grab = { x: got.x - d.x, y: got.y - (d.y + BIRD_R + got.r * 0.5), k: 1 };
  if (workBehind(w) && nearestTunnel(w, d.x, d.y)) d.trip = 'out';
  ev.push({ type: 'birdCatch', x: d.x, y: d.y });
}
