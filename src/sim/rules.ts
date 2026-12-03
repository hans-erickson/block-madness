// Damage and rules pipeline (DES-006), plus webs (DES-012) and the madness meter (DES-011).
import { PI, T_15DEG, T_40DEG, evenDirs, rotate } from './math';
import { fixVelocity, type Contact, type Handler, type SolidKind, type SolidResult } from './physics';
import {
  BALL_SPEED, CELL, COLS, COMBO_WINDOW_STEPS, MADNESS_CAP, MAX_EVENTS_PER_STEP, PORTAL_R, VISIBLE_ROWS,
  cellX, cellY,
  type Ball, type Block, type GameEvent, type MadnessKind, type Meter, type Web, type World, isBreakable,
} from './types';
import { blockAt, getCell, makeBall, newId, wallOccupies } from './world';
import { BURN_STEPS, CHARGE_BOOST, CHARGE_FROM_PASS, HEAVY_PIERCE, MADNESS_ORDER, OVERLOAD_MULT, OVERLOAD_PASSES, SPIDER_BURN_STEPS, SPIDER_CURL_STEPS, STEEL_BLAST, STEEL_BOOST, STEEL_HEAT_FROM } from './types';

/** A meter reached its capacity (DES-010, DES-011). */
export function meterFull(w: World, m: Meter, ev: GameEvent[]): void {
  m.value = m.cap;
  m.ready = true;
  if (m.type === 'mutual') {
    if (w.mutual.held) return; // waits, full, until the reserve is fired (REQ-045)
    w.mutual.held = true;
    spendMeter(m);
    ev.push({ type: 'madnessReady', kind: 'mutual' });
    return;
  }
  ev.push({ type: 'madnessReady', kind: m.type });
}

/** Empty a meter; a rotating meter moves on to the next type (REQ-047). */
export function spendMeter(m: Meter): void {
  m.value = 0;
  m.ready = false;
  if (m.source === 'rotating') {
    m.type = MADNESS_ORDER[(MADNESS_ORDER.indexOf(m.type) + 1) % MADNESS_ORDER.length] as MadnessKind;
    m.cap = MADNESS_CAP[m.type];
  }
}


type Source = 'ball' | 'bomb' | 'laser' | 'chain' | 'burn';
interface Dmg { r: number; c: number; id: number; amount: number; source: Source }

export class Rules {
  private queue: Dmg[] = [];
  private processed = 0;
  /** `spawned` receives balls released from webs mid-step; without it they join `w.balls` directly. */
  constructor(private w: World, private ev: GameEvent[], private spawned: Ball[] | null = null) {}

  damage(r: number, c: number, amount: number, source: Source): void {
    const b = blockAt(this.w, r, c);
    if (!b) return;
    this.queue.push({ r, c, id: b.id, amount, source });
  }

  /** Drain the damage queue FIFO, including cascades. */
  drain(): void {
    while (this.queue.length) {
      if (++this.processed > MAX_EVENTS_PER_STEP) throw new Error('damage cascade exceeded cap');
      const d = this.queue.shift()!;
      const b = blockAt(this.w, d.r, d.c);
      if (!b || b.id !== d.id) continue; // already broken/replaced
      this.applyDamage(b, d);
    }
  }

  private applyDamage(b: Block, d: Dmg): void {
    if (b.webId !== null) {
      // Every damage event takes 1 web HP (DEC-005), except fire, which burns at its own rate (REQ-044).
      const n = d.source === 'burn' ? d.amount : 1;
      if (d.source !== 'ball') this.ev.push({ type: 'dmg', r: d.r, c: d.c, amount: n });
      this.damageWeb(b.webId, n);
      return;
    }
    if (b.kind === 'steel') return;
    const amount = b.frozen > 0 ? d.amount * 2 : d.amount; // ice: frozen blocks take double (REQ-030)
    b.hp -= amount;
    this.ev.push({ type: 'hit', id: b.id });
    if (d.source !== 'ball') this.ev.push({ type: 'dmg', r: d.r, c: d.c, amount }); // REQ-042
    if (b.hp <= 0) this.breakBlock(b, d.r, d.c, d.source);
  }

  /** Set a block (or web block) burning for BURN_STEPS (REQ-044); restarts an existing burn. */
  ignite(r: number, c: number): void {
    const b = blockAt(this.w, r, c);
    if (!b || b.kind === 'steel') return;
    if (b.burn === 0) this.ev.push({ type: 'ignite', r, c });
    b.burn = BURN_STEPS;
  }

  breakBlock(b: Block, r: number, c: number, source: Source = 'ball'): void {
    const w = this.w;
    w.grid[r][c] = b.hidesSpinner ? { t: 'spinner', id: newId(w), spin: 0, angle: 0 } : null;
    this.ev.push({ type: 'break', id: b.id, kind: b.kind, r, c });
    if (b.hidesSpinner) this.ev.push({ type: 'spinnerReveal', r, c });

    if (b.kind === 'bomb') {
      // Full blast at distance 1, half (rounded up) at distance 2 (REQ-014).
      this.ev.push({ type: 'bomb', r, c });
      const half = Math.ceil(w.level.bombBlast / 2);
      for (let dr = 2; dr >= -2; dr--)
        for (let dc = -2; dc <= 2; dc++) {
          if (!dr && !dc) continue;
          const far = Math.abs(dr) === 2 || Math.abs(dc) === 2;
          this.damage(r + dr, c + dc, far ? half : w.level.bombBlast, 'bomb');
        }
    }
    if (b.kind === 'chain' && source !== 'chain') {
      // The rest of the chain loses chainDamage; blocks broken by it don't pass it on (REQ-027).
      for (const [cr, cc] of this.chainGroup(r, c)) this.damage(cr, cc, w.level.chainDamage, 'chain');
    }
    const orth: [number, number][] = [[r + 1, c], [r, c + 1], [r - 1, c], [r, c - 1]];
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

  /** Orthogonally connected, unwebbed chain blocks reachable from (r, c), excluding (r, c). */
  private chainGroup(r: number, c: number): [number, number][] {
    const seen = new Set<string>([`${r},${c}`]);
    const out: [number, number][] = [];
    const stack: [number, number][] = [[r, c]];
    while (stack.length) {
      const [cr, cc] = stack.pop()!;
      for (const [nr, nc] of [[cr + 1, cc], [cr, cc + 1], [cr - 1, cc], [cr, cc - 1]] as [number, number][]) {
        const key = `${nr},${nc}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const nb = blockAt(this.w, nr, nc);
        if (nb && nb.kind === 'chain' && nb.webId === null) {
          out.push([nr, nc]);
          stack.push([nr, nc]);
        }
      }
    }
    return out.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  }

  private spreadFrom(r: number, c: number): void {
    const w = this.w;
    for (const [nr, nc] of [[r + 1, c], [r, c + 1], [r - 1, c], [r, c - 1]] as [number, number][]) {
      if (nr < 1 || nr >= VISIBLE_ROWS || nc < 0 || nc >= COLS) continue;
      if (getCell(w, nr, nc) || wallOccupies(w, nr, nc)) continue;
      w.grid[nr][nc] = { t: 'block', id: newId(w), kind: 'spread', hp: 1, maxHp: 1, hidesSpinner: false, webId: null, frozen: 0, burn: 0 };
      return;
    }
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

  /** A broken web block disappears with its spider, and its captured balls fly out of it (REQ-019). */
  breakWeb(web: Web): void {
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
    if (sp) this.ev.push({ type: 'spiderFall', x: sp.x, y: sp.y, spider: sp.type });
    w.spiders = w.spiders.filter((s) => s.id !== web.spiderId);
    const held = web.balls.length;
    w.captured -= held;
    const pos = at as { r: number; c: number } | null;
    this.ev.push({ type: 'webBreak', webId: web.id, r: pos ? pos.r : -1, c: pos ? pos.c : -1, held, spider: sp ? sp.type : 'standard' });
    if (at && held > 0) this.release(web, at);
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
        passes: 0, lastPair: null, boost: 1, steel: 0, steelIds: [],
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

  laser(r: number, c: number, dir: 'h' | 'v'): void {
    this.ev.push({ type: 'laser', r, c, dir });
    if (dir === 'h') for (let cc = 0; cc < COLS; cc++) this.damage(r, cc, 1, 'laser');
    else for (let rr = VISIBLE_ROWS - 1; rr >= 0; rr--) this.damage(rr, c, 1, 'laser');
  }
}

/** The ball-collision handler that applies game rules (used by sim.step). */
export interface PushReq { r: number; c: number; id: number }

export function gameHandler(w: World, rules: Rules, ev: GameEvent[], spawned: Ball[], pushes: PushReq[] = []): Handler {
  let spinBefore = 0;
  return {
    solid(kind: SolidKind, k: Contact, ball: Ball, isNew: boolean): SolidResult {
      spinBefore = 0;
      if (kind === 'block') {
        // Touching a block ends a portal loop (DES-020), and any block but steel ends a steel loop (DES-023).
        // A steel contact sets the boost itself (heatSteel), so a lingering contact doesn't cancel the heat.
        ball.passes = 0;
        if (!(k.cell && k.cell.t === 'block' && k.cell.kind === 'steel')) { ball.steel = 0; ball.steelIds = []; ball.boost = 1; }
      }
      if (kind === 'block' && k.cell && k.cell.t === 'block') {
        const b = k.cell;
        if (!isNew) return 'reflect';
        if (ball.charged) {
          // A charged ball pushes the block it hits (and the stack above it) up after this step (DES-019).
          ball.charged = false;
          pushes.push({ r: k.r, c: k.c, id: b.id });
        }
        if (b.webId !== null) {
          const web = w.webs.find((x) => x.id === b.webId);
          const hot = isHot(ball);
          if (web && web.balls.length < web.capture && web.hp > 1) {
            web.balls.push(ball);
            w.captured += 1;
            ball.state = 'captured';
            ev.push({ type: 'capture', webId: web.id });
            rules.damageWeb(web.id, 1);
            if (hot) rules.ignite(k.r, k.c); // a fire or Magma ball sets the web burning (REQ-044)
            rules.drain();
            return 'absorb';
          }
          rules.damage(k.r, k.c, 1, 'ball');
          rules.drain();
          if (hot) rules.ignite(k.r, k.c);
          return 'reflect';
        }
        if (b.kind === 'steel') {
          ev.push({ type: 'hit', id: b.id });
          if (isNew) heatSteel(w, ball, b, k.r, k.c, spawned, ev);
          return 'reflect';
        }
        const amount = ball.mad.includes('mega') ? 2 : 1;
        const element = ball.mutation; // the element the ball carried into this hit
        const colored = b.kind === 'fire' || b.kind === 'ice' || b.kind === 'heavy';
        const madMeteor = ball.meteor > 0;
        const heavyPierce = ball.mutation === 'heavy' && ball.pierce > 0;
        rules.damage(k.r, k.c, amount, 'ball');
        rules.drain();
        const still = blockAt(w, k.r, k.c);
        if (still && still.id === b.id) {
          if (element === 'ice') still.frozen = 1;
          if (element === 'fire' || ball.mad.includes('magma')) rules.ignite(k.r, k.c);
        }
        if (colored) {
          ball.mutation = b.kind as 'fire' | 'ice' | 'heavy';
          if (b.kind === 'heavy') ball.pierce = HEAVY_PIERCE;
        }
        if (b.kind === 'push') ball.charged = true; // REQ-050
        if (madMeteor) return 'pass';
        if (heavyPierce) {
          ball.pierce -= 1;
          return 'pass';
        }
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
        const s = k.spider;
        if (!isNew || s.curl > 0) return 'reflect';
        s.hp -= 1;
        if (s.hp <= 0) {
          w.spiders = w.spiders.filter((x) => x !== s);
          ev.push({ type: 'spiderFall', x: s.x, y: s.y, spider: s.type });
        } else {
          s.curl = SPIDER_CURL_STEPS;
          ev.push({ type: 'spiderHit', id: s.id, hp: s.hp });
          if (isHot(ball)) {
            // A fire or Magma ball sets the spider on fire (REQ-054).
            if (s.burn === 0) ev.push({ type: 'spiderIgnite', id: s.id });
            s.burn = SPIDER_BURN_STEPS;
          }
        }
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
          ...ball, id: newId(w), vx: b.x, vy: b.y, contacts: ball.contacts.concat(k.id), passing: [], mad: ball.mad.slice(), steelIds: ball.steelIds.slice(),
          split: true, extra: true,
        };
        spawned.push(twin);
        ev.push({ type: 'split' });
      }
    },
    trigger(kind, k, ball, isNew): void {
      const cell = k.cell;
      if (!cell) return;
      if (kind === 'pickup' && isNew && cell.t === 'pickup') {
        w.grid[k.r][k.c] = null;
        w.volley += 1;
        ev.push({ type: 'pickup', r: k.r, c: k.c });
      } else if (kind === 'laser' && isNew && cell.t === 'laser') {
        cell.touched = true;
        rules.laser(k.r, k.c, cell.dir);
        rules.drain();
      } else if (kind === 'portal' && cell.t === 'portal' && ball.portalLock !== cell.id) {
        const partner = findPortalPartner(w, cell.id, cell.pair);
        if (!partner) return;
        const px = cellX(partner.c) + CELL / 2, py = cellY(partner.r) + CELL / 2;
        const off = PORTAL_R + ball.r + 1;
        ball.x = px + (ball.vx / BALL_SPEED) * off;
        ball.y = py + (ball.vy / BALL_SPEED) * off;
        ball.portalLock = partner.id;
        chargePortal(w, ball, cell.pair, { r: k.r, c: k.c }, partner, spawned, ev);
      }
    },
  };
}

/** The ball carries fire: a fire element or Magma madness (REQ-044, REQ-054). */
const isHot = (b: Ball): boolean => b.mutation === 'fire' || b.mad.includes('magma');

/** Bonus balls fly out of a point evenly in every direction, each `off` from it (REQ-052, REQ-055). */
function spray(w: World, x: number, y: number, off: number, n: number, lock: number | null, spawned: Ball[]): void {
  for (const d of evenDirs(n, w.rng.next() * 2 * PI)) {
    const b = makeBall(w, w.time);
    b.state = 'flying';
    b.extra = true;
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

/** A steel hit in a steel loop heats the steel from the 8th consecutive hit and blasts it on the 24th (REQ-055, DES-023). */
function heatSteel(w: World, ball: Ball, b: Block, r: number, c: number, spawned: Ball[], ev: GameEvent[]): void {
  ball.steel += 1;
  if (!ball.steelIds.includes(b.id)) ball.steelIds.push(b.id);
  if (ball.steel < STEEL_HEAT_FROM) { ball.boost = 1; return; } // also ends any portal charge
  if (ball.steel < STEEL_BLAST) {
    const level = ball.steel - STEEL_HEAT_FROM + 1;
    ball.boost = 1 + STEEL_BOOST * level;
    ev.push({ type: 'steelHeat', r, c, level });
    return;
  }
  const n = OVERLOAD_MULT * w.level.volley;
  w.grid[r][c] = null; // the only way a steel block is ever destroyed (REQ-016)
  spray(w, cellX(c) + CELL / 2, cellY(r) + CELL / 2, CELL / 2, n, null, spawned);
  ev.push({ type: 'steelBlast', r, c, n });
  ball.steel = 0;
  ball.steelIds = [];
  ball.boost = 1;
}

/** Heat level (0 = none) of each steel block by id: the longest steel run among flying balls that hit it. */
export function steelHeat(w: World): Map<number, number> {
  const out = new Map<number, number>();
  for (const b of w.balls) {
    if (b.state !== 'flying' || b.steel < STEEL_HEAT_FROM) continue;
    const lv = b.steel - STEEL_HEAT_FROM + 1;
    for (const id of b.steelIds) if (lv > (out.get(id) ?? 0)) out.set(id, lv);
  }
  return out;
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

export function findPortalPartner(w: World, id: number, pair: string): { r: number; c: number; id: number } | null {
  for (let r = 0; r < w.grid.length; r++)
    for (let c = 0; c < COLS; c++) {
      const cell = w.grid[r][c];
      if (cell && cell.t === 'portal' && cell.pair === pair && cell.id !== id) return { r, c, id: cell.id };
    }
  return null;
}

export { isBreakable };
