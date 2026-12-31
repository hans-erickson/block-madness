// Level report (REQ-077, DES-038, DEC-040): how much aim matters, how long players watch, and whether a
// long watch offers a second shot. Deterministic: fixed sample states and a fixed sweep of angles.
// --madness plays 24 model games a level instead, and flags one whose meter fills in too few of them (REQ-046).
// Usage: npm run report -- <dir> [NNN…] [--json] [--madness]     (dir: campaign | preview | . for the 50-level campaign)
import { isRescue } from '../src/sim/flock';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { cloneWorld } from '../src/sim/clone';
import { loadLevel } from '../src/sim/level';
import { playShot, replay, type Solution } from '../src/sim/replay';
import { overlaps } from '../src/sim/physics';
import { BALL_R, CELL, CHARGE_FROM_PASS, DT, LAUNCH_Y, PLANE_CH, W, cellX, cellY, breakableHp, breakablesIn, isBreakable, type GameEvent, type Level, type World } from '../src/sim/types';
import { createWorld, makeBall, swapPlanes } from '../src/sim/world';
import { Rng } from '../src/sim/rng';
import { clearRate } from './human';

/** Thresholds (DEC-040); calibrated on the pilot chapters against the user's play-test. */
export const LIMITS = { spread: 0.25, goodAims: 0.6, watch: 8, window: 3, overload: 0.05, gemRandom: 0.1, madness: 0.6, myriad: 2 } as const;
export type Flag = 'flat-aim' | 'long-watch' | 'plain-grid' | 'portal-loop' | 'easy-gem' | 'gem-sight' | 'rare-madness' | 'lone-chain';

export interface LevelReport {
  name: string;
  /** (best − median) / best damage over the angle sweep, averaged over the sample states. */
  spread: number;
  /** Share of angles within 20% of the best, averaged over the sample states. */
  goodAims: number;
  watchMean: number;
  watchMax: number;
  /** Mutual levels only: share of sampled shots still flying after LIMITS.window seconds. */
  window: number | null;
  /**
   * Share of sampled shots with a portal loop: a portal pair overloaded, or a tornado came for a ball
   * that was charging a pair (it ends loops before they overload, REQ-079); meant to be rare.
   */
  overload: number;
  /** Gem levels only: share of random-play games (GEM_GAMES, aims uniform 15°–165°) that take the gem. */
  gemRandom: number | null;
  mechanics: string[];
  /** Chain blocks with no chain block beside them, as "r13c6" ("B r13c6" on the back board). */
  loneChains: string[];
  flags: Flag[];
  waived: Flag[];
}

const ANGLES = Array.from({ length: 33 }, (_, i) => 10 + 5 * i);
const dir = (deg: number): [number, number] => {
  const a = (deg * Math.PI) / 180;
  return [Number(Math.cos(a).toFixed(6)), Number((-Math.sin(a)).toFixed(6))];
};
/** What is left to break, as the player model measures it (HP + 2 per block). */
const portals = (w: World) => {
  let n = 0;
  for (const row of [...w.grid, ...(w.back?.grid ?? [])]) for (const c of row) if (c?.t === 'portal') n++;
  return n;
};
const left = (w: World) => {
  let s = 0;
  for (const row of [...w.grid, ...(w.back?.grid ?? [])]) for (const c of row) s += breakableHp(c) + 2 * breakablesIn(c);
  return s;
};

/**
 * Chain blocks with no chain block up, down, left, or right of them, as "r13c6" ("B r13c6" on the back board):
 * breaking one passes no damage on (REQ-027), so it is only a plain block with a chain drawn on it (REQ-077).
 */
export function loneChains(L: Pick<Level, 'rows' | 'back' | 'lowestRow'>): string[] {
  const out: string[] = [];
  for (const [board, rows] of [['', L.rows], ['B ', L.back]] as const) {
    if (!rows) continue;
    const chain = (i: number, j: number) => { const t = rows[i]?.[j]; return t?.t === 'block' && t.kind === 'chain'; };
    rows.forEach((row, i) => row.forEach((_, j) => {
      if (chain(i, j) && !chain(i - 1, j) && !chain(i + 1, j) && !chain(i, j - 1) && !chain(i, j + 1)) out.push(`${board}r${L.lowestRow + rows.length - 1 - i}c${j}`);
    }));
  }
  return out;
}

export function mechanicsOf(L: Level): string[] {
  const m = new Set<string>();
  for (const row of [...L.rows, ...(L.back ?? [])]) for (const t of row) {
    if (t.t === 'empty') continue;
    if (t.t === 'block') for (const h of [t, 'other' in t ? t.other : undefined]) {
      if (!h) continue;
      if (h.slope !== undefined) m.add(h.kind === 'steel' || h.steel ? 'angledSteel' : 'halfBlock');
      if ('hidesSpinner' in h && h.hidesSpinner) m.add('spinner');
      else if (h.steel) m.add(({ fire: 'steelFire', ice: 'steelIce', heavy: 'steelHeavy', flare: 'steelFlare' } as Record<string, string>)[h.kind] ?? (h.slope !== undefined ? 'steelPush' : 'rotorSteel'));
      else if (h.kind !== 'std' && !(h.kind === 'steel' && h.slope !== undefined)) m.add(h.kind);
    }
    else if (t.t === 'door' && t.pole) m.add('filter');
    else if (t.t === 'door' && t.and) m.add('twoKeyDoor');
    else if (t.t === 'well' && t.pole) m.add('magnet');
    else if (t.t === 'pickup' && t.pole) m.add('polarity');
    else if (t.t === 'switch') m.add(t.ch === PLANE_CH ? 'planeSwitch' : t.timer ? 'timer' : t.fuse ? 'fuse' : 'switch');
    else m.add(t.t);
    if (t.t === 'block' && t.tough) m.add('plated');
    if (t.t === 'block' && t.pole) m.add('polarity');
  }
  for (const w of L.walls) { m.add(`wall:${w.axis}`); if (w.ch) m.add('wallSwitch'); }
  if ([...L.rows, ...(L.back ?? [])].flat().some((t) => t.t === 'block' && t.key)) m.add('key');
  if (L.paddles) m.add('paddle');
  if (L.birds) m.add('bird');
  for (const s of L.spiders) m.add(`spider:${s.type}`);
  if (L.back) m.add('planes');
  if (L.midnight) m.add('midnight');
  const mad = Array.isArray(L.madness) ? L.madness : [L.madness];
  for (const k of mad) if (k) m.add(`madness:${k}`);
  return [...m].sort();
}

/** Pieces that shape the balls' paths (REQ-076): a level with none of them is an open field. */
const SHAPERS = ['steel', 'angledSteel', 'halfBlock', 'rotor', 'rotorSteel', 'bumper', 'portal', 'gate', 'accel', 'well', 'emag', 'paddle', 'door', 'twoKeyDoor', 'filter', 'magnet', 'tunnel', 'channel', 'spinner', 'planes'];
const shapes = (m: string) => SHAPERS.includes(m) || m.startsWith('wall:');

const hasMutual = (L: Level) => L.madness === 'myriad' || (Array.isArray(L.madness) ? L.madness : [L.madness]).includes('mutual');

/** The states the report samples: the start, and before shots 2, ⌈s/2⌉, and s−1 of the solution. */
function samples(L: Level, sol?: Solution): World[] {
  const out = [createWorld(L)];
  const s = sol?.shots.length ?? 0;
  for (const k of [...new Set([2, Math.ceil(s / 2), s - 1])].filter((k) => k >= 2 && k <= s).sort((a, b) => a - b)) {
    const w = replay(L, { shots: sol!.shots.slice(0, k - 1) }).world;
    if (w.phase === 'aiming') out.push(w);
  }
  return out;
}

const GEM_GAMES = 100;
const hasGemBlock = (L: Level) => [...L.rows, ...(L.back ?? [])].some((row) => row.some((t) => t.t === 'block' && t.kind === 'gem'));

/** How often a player who aims at random takes the gem (REQ-074: a gem should take intent). */
export function gemRandomRate(L: Level, games = GEM_GAMES): number {
  const rng = new Rng(11);
  let got = 0;
  for (let g = 0; g < games; g++) {
    const w = createWorld(L);
    for (let s = 0; s < 25 && w.phase === 'aiming' && !w.gemTaken; s++) {
      const a = ((15 + 150 * rng.next()) * Math.PI) / 180;
      playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, 240 * 30);
    }
    if (w.gemTaken) got++;
  }
  return got / games;
}

/**
 * Gem sight (REQ-076, DES-038, DEC-044): can a ball fired straight from the launch line reach the gem?
 * Breakable blocks are taken away (they may be broken by the time it matters), and the board is checked
 * at every advance until the gem would reach the fail line. A ray stops at anything solid or teleporting,
 * a side wall, or the ceiling; pickups, lasers, and wells don't stop it.
 */
export function gemInSight(L: Level): boolean {
  const w0 = createWorld(L);
  // A gem on the back plane counts only if a plane switch lets shots start there (REQ-067).
  if (w0.back?.grid.some((row) => row.some((c) => c?.t === 'block' && c.kind === 'gem'))) {
    if (!L.rows.flat().some((t) => t.t === 'switch' && t.ch === PLANE_CH)) return false;
    swapPlanes(w0);
  }
  const grid: World['grid'] = w0.grid.map((row) => row.map((c) => (isBreakable(c) ? null : c)));
  const gemRow = grid.findIndex((row) => row.some((c) => c?.t === 'block' && c.kind === 'gem'));
  if (gemRow < 0) return false;
  const gemCol = grid[gemRow].findIndex((c) => c?.t === 'block' && c.kind === 'gem');
  const y0 = LAUNCH_Y - BALL_R - 0.5;
  // Rays aim at a 5 × 5 grid of points over the gem cell, grown by the ball's radius, from every 4 units
  // of the launch line: a straight shot that reaches the gem passes close to one of them.
  const offs = [-0.5, -0.25, 0, 0.25, 0.5].map((f) => f * (CELL + BALL_R));
  // Rows advance only while the level lasts: once the highest block reaches the red line the level is over,
  // so steel below a vault cannot scroll away first (REQ-074). Vines and spiders make new blocks, so a level
  // with them gets no such limit.
  let last = Infinity;
  if (!w0.grid.flat().some((c) => c?.t === 'block' && c.kind === 'spread') && !w0.spiders.length && !w0.back?.spiders.length) {
    last = 0;
    for (const g of [w0.grid, w0.back?.grid ?? []]) g.forEach((row, r) => { if (row.some(isBreakable)) last = Math.max(last, r); });
  }
  for (let a = 0; gemRow - a >= 1 && a < last; a++) {
    const w = { ...w0, grid: grid.slice(a) };
    const ball = { ...makeBall(w, 0), x: 0, y: 0 };
    const gx = cellX(gemCol) + CELL / 2, gy = cellY(gemRow - a) + CELL / 2;
    for (let x = BALL_R; x <= W - BALL_R; x += 4) {
      for (const ox of offs) for (const oy of offs) {
        const tx = gx + ox, ty = gy + oy;
        const len = Math.hypot(tx - x, ty - y0);
        const ang = (Math.atan2(y0 - ty, tx - x) * 180) / Math.PI;
        if (ang < 5 || ang > 175) continue; // steeper than the launcher allows
        const dx = ((tx - x) / len) * 3, dy = ((ty - y0) / len) * 3;
        ball.x = x; ball.y = y0;
        for (let s = 0; s * 3 < len + CELL; s++) {
          ball.x += dx; ball.y += dy;
          if (ball.x < BALL_R || ball.x > W - BALL_R || ball.y < BALL_R) break;
          const hits = overlaps(w, ball).filter((f) => f.kind !== 'pickup' && f.kind !== 'laser');
          if (!hits.length) continue;
          if (hits.some((f) => f.k.cell?.t === 'block' && f.k.cell.kind === 'gem')) return true;
          break;
        }
      }
    }
  }
  return false;
}

/**
 * How often the player model gets its madness: the share of games with at least one, and the mean number a game.
 * `rare` when under 60% of games have one, or a Myriad level averages fewer than two (REQ-046, REQ-047).
 */
export function madnessRate(L: Level, trials = 24): { meter: number; mads: number; rate: number; rare: boolean } {
  const { meter, mads, rate } = clearRate(L, { trials });
  return { meter, mads, rate, rare: meter < LIMITS.madness || (L.madness === 'myriad' && mads < LIMITS.myriad) };
}

export function reportLevel(L: Level, sol?: Solution): LevelReport {
  let spread = 0, good = 0, watchSum = 0, watchMax = 0, long = 0, n = 0, over = 0;
  const states = samples(L, sol);
  for (const w0 of states) {
    const before = left(w0);
    const dmg: number[] = [];
    for (const deg of ANGLES) {
      const w = cloneWorld(w0);
      const t0 = w.time, p0 = portals(w0);
      let looped = false;
      const watch = (ev: GameEvent[]) => {
        if (looped || !ev.some(isRescue)) return;
        const ids = new Set(w.tornado?.targets ?? w.flock?.birds.flatMap((d) => d.target ?? []));
        looped = w.balls.some((b) => ids.has(b.id) && b.passes >= CHARGE_FROM_PASS);
      };
      playShot(w, { dir: dir(deg) }, 1, undefined, true, undefined, watch);
      if (looped || portals(w) < p0) over++;
      dmg.push(w.phase === 'cleared' ? before : Math.max(0, before - left(w)));
      const t = (w.time - t0) * DT;
      watchSum += t; watchMax = Math.max(watchMax, t); n++;
      if (t >= LIMITS.window) long++;
    }
    const sorted = [...dmg].sort((a, b) => a - b), best = sorted[sorted.length - 1], median = sorted[Math.floor(sorted.length / 2)];
    spread += best > 0 ? (best - median) / best : 0;
    good += best > 0 ? dmg.filter((d) => d >= 0.8 * best).length / dmg.length : 1;
  }
  spread /= states.length; good /= states.length;
  const watchMean = watchSum / n;
  const mechanics = mechanicsOf(L);
  const decision = hasMutual(L) || ['switch', 'planeSwitch', 'timer', 'fuse'].some((m) => mechanics.includes(m));
  const flags: Flag[] = [];
  if (spread < LIMITS.spread || good > LIMITS.goodAims) flags.push('flat-aim');
  if (watchMean > LIMITS.watch && !decision) flags.push('long-watch');
  if (!mechanics.some(shapes)) flags.push('plain-grid');
  if (over / n > LIMITS.overload) flags.push('portal-loop');
  const gemRandom = hasGemBlock(L) ? gemRandomRate(L) : null;
  if (gemRandom !== null && gemRandom > LIMITS.gemRandom) flags.push('easy-gem');
  if (gemRandom !== null && gemInSight(L)) flags.push('gem-sight');
  const lone = loneChains(L);
  if (lone.length) flags.push('lone-chain');
  const waived = flags.filter((f) => L.waive?.[f]);
  return { name: L.name, spread, goodAims: good, watchMean, watchMax, window: hasMutual(L) ? long / n : null, overload: over / n, gemRandom, mechanics, loneChains: lone, flags, waived };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  // Imported only here: it loads every level set and the effects viewer's entries.
  if (args.includes('--preview-only')) { (await import('./pieces')).printPreviewOnly(); process.exit(0); }
  const json = args.includes('--json');
  const [set = 'campaign', ...only] = args.filter((a) => !a.startsWith('--'));
  const d = join(import.meta.dirname, '../src/levels', set === '.' ? '' : set);
  const files = readdirSync(d).filter((f) => /^\d{2,3}\.json$/.test(f) && (!only.length || only.includes(f.replace('.json', '')))).sort();
  let bad = 0;
  const all: Record<string, LevelReport> = {};
  for (const f of files) {
    const id = f.replace('.json', '');
    const L = loadLevel(JSON.parse(readFileSync(join(d, f), 'utf8')));
    if (args.includes('--madness')) {
      const m = madnessRate(L), waived = !!L.waive?.['rare-madness'];
      if (m.rare && !waived) bad++;
      console.log(`${id} ${L.name.padEnd(18)} madness in ${(100 * m.meter).toFixed(0).padStart(3)}% of games, ${m.mads.toFixed(1)} a game; cleared ${(100 * m.rate).toFixed(0)}%  ${m.rare ? (waived ? 'rare-madness (waived)' : 'rare-madness') : 'ok'}`);
      continue;
    }
    const solPath = join(d, `${id}.solution.json`);
    const sol = existsSync(solPath) ? (JSON.parse(readFileSync(solPath, 'utf8')) as Solution) : undefined;
    const r = reportLevel(L, sol);
    all[id] = r;
    const open = r.flags.filter((x) => !r.waived.includes(x));
    if (open.length) bad++;
    if (!json) {
      const fl = r.flags.map((x) => (r.waived.includes(x) ? `${x} (waived)` : x)).join(', ') || 'ok';
      console.log(`${id} ${r.name.padEnd(18)} spread ${r.spread.toFixed(2)}  good ${(100 * r.goodAims).toFixed(0).padStart(3)}%  ` +
        `watch ${r.watchMean.toFixed(1)}s (max ${r.watchMax.toFixed(1)}s)` + (r.window === null ? '' : `  window ${(100 * r.window).toFixed(0)}%`) +
        (r.overload ? `  overload ${(100 * r.overload).toFixed(0)}%` : '') +
        (r.gemRandom === null ? '' : `  gem by chance ${(100 * r.gemRandom).toFixed(0)}%`) +
        `  [${fl}]  ${r.mechanics.join(' ')}` + (r.loneChains.length ? `  lone chain blocks: ${r.loneChains.join(' ')}` : ''));
    }
  }
  if (json) console.log(JSON.stringify(all, null, 1));
  else console.log(`${files.length} levels, ${bad} with unwaived flags`);
  process.exit(bad ? 1 : 0);
}
