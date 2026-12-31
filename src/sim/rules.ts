// Damage and rules pipeline (DES-006), plus webs (DES-012) and the madness meter (DES-011).
import { PI, T_15DEG, T_40DEG, evenDirs, rotate } from './math';
import { laserLine, neighbors, ring2, rowLength } from './hex';
import { fixVelocity, letPassOut, type Contact, type Handler, type SolidKind, type SolidResult } from './physics';
import {
  BALL_SPEED, CELL, COLS, COMBO_WINDOW_STEPS, meterCap, MAX_EVENTS_PER_STEP, PORTAL_R, VISIBLE_ROWS,
  cellX, cellY,
  type Ball, type Block, type GameEvent, type LaserDir, type MadnessKind, type Meter, type Pole, type Spider, type Switch, type Web, type World, GATE_VEC, isBreakable,
} from './types';
import { blockAt, blockWithId, forEachCell, getCell, makeBall, newId, onPlane, wallOccupies } from './world';
import { ACCEL_HEAVY, ACCEL_MAX, ACCEL_STEP, BALL_R, CHANNEL_VEC, MELT_HITS, METEOR_HEAT, PLANE_CH } from './types';
import { SPARK_STEPS, BURN_STEPS, BURN_TICK, CHARGE_BOOST, CHARGE_FROM_PASS, FROZEN_SHOTS, HEAVY_PIERCE, MADNESS_ORDER, OVERLOAD_MULT, OVERLOAD_PASSES, SPIDER_CURL_STEPS } from './types';

/**
 * Toggle a switch channel (REQ-065, DES-028) on both planes: gates reverse, doors open or close, wells
 * turn on or off, rotating blocks turn 45°, and portal trios change which end the hub leads to. A ball
 * inside a door that closes passes out of it.
 */
export function toggleChannel(w: World, ch: string, ev: GameEvent[]): boolean {
  const ch2 = w.channels ?? (w.channels = {});
  const on = (ch2[ch] = !ch2[ch]);
  const REV = { up: 'down', down: 'up', left: 'right', right: 'left', ne: 'sw', sw: 'ne', nw: 'se', se: 'nw' } as const;
  for (const grid of [w.grid, w.back?.grid ?? []]) for (const row of grid) for (const cell of row) {
    if (cell?.t === 'door' && cell.and) { cell.open = !!ch2[cell.ch] && !!ch2[cell.and]; continue; } // REQ-098
    if (!cell || !('ch' in cell) || cell.ch !== ch) continue;
    if (cell.t === 'gate') cell.dir = REV[cell.dir];
    else if (cell.t === 'door') cell.open = !cell.open; // a bird that has left a cage stays out when it shuts (REQ-111)
    else if (cell.t === 'well' && cell.swap) cell.pole = cell.pole === 1 ? -1 : 1; // REQ-094
    else if (cell.t === 'well' || cell.t === 'emag') cell.off = !cell.off;
    else if (cell.t === 'channel') { cell.dir = (cell.dir + 1) % 8; if (cell.alt !== undefined) cell.alt = (cell.alt + 1) % 8; } // REQ-104, REQ-135
    else if (cell.t === 'block' && cell.kind === 'rotor') { cell.turn = (cell.turn ?? 0) + 1; ev.push({ type: 'rotor', id: cell.id, turn: cell.turn }); }
  }
  // Walls (REQ-087): a switched wall reverses, or trades speeds (0 stops it).
  for (const m of [...w.walls, ...(w.back?.walls ?? [])]) {
    if (m.ch !== ch) continue;
    if (m.alt === undefined) m.dir = m.dir === 1 ? -1 : 1;
    else [m.speed, m.alt] = [m.alt, m.speed];
  }
  for (const b of w.balls) if (b.state === 'flying') onPlane(w, b.plane, () => letPassOut(w, b));
  for (const p of [...(w.paddles ?? []), ...(w.back?.paddles ?? [])]) if (p.ch === ch) { p.on = !p.on; ev.push({ type: 'paddle', id: p.id, on: p.on }); } // REQ-097
  return on;
}

/** A ball meets a pole (REQ-093): a neutral ball takes it; an opposite one sparks and turns neutral. */
function polarize(b: Ball, pole: Pole, ev: GameEvent[]): void {
  if (!b.pole) { b.pole = pole; ev.push({ type: 'polarize', x: b.x, y: b.y, pole }); }
  else if (b.pole !== pole) { delete b.pole; ev.push({ type: 'spark', x: b.x, y: b.y }); }
}

/**
 * Can a ball of Mutual volley `volley` (0: the shot's first volley) toggle this switch? Once per volley (DEC-032):
 * a newer volley can, but a leftover ball of an earlier one can't undo what a newer one did.
 */
export const switchReady = (w: World, sw: Switch, volley: number): boolean => sw.lastShot !== w.shot || volley > (sw.lastVolley ?? 0);
function spendSwitch(w: World, sw: Switch, volley: number): void {
  sw.lastShot = w.shot;
  if (volley) sw.lastVolley = volley; else delete sw.lastVolley;
}

/** A spider loses 1 HP and curls up, or falls; a curled-up one can't be hurt (REQ-017). `ball`: a ball did it, so a fall pays (REQ-116). */
export function hurtSpider(w: World, s: Spider, ev: GameEvent[], ball = false): void {
  if (s.curl > 0) return;
  s.hp -= 1;
  if (s.hp <= 0) {
    w.spiders = w.spiders.filter((x) => x !== s);
    ev.push({ type: 'spiderFall', x: s.x, y: s.y, spider: s.type, ...(ball && s.state !== 'webbing' ? { pays: true as const } : {}) });
  } else {
    s.curl = SPIDER_CURL_STEPS;
    ev.push({ type: 'spiderHit', id: s.id, hp: s.hp, x: s.x, y: s.y });
  }
}

/** How much web a shrike tears in one peck (REQ-112): a small spider's web goes in one, a standard one in two. */
export const SHRIKE_TEAR = 4;
/** A shrike tears at a web; the last tear brings its spider down and lets its balls go. */
export function tearWeb(w: World, webId: number, r: number, c: number, ev: GameEvent[]): void {
  const hp = w.webs.find((x) => x.id === webId)?.hp ?? 0;
  ev.push({ type: 'webTear', r, c }, { type: 'dmg', r, c, amount: Math.min(SHRIKE_TEAR, hp) });
  new Rules(w, ev).damageWeb(webId, SHRIKE_TEAR);
}

/** A magpie pecks the switch at (r, c), as a ball of the shot's first volley would hit it (REQ-110). Not for the plane switch. */
export function peckSwitch(w: World, r: number, c: number, ev: GameEvent[]): boolean {
  const sw = w.grid[r]?.[c];
  if (sw?.t !== 'switch' || sw.ch === PLANE_CH || !switchReady(w, sw, 0)) return false;
  spendSwitch(w, sw, 0);
  flip(w, sw, r, c, ev);
  return true;
}
/** Toggle a switch's channel; a timer starts, and a fuse is used up. */
function flip(w: World, sw: Switch, r: number, c: number, ev: GameEvent[]): void {
  const on = toggleChannel(w, sw.ch, ev);
  ev.push({ type: 'switch', id: sw.id, ch: sw.ch, on });
  if (sw.timer) { sw.backAt = w.time + TIMER_STEPS; w.timing = true; }
  if (sw.fuse) { w.grid[r][c] = null; ev.push({ type: 'fuse', r, c }); }
}

/** How long a timer switch holds before it flips back (REQ-089). */
export const TIMER_STEPS = 4 * 240;
/** Flip back the timer switches that are due, or `all` of them at the end of a shot (REQ-089). */
export function timersBack(w: World, ev: GameEvent[], all = false): void {
  let waiting = false;
  for (const grid of [w.grid, w.back?.grid ?? []]) for (const row of grid) for (const cell of row) {
    if (!cell || cell.t !== 'switch' || cell.backAt === undefined) continue;
    if (!all && cell.backAt > w.time) { waiting = true; continue; }
    delete cell.backAt;
    cell.lastShot = 0; // ready to be hit again
    ev.push({ type: 'switch', id: cell.id, ch: cell.ch, on: toggleChannel(w, cell.ch, ev) });
  }
  if (!waiting) delete w.timing;
}

/** The ball made progress: it is not trapped (REQ-079). */
export function progress(b: Ball): void {
  if (b.idle !== undefined) { b.idle = 0; b.idleHits = 0; }
  delete b.stamped;
}

/**
 * Heat a steel block (REQ-068, DES-031): `amount` of heat (1 melts), released over time by the sim no
 * faster than a melt in MELT_MIN_STEPS. Meteor balls call it on every steel contact.
 */
export function warmSteel(w: World, b: Block, amount = 1 / MELT_HITS): void {
  if (b.kind !== 'steel') return;
  b.heat ??= 0;
  b.heatPool = (b.heatPool ?? 0) + amount;
  b.warmAt = w.time;
  w.heating = true;
}

/** A rotating block is above, below, or beside (r, c); nothing may grow there (REQ-059). */
function nextToRotor(w: World, r: number, c: number): boolean {
  return [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dr, dc]) => {
    const n = getCell(w, r + dr, c + dc);
    return n?.t === 'block' && n.kind === 'rotor';
  });
}

/** A meter reached its capacity (DES-010, DES-011). */
export function meterFull(w: World, m: Meter, ev: GameEvent[]): void {
  m.value = m.cap;
  m.ready = true;
  if (m.type === 'mutual') {
    if (w.mutual.held) return; // waits, full, until the reserve is fired (REQ-045)
    w.mutual.held = true;
    spendMeter(m, w.level.meter);
    ev.push({ type: 'madnessReady', kind: 'mutual' });
    return;
  }
  ev.push({ type: 'madnessReady', kind: m.type });
}

/** Empty a meter; a Myriad meter moves on to the next type (REQ-047). */
export function spendMeter(m: Meter, size?: number): void {
  m.value = 0;
  m.ready = false;
  if (m.source === 'myriad') {
    m.type = MADNESS_ORDER[(MADNESS_ORDER.indexOf(m.type) + 1) % MADNESS_ORDER.length] as MadnessKind;
    m.cap = meterCap(m.type, size);
  }
}


type Source = 'ball' | 'bomb' | 'laser' | 'chain' | 'burn' | 'shatter' | 'shock';
interface Dmg { r: number; c: number; id: number; amount: number; source: Source }

export class Rules {
  private queue: Dmg[] = [];
  private processed = 0;
  /** `spawned` receives balls released from webs mid-step; without it they join `w.balls` directly. */
  constructor(private w: World, private ev: GameEvent[], private spawned: Ball[] | null = null) {}

  /** Damage the block at (r, c). Half blocks that share the cell (REQ-141) each take it, unless `id` names the one it is for. */
  damage(r: number, c: number, amount: number, source: Source, id?: number): void {
    const b = blockAt(this.w, r, c);
    for (const x of [b, b?.other]) if (x && (id === undefined || x.id === id)) this.queue.push({ r, c, id: x.id, amount, source });
  }

  /** Drain the damage queue FIFO, including cascades. */
  drain(): void {
    while (this.queue.length) {
      if (++this.processed > MAX_EVENTS_PER_STEP) throw new Error('damage cascade exceeded cap');
      const d = this.queue.shift()!;
      const b = blockWithId(this.w, d.r, d.c, d.id);
      if (!b) continue; // already broken/replaced
      this.applyDamage(b, d);
    }
  }

  private applyDamage(b: Block, d: Dmg): void {
    if (b.webId !== null) {
      if (d.source !== 'ball') this.ev.push({ type: 'dmg', r: d.r, c: d.c, amount: 1 });
      this.damageWeb(b.webId, 1);
      return;
    }
    if (b.kind === 'steel' || b.steel) return;
    if (b.kind === 'gem' && d.source !== 'ball') return; // only a ball's own hit reaches a gem (REQ-074)
    // Ice: frozen blocks take double (REQ-030); a shatter's 2 is already the frozen amount.
    const amount = b.frozen > 0 && d.source !== 'shatter' ? d.amount * 2 : d.amount;
    b.hp -= amount;
    this.ev.push({ type: 'hit', id: b.id });
    if (d.source !== 'ball') this.ev.push({ type: 'dmg', r: d.r, c: d.c, amount }); // REQ-042
    if (b.kind === 'flare') this.ev.push({ type: 'flare', r: d.r, c: d.c, broke: b.hp <= 0 }); // REQ-070
    if (b.kind === 'jar' && b.hp <= 0) this.ev.push({ type: 'jar', r: d.r, c: d.c }); // REQ-100
    if (b.hp <= 0) this.breakBlock(b, d.r, d.c, d.source);
  }

  /** Light the fuse line at (r, c) if it is unlit (REQ-124): its spark sets the blocks beside it burning. */
  lightFuse(r: number, c: number): void {
    const cell = this.w.grid[r]?.[c];
    if (!cell || cell.t !== 'fuseLine' || cell.lit !== undefined) return;
    cell.lit = SPARK_STEPS;
    this.ev.push({ type: 'fuseLit', r, c });
    for (const [nr, nc] of [[r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]]) this.ignite(nr, nc);
  }

  /** Every lit fuse line burns one step; a burnt-out cell is gone and its spark lights the line's next cells (REQ-124). */
  burnFuses(all = false): void {
    const w = this.w;
    for (;;) {
      const out: [number, number][] = [];
      forEachCell(w, (cell, r, c) => {
        if (cell.t !== 'fuseLine' || cell.lit === undefined) return;
        cell.lit = all ? 0 : cell.lit - 1;
        if (cell.lit <= 0) out.push([r, c]);
      });
      for (const [r, c] of out) w.grid[r][c] = null;
      for (const [r, c] of out) for (const [nr, nc] of [[r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]]) this.lightFuse(nr, nc);
      if (!all || !out.length) return;
    }
  }

  /** Set a block burning for BURN_STEPS (REQ-044); restarts an existing burn. */
  ignite(r: number, c: number, id?: number): void {
    const b = id === undefined ? blockAt(this.w, r, c) : blockWithId(this.w, r, c, id);
    if (id === undefined && b?.other) this.ignite(r, c, b.other.id); // both halves of a shared cell (REQ-141)
    if (!b || b.kind === 'steel' || b.steel || b.kind === 'gem' || b.webId !== null) return;
    if (b.kind === 'ice') { this.ev.push({ type: 'steam', r, c }); return; } // an ice block never burns (REQ-030)
    if (b.frozen > 0) { this.shock(r, c, BURN_STEPS, b.id); return; } // fire meets ice (REQ-030)
    if (b.burn === 0) this.ev.push({ type: 'ignite', r, c });
    b.burn = BURN_STEPS;
  }

  /**
   * Thermal shock (REQ-030): a block burning and frozen at once cracks; the fire goes out and the burn
   * still to come lands at once, doubled because the block is frozen, and a break shatters as usual.
   */
  shock(r: number, c: number, burnSteps: number, id: number): void {
    const b = blockWithId(this.w, r, c, id);
    if (!b) return;
    b.burn = 0;
    this.ev.push({ type: 'thermalShock', r, c });
    this.damage(r, c, Math.ceil(burnSteps / BURN_TICK), 'shock', id);
  }

  breakBlock(b: Block, r: number, c: number, source: Source = 'ball'): void {
    const w = this.w;
    if (b.kind === 'gem') {
      // The gem is collected the moment it breaks (REQ-074, DEC-039); it sets off nothing else.
      w.grid[r][c] = null;
      w.gemTaken = true;
      this.ev.push({ type: 'break', id: b.id, kind: b.kind, r, c }, { type: 'gem', r, c, hp: b.maxHp, ...(w.level.coin ? { coin: true } : {}) });
      return;
    }
    // Mad money counts blocks broken during a madness volley, or after a Mutual volley (REQ-082).
    if (w.madness.length || w.mutual.firedThisShot) w.madBreaks = (w.madBreaks ?? 0) + 1;
    const host = blockAt(w, r, c);
    const left = host === b ? b.other : host; // the other half of a shared cell stays (REQ-141)
    if (left) { delete left.other; w.grid[r][c] = left; } else w.grid[r][c] = b.hidesSpinner ? { t: 'spinner', id: newId(w), spin: 0, angle: 0 }
      : b.hidesPush ? { t: 'block', id: newId(w), kind: 'push', hp: 1, maxHp: 1, hidesSpinner: false, steel: true, webId: null, frozen: 0, burn: 0 }
      : null;
    this.ev.push({ type: 'break', id: b.id, kind: b.kind, r, c, ...(b.slag ? { slag: true as const } : {}), ...(b.slope !== undefined ? { slope: b.slope } : {}) });
    if (b.key && ![w.grid, w.back?.grid ?? []].some((g) => g.some((row) => row.some((x) => x?.t === 'block' && x.key === b.key))))
      this.ev.push({ type: 'keyDone', ch: b.key, on: toggleChannel(w, b.key, this.ev) }); // the last key block (REQ-088)
    if (b.hidesSpinner) this.ev.push({ type: 'spinnerReveal', r, c });
    if (b.hidesPush) this.ev.push({ type: 'pushReveal', r, c });

    if (b.kind === 'bomb') {
      // Full blast at distance 1, half (rounded up) at distance 2 (REQ-014).
      this.ev.push({ type: 'bomb', r, c });
      const half = Math.ceil(w.level.bombBlast / 2);
      if (left) this.damage(r, c, w.level.bombBlast, 'bomb'); // the half beside it in its cell (REQ-141)
      if (w.hexOdd !== undefined) {
        for (const [nr, nc] of neighbors(w, r, c)) this.damage(nr, nc, w.level.bombBlast, 'bomb');
        for (const [nr, nc] of ring2(w, r, c)) this.damage(nr, nc, half, 'bomb');
      } else for (let dr = 2; dr >= -2; dr--)
        for (let dc = -2; dc <= 2; dc++) {
          if (!dr && !dc) continue;
          const far = Math.abs(dr) === 2 || Math.abs(dc) === 2;
          this.damage(r + dr, c + dc, far ? half : w.level.bombBlast, 'bomb');
        }
    }
    if (b.kind === 'chain' && source !== 'chain') {
      // The rest of the chain loses chainDamage; blocks broken by it don't pass it on (REQ-027).
      for (const [cr, cc, id] of this.chainGroup(r, c)) this.damage(cr, cc, w.level.chainDamage, 'chain', id);
    }
    const orth = neighbors(w, r, c);
    if (b.frozen > 0) {
      // A frozen block shatters: each frozen neighbor takes 2, so frozen clusters shatter in a chain (REQ-030).
      this.ev.push({ type: 'shatter', r, c });
      if (left && left.frozen > 0) this.damage(r, c, 2, 'shatter'); // halves of one cell are neighbors (REQ-141)
      for (const [nr, nc] of orth) {
        const nb = blockAt(w, nr, nc);
        for (const x of [nb, nb?.other]) if (x && x.frozen > 0 && x.webId === null && x.kind !== 'gem') this.damage(nr, nc, 2, 'shatter', x.id);
      }
    }
    for (const [nr, nc] of orth) {
      const nb = blockAt(w, nr, nc);
      if (!nb || nb.frozen > 0 || nb.webId !== null) continue;
      if (nb.kind === 'harden') { nb.hp += 1; nb.maxHp += 1; }
    }
    // Spreading is triggered by non-spreading neighbours only, so a spread cluster can be cleared (REQ-026).
    if (b.kind !== 'spread') {
      for (const [nr, nc] of orth) {
        const nb = blockAt(w, nr, nc);
        if (!nb || nb.frozen > 0 || nb.webId !== null || nb.kind !== 'spread') continue;
        this.spreadFrom(nr, nc);
      }
    }
    this.meterBreak();
  }

  /** Connected (side to side), unwebbed chain blocks reachable from (r, c), excluding (r, c). */
  private chainGroup(r: number, c: number): [number, number, number][] {
    const seen = new Set<string>();
    const out: [number, number, number][] = [];
    const stack: [number, number][] = [[r, c]];
    while (stack.length) {
      const [cr, cc] = stack.pop()!;
      for (const [nr, nc] of [[cr, cc], ...neighbors(this.w, cr, cc)]) { // its own cell too: a half's other half (REQ-141)
        const key = `${nr},${nc}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const nb = blockAt(this.w, nr, nc);
        const links = [nb, nb?.other].filter((x) => x?.kind === 'chain' && x.webId === null);
        for (const x of links) out.push([nr, nc, x!.id]);
        if (links.length) stack.push([nr, nc]);
      }
    }
    return out.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  }

  /** Can a new vine grow in this cell? */
  private vineRoom(r: number, c: number): boolean {
    const w = this.w;
    return r >= 1 && r < VISIBLE_ROWS && c >= 0 && c < rowLength(w, r) && !getCell(w, r, c) && !wallOccupies(w, r, c) && !nextToRotor(w, r, c);
  }
  private plantVine(r: number, c: number): void {
    this.w.grid[r][c] = { t: 'block', id: newId(this.w), kind: 'spread', hp: 1, maxHp: 1, hidesSpinner: false, webId: null, frozen: 0, burn: 0 };
  }
  private spreadFrom(r: number, c: number): void {
    const to = neighbors(this.w, r, c).find(([nr, nc]) => this.vineRoom(nr, nc));
    if (to) this.plantVine(...to);
  }

  /**
   * Vines grow after every shot (REQ-026), on the current plane: each patch of touching vines puts out one new vine above or beside it,
   * from its highest vine that has room there; a patch with no such room gets 1 HP stronger throughout. It never grows downward by
   * itself, toward the red line. Frozen and webbed vines neither grow nor join a patch.
   */
  growVines(): void {
    const w = this.w, seen = new Set<string>(), sprouts: [number, number][] = [];
    const vine = (r: number, c: number): Block | null => { const b = blockAt(w, r, c); return b?.kind === 'spread' && b.frozen <= 0 && b.webId === null ? b : null; };
    for (let r0 = VISIBLE_ROWS - 1; r0 >= 0; r0--) for (let c0 = 0; c0 < COLS; c0++) {
      if (seen.has(`${r0},${c0}`) || !vine(r0, c0)) continue;
      const patch: [number, number][] = [], stack: [number, number][] = [[r0, c0]];
      seen.add(`${r0},${c0}`);
      while (stack.length) {
        const at = stack.pop()!;
        patch.push(at);
        for (const [r, c] of neighbors(w, ...at)) if (!seen.has(`${r},${c}`) && r < VISIBLE_ROWS && vine(r, c)) { seen.add(`${r},${c}`); stack.push([r, c]); }
      }
      patch.sort((p, q) => q[0] - p[0] || p[1] - q[1]);
      const to = patch.flatMap(([r, c]) => neighbors(w, r, c).filter(([nr]) => nr >= r)).find(([r, c]) => this.vineRoom(r, c));
      if (to) sprouts.push(to);
      else for (const [r, c] of patch) { const b = vine(r, c)!; b.hp += 1; b.maxHp = Math.max(b.maxHp, b.hp); }
    }
    for (const [r, c] of sprouts) if (this.vineRoom(r, c)) this.plantVine(r, c); // two patches may want the same cell
  }

  /** Combo breaks fill every meter; half rate during madness or after an mutual volley (DES-011, REQ-046). */
  private meterBreak(): void {
    const w = this.w, c = w.combo;
    c.len = w.time - c.lastBreak <= COMBO_WINDOW_STEPS ? c.len + 1 : 1;
    c.lastBreak = w.time;
    if (c.len < 3) return;
    const half = w.madness.length > 0 || w.mutual.firedThisShot;
    const gain = half ? c.len - 2 : 2 * (c.len - 2);
    for (const m of w.meters) {
      if (m.ready) continue;
      m.value = Math.min(m.cap, m.value + gain);
      if (m.value >= m.cap) meterFull(w, m, this.ev);
    }
  }

  damageWeb(webId: number, amount: number): void {
    const web = this.w.webs.find((x) => x.id === webId);
    if (!web) return;
    web.hp -= amount;
    if (web.hp <= 0) this.breakWeb(web);
  }

  /**
   * A broken web block disappears with its spider, and its captured balls fly out of it (REQ-019). A web
   * crushed by a push (REQ-127) passes `crush`: its spider's fall pays, and the balls fly out of `crush.out`,
   * the cell the pushed column left, since the web's own cell is filled.
   */
  breakWeb(web: Web, crush?: { out: { r: number; c: number } }): void {
    const w = this.w;
    w.webs = w.webs.filter((x) => x !== web);
    let at: { r: number; c: number } | null = null;
    w.grid.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell || cell.t !== 'block' || cell.webId !== web.id) return;
      if (cell.kind === 'web') {
        row[c] = null;
        at = { r, c };
        this.ev.push({ type: 'break', id: cell.id, kind: 'web', r, c });
      } else cell.webId = null;
    }));
    // The spider falls off its broken web, as when it loses its last HP (REQ-019).
    const sp = w.spiders.find((s) => s.id === web.spiderId);
    if (sp) this.ev.push(crush ? { type: 'spiderFall', x: sp.x, y: sp.y, spider: sp.type, pays: true, crushed: true } : { type: 'spiderFall', x: sp.x, y: sp.y, spider: sp.type });
    w.spiders = w.spiders.filter((s) => s.id !== web.spiderId);
    const held = web.balls.length;
    w.captured -= held;
    const pos = at as { r: number; c: number } | null;
    this.ev.push({ type: 'webBreak', webId: web.id, r: pos ? pos.r : -1, c: pos ? pos.c : -1, held, spider: sp ? sp.type : 'standard' });
    if (at && held > 0) this.release(web, crush ? crush.out : at);
  }

  private release(web: Web, { r, c }: { r: number; c: number }): void {
    const w = this.w;
    // Evenly spread around the full circle, with a random overall rotation (REQ-019, DEC-018).
    const dirs = evenDirs(web.balls.length, w.rng.next() * 2 * PI);
    web.balls.forEach((b, i) => {
      const d = dirs[i];
      // The captured ball itself flies out, with its madness, element, and charge (REQ-018, DEC-022).
      Object.assign(b, {
        state: 'flying', fireAt: w.time, extra: false, contacts: [], passing: [], portalLock: null,
        passes: 0, lastPair: null, boost: 1, ...(w.back ? { plane: w.active ?? 0 } : {}),
      });
      b.x = cellX(c) + CELL / 2;
      b.y = cellY(r) + CELL / 2;
      b.vx = d.x;
      b.vy = d.y;
      fixVelocity(b);
      (this.spawned ?? w.balls).push(b);
    });
    this.ev.push({ type: 'release', webId: web.id, n: web.balls.length });
  }

  laser(r: number, c: number, dir: LaserDir): void {
    this.ev.push({ type: 'laser', r, c, dir });
    for (const [rr, cc] of laserLine(this.w, r, c, dir)) this.damage(rr, cc, 1, 'laser');
  }
}

/** The ball-collision handler that applies game rules (used by sim.step). */
export interface PushReq { r: number; c: number; id: number; plane?: 0 | 1 }

export function gameHandler(w: World, rules: Rules, ev: GameEvent[], spawned: Ball[], pushes: PushReq[] = []): Handler {
  let spinBefore = 0;
  return {
    solid(kind: SolidKind, k: Contact, ball: Ball, isNew: boolean): SolidResult {
      spinBefore = 0;
      if (isNew && ball.idle !== undefined) ball.idleHits = (ball.idleHits ?? 0) + 1;
      // Touching a block ends a portal loop (DES-020); steel doesn't: a loop that only bounces off steel
      // between portals makes no progress, and it must still charge and overload.
      if (kind === 'block' && !(k.cell?.t === 'block' && (k.cell.kind === 'steel' || k.cell.steel))) { ball.passes = 0; ball.boost = 1; }
      if (kind === 'block' && k.cell && k.cell.t === 'block') {
        const b = k.cell;
        if (!isNew) return 'reflect';
        if (b.kind === 'moon' && !ball.moon) { ball.moon = true; ev.push({ type: 'moon', r: k.r, c: k.c }); } // REQ-106
        if (ball.moon) ev.push({ type: 'moonlit', id: b.id });
        if (b.kind === 'flare') ball.lantern = true; // REQ-128
        if (ball.charged && !(b.steel && b.kind === 'push')) {
          // A charged ball pushes the block it hits (and the stack above it) up after this step (DES-019);
          // a steel push block only charges it again.
          ball.charged = false;
          pushes.push({ r: k.r, c: k.c, id: b.id, plane: w.active ?? 0 });
        }
        if (b.webId !== null) {
          const web = w.webs.find((x) => x.id === b.webId);
          if (web && ball.mutation === 'heavy' && ball.pierce > 0) {
            // A heavy ball with smashing power left tears the web as a shrike does and keeps going (REQ-122).
            ball.pierce -= 1;
            progress(ball);
            tearWeb(w, web.id, k.r, k.c, ev);
            rules.drain();
            return 'pass';
          }
          if (web && web.balls.length < web.capture && web.hp > 1) {
            web.balls.push(ball);
            w.captured += 1;
            ball.state = 'captured';
            ev.push({ type: 'capture', webId: web.id });
            rules.damageWeb(web.id, 1);
            rules.drain();
            return 'absorb';
          }
          progress(ball);
          rules.damage(k.r, k.c, 1, 'ball');
          rules.drain();
          return 'reflect';
        }
        if (b.kind === 'steel') {
          ev.push({ type: 'hit', id: b.id });
          // A Meteor ball, comet or cooled, heats the steel it touches (REQ-068); that is progress, so
          // the tornado leaves it to melt its way out (REQ-079).
          if (ball.mad.includes('meteor')) { warmSteel(w, b, METEOR_HEAT); progress(ball); }
          return 'reflect';
        }
        if (b.steel && b.kind === 'push') {
          // A steel push block charges the ball and never breaks (REQ-050).
          ball.charged = true;
          ev.push({ type: 'hit', id: b.id });
          return 'reflect';
        }
        if (b.steel && (b.kind === 'fire' || b.kind === 'ice' || b.kind === 'heavy')) {
          // A steel fire, ice, or heavy block gives the ball its element and never breaks (REQ-126, REQ-133).
          // Only a change of element is progress, and only the first since the ball last did something else, so a ball
          // bouncing on one alone, or between a fire and an ice block, still meets the tornado.
          if (ball.mutation !== b.kind) {
            ball.mutation = b.kind;
            if (!ball.stamped) { progress(ball); ball.stamped = true; }
          }
          if (b.kind === 'heavy') ball.pierce = HEAVY_PIERCE;
          ev.push({ type: 'hit', id: b.id });
          return 'reflect';
        }
        if (b.steel && b.kind === 'flare') {
          // A steel flare block flares on every hit and never breaks (REQ-133); the ball carries its light (REQ-128).
          ev.push({ type: 'hit', id: b.id }, { type: 'flare', r: k.r, c: k.c, broke: false });
          return 'reflect';
        }
        if (b.steel) {
          // Rotating steel turns 45° on every hit but never takes damage (REQ-069); not progress.
          b.turn = (b.turn ?? 0) + 1;
          ev.push({ type: 'hit', id: b.id }, { type: 'rotor', id: b.id, turn: b.turn });
          return 'reflect';
        }
        if (b.pole && isNew) polarize(ball, b.pole, ev);
        if (b.tough && ball.accel <= 1) { if (isNew) ev.push({ type: 'clank', r: k.r, c: k.c }); return 'reflect'; } // REQ-090
        progress(ball);
        // Mega madness doubles the damage; an accelerated ball's momentum adds 1 (REQ-056).
        // A Giga ball doubles that again (REQ-058).
        // A bird's throw is a talon strike: its first damage is doubled (REQ-103).
        const amount = ((ball.giga ? 4 : ball.mad.includes('mega') ? 2 : 1) + (ball.accel >= ACCEL_HEAVY ? 1 : 0)) * (ball.talon ? 2 : 1);
        if (ball.talon) { ball.talon = false; ev.push({ type: 'talon', r: k.r, c: k.c }); }
        if (b.kind === 'rotor') {
          // Each hit turns a rotating block 45° (REQ-059).
          b.turn = (b.turn ?? 0) + 1;
          ev.push({ type: 'rotor', id: b.id, turn: b.turn });
        }
        if (b.kind === 'mega' && !ball.mad.includes('mega')) {
          // A mega block makes the ball a Mega ball, as Mega madness does (REQ-058).
          ball.mad.push('mega');
          ball.r = 2 * BALL_R;
          ev.push({ type: 'grow', id: ball.id, x: ball.x, y: ball.y });
        } else if (b.kind === 'mega' && !ball.giga) {
          // A Mega ball that hits a mega block becomes Giga (REQ-058).
          ball.giga = true; // same size as Mega; drawn brighter (CHG-060)
          ev.push({ type: 'grow', id: ball.id, x: ball.x, y: ball.y, giga: true });
        }
        const element = ball.mutation; // the element the ball carried into this hit
        const colored = b.kind === 'fire' || b.kind === 'ice' || b.kind === 'heavy';
        const madMeteor = ball.meteor > 0;
        const heavyPierce = ball.mutation === 'heavy' && ball.pierce > 0;
        rules.damage(k.r, k.c, amount, 'ball', b.id);
        rules.drain();
        const still = blockWithId(w, k.r, k.c, b.id);
        if (still) {
          if (element === 'ice' && still.kind === 'fire') ev.push({ type: 'steam', r: k.r, c: k.c }); // a fire block never freezes (REQ-030)
          else if (element === 'ice') {
            still.frozen = FROZEN_SHOTS;
            if (still.burn > 0) { rules.shock(k.r, k.c, still.burn, still.id); rules.drain(); } // ice meets fire (REQ-030)
          }
          if (element === 'fire' || ball.mad.includes('magma')) { rules.ignite(k.r, k.c, b.id); rules.drain(); }
        }
        if (colored) {
          ball.mutation = b.kind as 'fire' | 'ice' | 'heavy';
          if (b.kind === 'heavy') ball.pierce = HEAVY_PIERCE;
        }
        if (b.kind === 'push') ball.charged = true; // REQ-050
        if (madMeteor) return 'pass';
        if (heavyPierce) {
          // The heavy ball smashes through; the block crumbles (REQ-030).
          ball.pierce -= 1;
          ev.push({ type: 'crumble', r: k.r, c: k.c, broke: !blockWithId(w, k.r, k.c, b.id) });
          return 'pass';
        }
        return 'reflect';
      }
      if (kind === 'fuseLine') {
        // A fire or Magma ball lights the fuse line it hits; otherwise it is steel (REQ-124).
        if (isNew && (ball.mutation === 'fire' || ball.mad.includes('magma'))) { rules.lightFuse(k.r, k.c); rules.drain(); }
        return 'reflect';
      }
      if (kind === 'accel' && isNew) {
        // An accelerator bumper speeds the ball up, up to ACCEL_MAX (REQ-056).
        ball.accel = Math.min(ACCEL_MAX, ball.accel + ACCEL_STEP);
        ev.push({ type: 'accel', id: k.id, speed: ball.accel, r: k.r, c: k.c });
        return 'reflect';
      }
      if (kind === 'gate' && k.cell && k.cell.t === 'gate') {
        // A one-way gate lets a ball through only when it moves in the gate's direction (REQ-060).
        const [gx, gy] = GATE_VEC[k.cell.dir];
        if (ball.vx * gx + ball.vy * gy > 0) return 'pass';
        if (isNew) ev.push({ type: 'gate', id: k.id });
        return 'reflect';
      }
      if (kind === 'switch' && k.cell && k.cell.t === 'switch') {
        // The first ball of each volley to hit a switch toggles its channel (REQ-065, DEC-032).
        const sw = k.cell;
        const volley = ball.volley ?? 0;
        if (isNew && switchReady(w, sw, volley)) {
          spendSwitch(w, sw, volley);
          // Only the first press since the ball last did something else is progress: a stray ball that keeps
          // coming back to a timer switch would otherwise never meet the tornado (REQ-079).
          if (!ball.stamped) { progress(ball); ball.stamped = true; }
          if (sw.ch === PLANE_CH) {
            // The plane switch (REQ-067): the other plane comes to the front. Its twin on the other plane
            // is spent for this volley too.
            const twin = w.back?.grid[k.r]?.[k.c];
            if (twin?.t === 'switch') spendSwitch(w, twin, volley);
            w.flipped = !w.flipped;
            ev.push({ type: 'switch', id: sw.id, ch: sw.ch, on: w.flipped });
            ev.push({ type: 'planeFlip', flipped: w.flipped });
            return 'reflect';
          }
          if (sw.timer && sw.backAt !== undefined) { // still running: a new volley starts its four seconds again
            sw.backAt = w.time + TIMER_STEPS;
            ev.push({ type: 'switch', id: sw.id, ch: sw.ch, on: !!w.channels?.[sw.ch] });
            return 'reflect';
          }
          flip(w, sw, k.r, k.c, ev);
        } else if (isNew) ev.push({ type: 'hit', id: sw.id });
        return 'reflect';
      }
      if (kind === 'spinner' && k.cell && k.cell.t === 'spinner') {
        spinBefore = k.cell.spin;
        if (isNew) {
          k.cell.spin = Math.min(1, k.cell.spin + 0.5);
          ev.push({ type: 'spinner', id: k.cell.id });
        }
        return 'reflect';
      }
      if (kind === 'spider' && k.spider) {
        // A spider takes 1 HP per hit, then curls up and can't be hurt for 2 s (REQ-017).
        if (isNew) hurtSpider(w, k.spider, ev, true);
        return 'reflect';
      }
      return 'reflect';
    },
    reflected(kind: SolidKind, k: Contact, ball: Ball, isNew: boolean): void {
      if (kind === 'spinner' && spinBefore > 0 && isNew) {
        const t = (w.rng.next() * 2 - 1) * spinBefore * T_40DEG;
        const v = rotate({ x: ball.vx, y: ball.vy }, t);
        ball.vx = v.x;
        ball.vy = v.y;
      }
      if (kind === 'block' && isNew && ball.mad.includes('mitosis') && !ball.split && ball.state === 'flying') {
        ball.split = true;
        const v = { x: ball.vx, y: ball.vy };
        const a = rotate(v, T_15DEG), b = rotate(v, -T_15DEG);
        ball.vx = a.x;
        ball.vy = a.y;
        const twin: Ball = {
          ...ball, id: newId(w), vx: b.x, vy: b.y, contacts: ball.contacts.concat(k.id), passing: [], mad: ball.mad.slice(),
          split: true, extra: true,
        };
        spawned.push(twin);
        ev.push({ type: 'split' });
      }
    },
    trigger(kind, k, ball, isNew): void {
      const cell = k.cell;
      if (!cell) return;
      if (kind === 'pickup' && cell.t === 'pickup' && cell.pole) {
        if (isNew) polarize(ball, cell.pole, ev);
      } else if (kind === 'pickup' && isNew && cell.t === 'pickup') {
        progress(ball);
        w.grid[k.r][k.c] = null;
        if (cell.money) ev.push({ type: 'bonusCoin', r: k.r, c: k.c }); // pays in the app (REQ-085)
        else { w.volley += 1; ev.push({ type: 'pickup', r: k.r, c: k.c }); }
      } else if (kind === 'laser' && isNew && cell.t === 'laser') {
        progress(ball);
        cell.touched = true;
        rules.laser(k.r, k.c, cell.dir);
        rules.drain();
      } else if (kind === 'tunnel' && cell.t === 'tunnel') {
        // Tunnels (REQ-067): the ball moves to the other plane after its step, by the sim.
        const key = k.r * COLS + k.c;
        if (ball.tunnelLock === key) return;
        ball.tunnelLock = key;
        ball.tunnelHit = true;
      } else if (kind === 'channel' && cell.t === 'channel' && ball.portalLock !== cell.id) {
        // A channel (REQ-104, DES-055): onto its center line, then on its way at the ball's own speed.
        const [dx, dy] = CHANNEL_VEC[cell.dir];
        const cx = cellX(k.c) + CELL / 2, cy = cellY(k.r) + CELL / 2;
        const t = (ball.x - cx) * dx + (ball.y - cy) * dy;
        ball.x = cx + t * dx;
        ball.y = cy + t * dy;
        ball.vx = dx;
        ball.vy = dy;
        fixVelocity(ball);
        ball.portalLock = cell.id;
        ev.push({ type: 'channel', r: k.r, c: k.c, dir: cell.dir });
        if (cell.alt !== undefined) [cell.dir, cell.alt] = [cell.alt, cell.dir]; // a splitter takes turns (REQ-135)
      } else if (kind === 'portal' && cell.t === 'portal' && ball.portalLock !== cell.id) {
        const partner = findPortalPartner(w, cell.id, cell.pair, cell.end === undefined && !cell.hub ? undefined : (w.channels?.[cell.ch!] ? 1 : 0));
        if (!partner) return;
        const px = cellX(partner.c) + CELL / 2, py = cellY(partner.r) + CELL / 2;
        const off = PORTAL_R + ball.r + 1;
        ball.x = px + (ball.vx / BALL_SPEED) * off;
        ball.y = py + (ball.vy / BALL_SPEED) * off;
        ball.portalLock = partner.id;
        if (ball.lantern) { delete ball.lantern; ev.push({ type: 'portalFlare', r: partner.r, c: partner.c }); } // REQ-128
        chargePortal(w, ball, cell.pair, { r: k.r, c: k.c }, partner, spawned, ev);
      }
    },
  };
}

/** Bonus balls fly out of a point evenly in every direction, each `off` from it (REQ-052). */
function spray(w: World, x: number, y: number, off: number, n: number, lock: number | null, spawned: Ball[]): void {
  for (const d of evenDirs(n, w.rng.next() * 2 * PI)) {
    const b = makeBall(w, w.time);
    b.state = 'flying';
    b.extra = true;
    if (w.back) b.plane = w.active ?? 0; // bonus balls stay on the plane they came from
    b.x = x + d.x * (off + b.r + 1);
    b.y = y + d.y * (off + b.r + 1);
    b.vx = d.x;
    b.vy = d.y;
    b.portalLock = lock;
    fixVelocity(b);
    spawned.push(b);
  }
}

/**
 * A portal pass charges the pair from the 3rd consecutive pass and overloads it on the 12th; an
 * overloaded pair disappears (REQ-052, DES-020).
 */
function chargePortal(
  w: World, ball: Ball, pair: string, entry: { r: number; c: number }, exit: { r: number; c: number; id: number },
  spawned: Ball[], ev: GameEvent[],
): void {
  ball.passes += 1;
  ball.lastPair = pair;
  if (ball.passes < CHARGE_FROM_PASS) return;
  if (ball.passes < OVERLOAD_PASSES) {
    const level = ball.passes - CHARGE_FROM_PASS + 1;
    ball.boost = 1 + CHARGE_BOOST * level;
    ev.push({ type: 'portalCharge', pair, level, r: exit.r, c: exit.c });
    return;
  }
  const n = OVERLOAD_MULT * w.level.volley;
  spray(w, cellX(exit.c) + CELL / 2, cellY(exit.r) + CELL / 2, PORTAL_R, n, exit.id, spawned);
  ev.push({ type: 'overload', pair, r: exit.r, c: exit.c, r2: entry.r, c2: entry.c, n });
  w.grid[exit.r][exit.c] = null;
  w.grid[entry.r][entry.c] = null;
  ball.passes = 0;
  ball.boost = 1;
  ball.lastPair = null;
}

/** Charge level (0 = none) of each portal pair: the most passes among flying balls that last used it. */
export function portalCharges(w: World): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of w.balls) {
    if (b.state !== 'flying' || b.lastPair === null || b.passes < CHARGE_FROM_PASS) continue;
    const lv = b.passes - CHARGE_FROM_PASS + 1;
    if (lv > (out.get(b.lastPair) ?? 0)) out.set(b.lastPair, lv);
  }
  return out;
}

/**
 * The portal a ball entering portal `id` comes out of. In a switched trio (REQ-065) `active` is the end
 * the hub leads to: the hub leads there, that end leads back to the hub, and the other end leads nowhere.
 */
export function findPortalPartner(w: World, id: number, pair: string, active?: 0 | 1): { r: number; c: number; id: number } | null {
  let self: { hub?: boolean; end?: 0 | 1 } | null = null;
  const found: { r: number; c: number; id: number; hub?: boolean; end?: 0 | 1 }[] = [];
  for (let r = 0; r < w.grid.length; r++)
    for (let c = 0; c < COLS; c++) {
      const cell = w.grid[r][c];
      if (!cell || cell.t !== 'portal' || cell.pair !== pair) continue;
      if (cell.id === id) self = cell;
      else found.push({ r, c, id: cell.id, hub: cell.hub, end: cell.end });
    }
  if (active === undefined) return found[0] ? { r: found[0].r, c: found[0].c, id: found[0].id } : null;
  const pick = self?.hub ? found.find((p) => p.end === active) : self?.end === active ? found.find((p) => p.hub) : undefined;
  return pick ? { r: pick.r, c: pick.c, id: pick.id } : null;
}

export { isBreakable };
