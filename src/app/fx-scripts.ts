// Effects-viewer scripts (REQ-053, DES-022). DOM-free: each entry stages a small world and says
// which events to play and how long to run the simulation afterwards. Only the viewer imports
// this module, so it is not part of the production build (DEC-020).
import { loadLevel } from '../sim/level';
import { Rules } from '../sim/rules';
import { fire, step } from '../sim/sim';
import { RELEASE_STEPS } from '../sim/tornado';
import {
  BALL_R, CELL, CELL_INSET, COLS, EXPERIMENTAL_MADNESS, FROZEN_SHOTS, MADNESS_ORDER, SPIDER_R, SPIDER_TYPES, TRAP_HITS, cellX, cellY, typeWebHp,
  type Block, type FlockKind, type GameEvent, type MadnessKind, type SpiderType, type TornadoCross, type World,
} from '../sim/types';
import { addWeb, createWorld, makeBall, newId } from '../sim/world';
import { EFFECTS, type EventType } from './fx';
import { MADNESS_NAME, combinedMadnessText, madnessText } from './madness';

/** Viewer playback speed (REQ-053): slider positions are log2 of the speed, from 1/8 (left) to 1 (right), in half steps. */
export const SPEED_MIN_LOG2 = -3;
export const speedAt = (log2: number): number => 2 ** Math.min(0, Math.max(SPEED_MIN_LOG2, log2));
/** "×1", "×0.71", "×0.5", "×0.125". */
export const speedLabel = (v: number): string => (v === 1 ? '×1' : `×${Number(v.toFixed(v < 0.2 ? 3 : 2))}`);

export interface Staged {
  world: World;
  /** Events to play at once (their visuals and sounds). */
  events: GameEvent[];
  /** Seconds of simulation to run afterwards, playing the events it produces. */
  simulate: number;
  /** Fire the Mutual reserve this many seconds into the simulation. */
  mutualAt?: number;
  /** Fire again along this aim whenever the shot ends, until `simulate` runs out. */
  again?: { x: number; y: number };
  /** Madness announcement: meters to flash and the message to show. */
  madness?: { kinds: MadnessKind[]; text: string };
}

export interface ViewerEntry {
  id: string;
  name: string;
  /** The registry event this entry shows (absent for announcement-only entries). */
  event?: EventType;
  stage(): Staged;
}

/** A row padded to 15 tokens with empty cells. */
const padRow = (r: string) => {
  const t = r.trim().split(/\s+/);
  while (t.length < COLS) t.push('.');
  return t.join(' ');
};

/** A 15-column stage: rows listed top to bottom, the last one at visible row `lowest`. */
function stage(rows: string[], opts: Record<string, unknown> = {}): World {
  const pad = padRow;
  return createWorld(loadLevel({
    id: 'fx', name: 'Effects', seed: 7, volley: 6, stars: { three: 5, two: 10 }, lowestRow: 6,
    ...opts, rows: rows.map(pad),
  }));
}

/** A tunnel walled in by steel, and the closed vault it leads to on the board behind (REQ-107). */
const SMUGGLE_FRONT = ['8 8 8 . . . . . . . . . 8 8 8', '8 8 . . . . # ^ # . . . . 8 8', '. . . . . . # T # . . . . . .', '. . . . . . # # # . . . . . .', '.'];
const SMUGGLE_BACK = ['. . . # # # # # # # # # . . .', '. . . # 6 6 6 . 6 6 6 # . . .', '. . . # 6 . . . . . 6 # . . .', '. . . # 6 . . . . . 6 # . . .', '. . . # # # # # # # # # . . .'];
/** A house front with two attic windows (tunnels), and the attic under its roof on the board behind (REQ-105). */
const ATTIC_FRONT = ['.', '. 6 6 . . . . . . . . . 6 6', '. 6 6 . . . . . . . . . 6 6', '. . . . . T . . . T', '.', '. . . . S1', '.', '. . . . . . . F'];
const ATTIC_BACK = ['. . . . . . . #', '. . . . . . # B@1 #', '. . . . . # 5 . 5 #', '. . . . # . . . . . #', '. . . # 5 . . 5 . . 5 #', '. . # . . . . . . . . . #', '. . # # . . . . . . . # #', '.'];
/** A small Jailbreak (IDEA-043): webs in the blocks, the shrikes' cage under them, its switch in a steel box, and the magpie's switch in reach. */
const JAILBREAK = ['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '9 9 9 . 9 9 9 . 9 9 9 . 9 9 9', '.', '.', '. . . . . . K@2 K@2 K@2', '. # # #', '. # S2 #', '. # # #', '. . . . . . . S1 . . . . K@1'];
const BASE = [
  '. . . 6 6 6 6 6 6 6 6 6 . . .',
  '. . . 4 4 4 4 4 4 4 4 4 . . .',
  '. . . . . . . . . . . . . . .',
  '. . . 2 2 2 . . . 2 2 2 . . .',
];
const base = (opts: Record<string, unknown> = {}) => stage(BASE, opts);
const at = (r: number, c: number) => ({ x: cellX(c) + CELL / 2, y: cellY(r) + CELL / 2 });
/** Unit direction from the launcher toward cell (r, c). */
function toward(w: World, r: number, c: number) {
  const p = at(r, c), dx = p.x - w.launcherX, dy = p.y - 1040;
  const l = Math.hypot(dx, dy);
  return { x: dx / l, y: dy / l };
}

/** Put a web block with its spider at (r, c), holding `held` balls. */
const stageWeb = (w: World, r: number, c: number, type: SpiderType, held: number): number => addWeb(w, r, c, type, typeWebHp(type, 8), held);

/** Apply damage through the real rules pipeline and return its events. */
function damage(w: World, r: number, c: number, n: number): GameEvent[] {
  const ev: GameEvent[] = [];
  const rules = new Rules(w, ev);
  rules.damage(r, c, n, 'ball');
  rules.drain();
  return ev;
}

/** Straight up (never exactly vertical). */
const UP = { x: 0.0001, y: -1 };
/** Fire the volley one ball every 0.8 s, so the shot lasts and the walls keep moving. */
function drip(w: World, dir: { x: number; y: number }): GameEvent[] {
  const ev = fire(w, dir);
  w.balls.forEach((b, i) => { b.fireAt = w.time + 1 + i * 192; });
  return ev;
}
/** Let the walls move for a while before the shot. */
function pause(w: World, seconds: number): void {
  const b = { ...makeBall(w, 1e9), state: 'queued' as const };
  w.phase = 'flying';
  w.balls.push(b);
  for (let i = 0; i < seconds * 240; i++) step(w);
  w.balls = [];
  w.phase = 'aiming';
}

const flying = (w: World) => { w.phase = 'flying'; return w; };

/** One ball after another, each rising straight up column `cols[i]`, slightly off its middle. */
function rising(w: World, cols: number[], gap = 90): World {
  flying(w);
  cols.forEach((c, i) => w.balls.push({ ...makeBall(w, 1 + i * gap), state: 'queued', x: cellX(c) + CELL / 2 + 2, y: 1040, vx: 0, vy: -1500 }));
  return w;
}

/** Column 1 holds a portal at rows 15 and 3 and a bumper at row 1: a ball dropped in loops. */
function portalLoop(): World {
  const rows: string[] = [];
  for (let r = 16; r >= 1; r--) rows.push(r === 15 || r === 3 ? '. Pa' : r === 1 ? '. O' : r === 9 ? '. . . . . 99 99 99 99 99 99' : '.');
  const w = stage(rows, { lowestRow: 1, volley: 2 });
  flying(w);
  w.balls.push({
    id: newId(w), x: cellX(1) + CELL / 2, y: cellY(2) + CELL / 2, vx: 0, vy: -1500, state: 'flying', fireAt: 0,
    split: false, extra: false, charged: false, mutation: null, pierce: 0, r: 7, mad: [], meteor: 0, contacts: [], passing: [], portalLock: null,
    passes: 0, lastPair: null, boost: 1, twin: false, mutual: false, accel: 1,
  });
  return w;
}

const MADNESS_KINDS: MadnessKind[] = [...MADNESS_ORDER, ...EXPERIMENTAL_MADNESS];

/** A field of 3-HP blocks with gaps, for watching each madness type act on blocks. */
const MAD_FIELD = [
  '. . 3 3 3 3 3 . 3 3 3 3 3 . .',
  '. . 3 3 3 3 3 . 3 3 3 3 3 . .',
  '.',
  '. . . . 3 3 . . . 3 3 . . . .',
  '.',
  '. 3 3 . . . . . . . . . 3 3 .',
];

/** A madness volley of type k fired into MAD_FIELD (REQ-024, REQ-063): the type's real effect on blocks. */
function madnessInAction(k: MadnessKind): ViewerEntry {
  return {
    id: `madnessAction-${k}`, event: k === 'mutual' ? 'mutualFire' : 'madness', name: `${MADNESS_NAME[k]} madness in action`,
    stage: () => {
      // Moonlight shows only in the dark (REQ-102).
      // Mirror World needs a second board (its twins play there).
      const w = stage(MAD_FIELD, { madness: k, volley: 8, lowestRow: 7, ...(k === 'moonlight' ? { midnight: true } : {}),
        ...(k === 'mirrorBack' ? { back: MAD_FIELD.map((_, i) => padRow(i === 0 ? '. 6 6 6 6 6 . . . 6 6 6 6 6 .' : '.')) } : {}) });
      w.launcherX = cellX(7) + CELL / 2;
      if (k === 'mutual') w.mutual.held = true;
      else w.meters[0].ready = true;
      const ev = fire(w, { x: 0.28, y: -0.96 });
      return {
        world: w, events: ev, simulate: 4, mutualAt: k === 'mutual' ? 0.6 : undefined,
        madness: { kinds: [k], text: madnessText(k, k) },
      };
    },
  };
}

/**
 * Three balls trapped between steel (one about to give up, two idle long enough to ride along) and
 * blocks below; the tornado sweeps in, takes them, carries them clear, and flings them out (REQ-079).
 */
function tornadoStage() {
    // REQ-079: three balls trapped between steel (one about to give up, two idle long enough to ride
    // along) and blocks below; the tornado sweeps in, takes them, carries them clear, and flings them out.
    const w = flying(stage(['. . . . . . . #', '.', '.', '.', '. . . . . . . #', '.', '.', '3 3 . . 3 3 . . . 3 3 . . 3 3', '2 2 2 . . . 2 2 2 . . . 2 2 2'], { volley: 3, lowestRow: 2, madness: 'magma' }));
    w.balls.push(
      { ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2, y: cellY(8) + CELL / 2, vx: 0, vy: -1500, idle: RELEASE_STEPS - 30, idleHits: TRAP_HITS, mad: ['magma'] },
      { ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2 + 6, y: cellY(9) + CELL / 2, vx: 0, vy: 1500, idle: 6 * 240, idleHits: TRAP_HITS },
      { ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2 - 6, y: cellY(7) + CELL / 2, vx: 0, vy: -1500, idle: 6 * 240, idleHits: TRAP_HITS },
    );
    return { world: w, events: [], simulate: 6 };
  }

/**
 * Four balls trapped on the emptied board behind, with blocks left only on the board in front: the tornado
 * takes them across in one of three ways (REQ-099). The stage is the same for all three, to compare them.
 */
function crossStage(cross: TornadoCross, rescue?: FlockKind): Staged {
  const back = ['. . . . # . .', '.', '.', '.', '. . . . # . .', '.', '.', '.', '.', '.'].map(padRow);
  const w = flying(stage(['.', '.', '. . . . . . . . . . . T', '.', '.', '.', '.', '3 3 . . 3 3 . . . 3 3 . . 3 3', '2 2 2 . . . 2 2 2 . . . 2 2 2', '.'], { volley: 4, lowestRow: 5, back, cross, ...(rescue ? { rescue } : {}) }));
  for (let i = 0; i < 4; i++) {
    w.balls.push({ ...makeBall(w, 0), state: 'flying', plane: 1, x: cellX(4) + CELL / 2 - 9 + i * 6, y: cellY(12) + CELL / 2 + (i - 1.5) * 20, vx: 0, vy: i % 2 ? 1500 : -1500, idle: i ? 6 * 240 : RELEASE_STEPS - 120, idleHits: TRAP_HITS });
  }
  return { world: w, events: [], simulate: 8 };
}

/**
 * `n` balls trapped in a closed steel room, some bouncing up and down and some across, and blocks below: a flock
 * takes one each to different places (REQ-143).
 */
function flockStage(rescue: FlockKind, n: number): Staged {
  const w = flying(stage(['. . . # # # # # . . .', '. . . # . . . # . . .', '. . . # . . . # . . .', '. . . # # # # # . . .', '.', '.', '4 4 . . 4 4 . . . 4 4 . . 4 4', '3 3 3 . . . 3 3 3 . . . 3 3 3', '.'], { volley: n, lowestRow: 4, rescue, ...(rescue === 'bats' ? { midnight: true } : {}) }));
  for (let i = 0; i < n; i++) {
    const v = i % 2 ? { vx: 1100, vy: 1000 } : { vx: -700, vy: 1300 };
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(4) + CELL / 2 + ((i * 2) % 5) * 0.5 * CELL, y: cellY(i % 2 ? 11 : 10) + CELL / 2, ...v, idle: i ? 6 * 240 : RELEASE_STEPS - 120, idleHits: TRAP_HITS });
  }
  return { world: w, events: [], simulate: 7 };
}

export const VIEWER: ViewerEntry[] = [
  { id: 'launch', event: 'launch', name: 'Launch', stage: () => { const w = base(); return { world: w, events: fire(w, toward(w, 6, 7)), simulate: 2 }; } },
  { id: 'hit', event: 'hit', name: 'Block hit', stage: () => { const w = base({ volley: 1 }); return { world: w, events: fire(w, toward(w, 6, 4)), simulate: 1.2 }; } },
  { id: 'dmg', event: 'dmg', name: 'Damage number', stage: () => { const w = base(); return { world: w, events: [{ type: 'dmg', r: 8, c: 7, amount: 3 }, { type: 'dmg', r: 8, c: 5, amount: 1 }], simulate: 0 }; } },
  { id: 'break', event: 'break', name: 'Block break', stage: () => { const w = base(); return { world: w, events: damage(w, 6, 4, 9), simulate: 0 }; } },
  { id: 'pickup', event: 'pickup', name: '+1 ball pickup', stage: () => {
    const w = stage([...BASE.slice(0, 3), '. . . . . . . + . . . . . . .'], { volley: 1 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 1.5 };
  } },
  { id: 'bonusCoin', event: 'bonusCoin', name: 'Bonus coin', stage: () => {
    const w = stage([...BASE.slice(0, 3), '. . . . . . . M . . . . . . .'], { volley: 1 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 1.5 };
  } },
  { id: 'bomb', event: 'bomb', name: 'Bomb', stage: () => {
    const w = stage(['. . . 6 6 6 6 6 6 6 6 6', '. . . 4 4 4 b1 4 4 4 4 4', '. . . . . . . . . . .', '. . . 2 2 2 . . . 2 2 2']);
    return { world: w, events: damage(w, 8, 6, 1), simulate: 0 };
  } },
  { id: 'laser', event: 'laser', name: 'Line laser', stage: () => {
    const w = stage([...BASE.slice(0, 2), '. . . . . . . L- . . . . . . .', BASE[3]], { volley: 1 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 1.2 };
  } },
  { id: 'web', event: 'web', name: 'Spider spins a web', stage: () => {
    const w = base();
    const id = stageWeb(w, 7, 7, 'standard', 0);
    return { world: w, events: [{ type: 'web', webId: id }], simulate: 0 };
  } },
  { id: 'capture', event: 'capture', name: 'Web captures a ball', stage: () => {
    const w = base({ volley: 3 });
    stageWeb(w, 7, 7, 'standard', 0);
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 2 };
  } },
  ...(['small', 'standard', 'large'] as SpiderType[]).map((type): ViewerEntry => ({
    id: `webBreak-${type}`, event: 'webBreak', name: `Web break (${type} spider)`, stage: () => {
      const w = flying(base());
      const id = stageWeb(w, 7, 7, type, SPIDER_TYPES[type].capture);
      const ev: GameEvent[] = [];
      const rules = new Rules(w, ev);
      rules.damageWeb(id, 999);
      rules.drain();
      return { world: w, events: ev, simulate: 1.6 };
    },
  })),
  { id: 'largeWeb', event: 'web', name: 'Large spider web', stage: () => {
    const w = base();
    const id = stageWeb(w, 7, 7, 'large', 3);
    return { world: w, events: [{ type: 'web', webId: id }], simulate: 0 };
  } },
  { id: 'spiderFall', event: 'spiderFall', name: 'Spiders fall, and pay mad money if they had no web yet', stage: () => {
    const w = base();
    const ev: GameEvent[] = (['small', 'standard', 'large'] as SpiderType[]).map((s, i) => ({ type: 'spiderFall', x: cellX(4 + i * 3) + CELL / 2, y: cellY(14), spider: s, pays: true }));
    return { world: w, events: ev, simulate: 0 };
  } },
  { id: 'spiderHit', event: 'spiderHit', name: 'Spider hit', stage: () => {
    // A spider crawling on top of the blocks; a ball drops onto it from above, and it curls up.
    const w = flying(base({ volley: 1 }));
    const t = SPIDER_TYPES.standard;
    const lane = 10, x = cellX(5) + CELL / 2;
    w.spiders.push({
      id: newId(w), type: 'standard', col: 5, x, y: cellY(lane) + CELL + CELL_INSET - SPIDER_R, state: 'crawling',
      webHp: 8, capture: t.capture, webId: null, lane, dir: 1, hp: t.hp, curl: 0,
    });
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: x + 20, y: cellY(15), vx: -100, vy: 1497 });
    return { world: w, events: [], simulate: 2.4 };
  } },
  { id: 'release', event: 'release', name: 'Captured balls released', stage: () => {
    const w = flying(base());
    const id = stageWeb(w, 7, 7, 'large', 8);
    const ev: GameEvent[] = [];
    const rules = new Rules(w, ev);
    rules.damageWeb(id, 999);
    rules.drain();
    return { world: w, events: ev.filter((e) => e.type === 'release' || e.type === 'webBreak'), simulate: 1.6 };
  } },
  { id: 'portalCharge', event: 'portalCharge', name: 'Portal charge', stage: () => ({ world: portalLoop(), events: [], simulate: 1.6 }) },
  { id: 'overload', event: 'overload', name: 'Overload', stage: () => ({ world: portalLoop(), events: [], simulate: 4 }) },
  // New mechanics (REQ-056..REQ-060), shown here and in the showcase level only.
  { id: 'accel', event: 'accel', name: 'Accelerator bumper', stage: () => {
    const w = stage(['. . . . . . . 9 . . . . . . .', '.', '.', '.', '. . . . . . . A'], { volley: 4, lowestRow: 8 });
    w.launcherX = cellX(7) + CELL / 2 + 6;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 2.5 };
  } },
  { id: 'grow', event: 'grow', name: 'Mega block grows a ball', stage: () => {
    const w = stage(['. . . . . . . m9'], { volley: 3, lowestRow: 10 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 1.8 };
  } },
  { id: 'giga', event: 'grow', name: 'A Mega ball hits a mega block and turns Giga', stage: () => {
    // REQ-058: a Mega ball meets a mega block, turns Giga: same size, brighter, and hits for 4.
    // The ball starts between them, moving down onto the mega block, and bounces up into the 30.
    const w = flying(stage(['. . . . . . . 30', '.', '.', '. . . . . . . m9'], { volley: 1, lowestRow: 8 }));
    w.balls.push({ ...makeBall(w, 0), state: 'flying', mad: ['mega'], r: 2 * BALL_R, x: cellX(7) + CELL / 2, y: cellY(10), vx: 0, vy: 1500 });
    return { world: w, events: [], simulate: 2.5 };
  } },
  { id: 'shatter', event: 'shatter', name: 'Frozen blocks shatter in a chain', stage: () => {
    // REQ-030: a row of frozen 2-HP blocks; one breaks and the shatter runs along the row.
    const w = stage(['. . . 2 2 2 2 2 2 2 2 2'], { volley: 1, lowestRow: 8 });
    for (const row of w.grid) for (const c of row) if (c && c.t === 'block') c.frozen = 1;
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 2 };
  } },
  { id: 'crumble', event: 'crumble', name: 'A heavy ball smashes through blocks, which crumble', stage: () => {
    // REQ-030: a heavy ball smashes up a column of blocks; each cracks and sheds rubble.
    const w = flying(stage(['. . . . . . . 9', '. . . . . . . 9', '. . . . . . . 1', '. . . . . . . 9'], { volley: 1, lowestRow: 8 }));
    w.balls.push({ ...makeBall(w, 0), state: 'flying', mutation: 'heavy', pierce: 3, x: cellX(7) + CELL / 2, y: cellY(4), vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 2 };
  } },
  { id: 'angled', name: 'Angled steel turns balls sideways', stage: () => {
    // REQ-084: all four orientations; a volley fired straight up meets ◤ and leaves to the right, into
    // a ◢ that sends it back down.
    const w = stage(['. . . . . . . . . . . . 9 9 9', '. . . ◣ . ◢ . . . . . . 9 9 9', '. . . . . . . . . . . . ◢ . .', '.', '. . . ◤ . ◥ . ◤ . . . . . . .'], { volley: 5, lowestRow: 9 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 3 };
  } },
  { id: 'halfBlock', name: 'A half block turns balls sideways until it breaks', stage: () => {
    // REQ-141: the first balls leave ◤ to the right; once it is gone, the rest fly on to the block above.
    const w = stage(['. . . . . . . 9', '.', '. . . . . . . 4◤ . . . 9'], { volley: 10, lowestRow: 9 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 4 };
  } },
  { id: 'halfPair', name: 'Two half blocks share a square, each with its own HP', stage: () => {
    // The lower half breaks first, and uncovers the slope of the upper one.
    const w = stage(['. . . . . . . 9', '.', '. . . 9 . . . 4◥3◣ . . . 5◤12◢'], { volley: 14, lowestRow: 9 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 5 };
  } },
  { id: 'halfDiamond', name: 'A shell of half blocks breaks open', stage: () => {
    const w = stage(['. . . . . . 20◢ 24 24 20◣', '. . . . . . 24 + + 24', '. . . . . . 20◥ 24 24 20◤'], { volley: 30, lowestRow: 8 });
    w.launcherX = cellX(4) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.35, y: -1 }), simulate: 30, again: { x: 0.12, y: -1 } };
  } },
  { id: 'halfElements', name: 'Half blocks freeze and burn one at a time, and bombs hit both', stage: () => {
    const w = stage(['. . 6◤6◢ . . . 9◥9◣ . . . . 30◤25◢ b1 25◥30◣', '. . 120◣ . . . 8◢', '.'], { volley: 1, lowestRow: 8 });
    const at = (r: number, c: number) => w.grid[r][c] as Block;
    at(10, 2).frozen = FROZEN_SHOTS; at(9, 2).frozen = FROZEN_SHOTS;
    at(10, 6).other!.burn = 4 * 240; at(9, 6).burn = 4 * 240;
    w.launcherX = cellX(12) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 4 };
  } },
  { id: 'halfKinds', name: 'Half blocks with an effect: fire, ice, heavy, bomb, chain, push, mega, and flare', stage: () => {
    // Whole blocks above, the same kinds as halves below, alone and sharing a square.
    const L = ['f', 'i', 'w', 'b', 'c', 'u', 'm', 'l'], row = (tok: (k: string, i: number) => string) => L.map(tok).join(' . ');
    const w = stage([row((k) => `${k}8`), '.', row((k) => `${k}8◣`), '.', row((k) => `${k}8◥`), '.', row((k) => `${k}24◢`), '.', row((k, i) => `${k}8◤${L[(i + 1) % 8]}8◢`)], { lowestRow: 6 });
    return { world: w, events: [], simulate: 1 };
  } },
  { id: 'halfFireIce', event: 'ignite', name: 'Fire and ice half blocks send balls sideways as fire and ice', stage: () => {
    const w = stage(['. f20◤ . . . . 9 9 9', '.', '. . . . . . 9 9 9 . . . . i20◥', '.', '. . . . . . . f20◥i20◣'], { volley: 1, lowestRow: 8 });
    return { world: rising(w, [1, 13, 1, 13, 7, 7]), events: [], simulate: 5 };
  } },
  { id: 'halfBomb', event: 'bomb', name: 'A bomb half takes the other half with it, and a chain runs through halves', stage: () => {
    const w = stage(['. . 9 9 9 . . . c9 c9◥c9◣ . c9◢c9◤', '. . 9 4◥b1◣ 9 . . . c9◥ c9 c9 c9◤'], { volley: 1, lowestRow: 9 });
    (w.grid[9][9] as Block).hp = 1;
    return { world: rising(w, [3, 9]), events: [], simulate: 3 };
  } },
  { id: 'halfOthers', event: 'push', name: 'Heavy, push, mega, and flare half blocks pass on their effects', stage: () => {
    const w = stage(['. w20◤ . . 3 3 3 9 9', '.', '. . . . . . . . . . u20◤ . . 9 9', '.', '. . 9 9 . . m20◥', '.', '. . . . . . . . . . . . . l20◥'], { volley: 1, lowestRow: 7 });
    return { world: rising(w, [1, 10, 6, 13, 1, 10, 6, 13]), events: [], simulate: 5 };
  } },
  { id: 'steelHalfKinds', name: 'Steel halves with an effect: fire, ice, heavy, flare, and push', stage: () => {
    // Whole steel blocks above, the same kinds as halves below; then two steel halves in a square, and steel beside halves that break.
    const L = ['', '#f', '#i', '#w', '#l', 'U'], B = ['', 'i', 'f', 'b', 'c', 'm'], row = (tok: (k: string, i: number) => string) => `. . ${L.map(tok).join(' . ')}`;
    const w = stage([row((k) => k || '#'), '.', row((k) => `${k}◣`), '.', row((k) => `${k}◥`), '.', row((k, i) => `${k}◤${L[(i + 1) % 6]}◢`), '.', row((k, i) => `${B[i]}8◣${k}◥`)], { lowestRow: 6 });
    return { world: w, events: [], simulate: 1 };
  } },
  { id: 'steelHalves', event: 'hit', name: 'Steel halves send balls sideways as fire, ice, or heavy balls, or charged to push, and never break', stage: () => {
    const w = stage(['. #f◤ . . . . 9 9', '.', '. . . . . . 9 9 . . . . . #i◥', '.', '. . . #w◤ . . . 3 3 3 9', '.', '. . . . . . 9 9 . . . U◥'], { volley: 1, lowestRow: 7 });
    return { world: rising(w, [1, 13, 3, 11, 1, 13, 3, 11]), events: [], simulate: 5 };
  } },
  { id: 'steelPair', event: 'ignite', name: 'Two steel halves in a square: fire from one side, ice from the other', stage: () => {
    // Balls come in from both sides, and bounce back to the blocks as ice and as fire.
    const w = flying(stage(['9 . . . . . . . . . . . . . 9', '9 . . . . . . #i◤#f◢ . . . . . . 9', '9 . . . . . . . . . . . . . 9'], { volley: 1, lowestRow: 9 }));
    for (let i = 0; i < 3; i++) for (const side of [-1, 1]) w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2 + side * CELL * (2 + i * 1.2), y: cellY(10) + CELL / 2, vx: -side * 1494, vy: 130 });
    return { world: w, events: [], simulate: 4 };
  } },
  { id: 'halfMixed', event: 'break', name: 'Steel and a breakable half share a square: once it breaks, the steel slope turns balls for good', stage: () => {
    const w = stage(['9 . . 2◣#f◥ . . . . . . . 3◢◤ . . 9', '.', '.'], { volley: 1, lowestRow: 8 });
    return { world: rising(w, [3, 11, 3, 11, 3, 11, 3, 11, 3, 11, 3, 11], 60), events: [], simulate: 6 };
  } },
  { id: 'rotor', event: 'rotor', name: 'Rotating block turns', stage: () => {
    const w = stage(['. . . . . . . r20'], { volley: 5, lowestRow: 10 });
    w.launcherX = cellX(7) + CELL / 2 + 4;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 2.5 };
  } },
  { id: 'gate', event: 'gate', name: 'One-way gates', stage: () => {
    // Balls pass the lower gate going up, bounce off the upper one, then bounce on top of the lower one.
    const w = stage(['9 . . . . . v v v', '.', '.', '. . . . . . ^ ^ ^'], { volley: 3, lowestRow: 7 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.05, y: -1 }), simulate: 2.5 };
  } },
  { id: 'well', name: 'Gravity well', stage: () => {
    // Balls rise in parallel at different distances from the well; each bends toward it, the nearest the most.
    const w = flying(stage(['9 . . . . . . . . . . . . . 9', '.', '.', '.', '.', '.', '. . . . . . . G'], { volley: 1, lowestRow: 8 }));
    [-2.5, -1.5, -0.7, 0.7, 1.5, 2.5].forEach((d, i) => {
      w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2 + d * CELL, y: cellY(3) + i * 12, vx: 0, vy: -1500 });
    });
    return { world: w, events: [], simulate: 2 };
  } },
  // Switches, doors, and planes (REQ-065..REQ-067).
  { id: 'switch', event: 'switch', name: 'Switch opens a door', stage: () => {
    // A ball hits the switch, and the door in front of the 9s opens.
    const w = stage(['. . . 9 9 9 . . . . . . . . .', '. . . . D@1 . . . . . . . . . .', '.', '. . . . . . . S1'], { volley: 4, lowestRow: 8 });
    w.launcherX = cellX(7) + CELL / 2 + 3;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 3 };
  } },
  { id: 'gateAngled', event: 'gate', name: 'Angled one-way gates: through from one side, off the slant from the other', stage: () => {
    // The left pair lets rising balls through, and turns them aside when they fall back; the right pair does the opposite.
    const w = stage(['9 . . . . . . . . . . . . . 9', '.', '.', '.', '. . ↗ . . ↖ . . . ↘ . . ↙ . .', '.', '.'], { volley: 1, lowestRow: 6 });
    return { world: rising(w, [2, 5, 9, 12, 2, 5, 9, 12]), events: [], simulate: 4 };
  } },
  { id: 'gateAngledRoom', event: 'gate', name: 'An angled gate lets balls into a room and sends them along its floor', stage: () => {
    const w = stage(['. . . . # # # # # # #', '. . . . # 9 9 9 9 9 #', '. . . . # . . . . . #', '. . . . # ↗ . . . 9 #', '. . . . # . # # # # #'], { volley: 1, lowestRow: 8 });
    return { world: rising(w, [5, 5, 5, 5, 5]), events: [], simulate: 5 };
  } },
  { id: 'gateAngledSwitch', event: 'switch', name: 'Switch turns angled gates around', stage: () => {
    const w = stage(['. . 9 . . . . . . . . . 9', '.', '.', '. . ↗@1 . . . . S1 . . . . ↘@1'], { volley: 1, lowestRow: 8 });
    return { world: rising(w, [2, 12, 7, 2, 12], 180), events: [], simulate: 4 };
  } },
  { id: 'gateSwitch', event: 'gate', name: 'Switch turns one-way gates around', stage: () => {
    // The left gate lets the first ball up, and the right one turns its ball back. The switch turns both, so the next two go the other way about.
    const w = flying(stage(['. . 9 9 9 . . . . . 9 9 9', '.', '.', '. . # ^@1 # . . S1 . . # v@1 #'], { volley: 1, lowestRow: 8 }));
    const ball = (c: number, at: number) => ({ ...makeBall(w, at), state: 'queued' as const, x: cellX(c) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    w.balls.push(ball(3, 1), ball(11, 1), ball(7, 300), ball(3, 480), ball(11, 480));
    return { world: w, events: [], simulate: 4 };
  } },
  { id: 'wellSwitch', event: 'switch', name: 'Switch turns a gravity well on', stage: () => {
    // Three balls pass the sleeping well in a straight line; then one hits the switch, and the next three bend.
    const w = flying(stage(['9 . . . . . . . . . . . . . 9', '.', '.', '.', '.', '. . . . . . . g@1 . . . . . S1'], { volley: 1, lowestRow: 8 }));
    const ball = (x: number, at: number) => ({ ...makeBall(w, at), state: 'queued' as const, x, y: 1040, vx: 0, vy: -1500 });
    const pass = (at: number) => [4.5, 5.8, 9.2].map((c) => ball(cellX(c) + CELL / 2, at));
    w.balls.push(...pass(1), ball(cellX(13) + CELL / 2, 360), ...pass(520));
    return { world: w, events: [], simulate: 4 };
  } },
  { id: 'portalTrio', name: 'Switched portal trio', stage: () => {
    // The hub (bottom) leads to the left end at first. A second ball flips the switch, so the third comes out on the right.
    const w = flying(stage(['9 9 9 . . . . . . . . 9 9 9', '.', 'Pa . . . . . . . . . . . . Pa', '.', '.', '. . . . . . . S1', '.', '.', '. . . . . . Pa@1'], { volley: 1, lowestRow: 4 }));
    const ball = (c: number, at: number) => ({ ...makeBall(w, at), state: at ? 'queued' as const : 'flying' as const, x: cellX(c) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    w.balls.push(ball(6, 0), ball(7, 10), ball(6, 170));
    return { world: w, events: [], simulate: 3.5 };
  } },
  { id: 'creepSide', name: 'Sideways creeping wall', stage: () => {
    // Its column of 1-HP blocks breaks at once, and the wall creeps right to the 9s (fast here, to keep it short).
    const w = flying(stage(['. . . . 1 . . . 9', '. . . . 1 . . . 9', '. . . . 1 . . . 9'], { volley: 1, lowestRow: 9, walls: [{ axis: 'creep', row: 9, col: 3, len: 3, dir: 'right', speed: 120 }] }));
    for (const c of [0, 14]) w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(c) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    const ev = [9, 10, 11].flatMap((r) => damage(w, r, 4, 1));
    return { world: w, events: ev, simulate: 3 };
  } },
  // Pieces already in the game that had no entry of their own.
  { id: 'coin', event: 'gem', name: 'A coin in a collected gem\'s place', stage: () => {
    const w = stage(['. . . 4 4 4 4 4 4', '. . . 4 . *2 . 4', '.', '. . . . . . . .'], { volley: 3 });
    w.level = { ...w.level, coin: true };
    w.launcherX = cellX(5) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 3 };
  } },
  { id: 'bumper', name: 'Round bumpers', stage: () => {
    const w = stage(['9 . . . . . . . . . . . . . 9', '.', '. . . . . O . . . O', '.', '. . . . . . . O'], { volley: 5, lowestRow: 8 });
    w.launcherX = cellX(7) + CELL / 2 + 8;
    return { world: w, events: fire(w, UP), simulate: 5, again: UP };
  } },
  { id: 'chain', name: 'Breaking a chain block damages its whole chain', stage: () => {
    const w = stage(['. . . c9 c9 c9 c9 c9', '. . . . . . . c1'], { volley: 1, lowestRow: 9 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 2 };
  } },
  { id: 'harden', name: 'Armored blocks harden when a neighbor breaks', stage: () => {
    const w = stage(['. . . . . . h3 1 h3', '. . . . . . h3 1 h3'], { volley: 2, lowestRow: 9 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 2 };
  } },
  { id: 'vines', name: 'Vines: a patch joins up, and loose ends curl', stage: () => ({ world: stage(['. . . . s12 s12 s9 . 4 s2 4', '. . . . s7 . s30 s120 . s1', '. . . . . . s5'], { volley: 1, lowestRow: 9 }), events: [], simulate: 1 }) },
  { id: 'spread', name: 'Vines spread into the gap when a neighbor breaks', stage: () => {
    const w = stage(['. . . . . 5 s5 1 s5 5', '. . . . . . . 1'], { volley: 2, lowestRow: 9 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 2 };
  } },
  { id: 'vinesGrow', name: 'After each shot a patch of vines grows by one, or gets stronger where it has no room', stage: () => {
    const w = stage(['. . . # # # . . . . . .', '. . . # s2 # . . . s2 s2 .', '. . . # s2 # . . . . . .'], { volley: 1, lowestRow: 9 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 5, again: UP };
  } },
  ...([['f', 'burn', 'A fire block makes fire balls, which set blocks burning'], ['i', 'freeze', 'An ice block makes ice balls, which freeze blocks']] as const).map(([k, id, name]): ViewerEntry => ({
    id, name, stage: () => {
      // The volley hits the element block in front, drops to the steel below it, and comes back up at the 9s.
      const w = flying(stage(['. . . . . 9 9 9 9 9', '.', '.', '.', `. . . . . . . ${k}9`], { volley: 1, lowestRow: 8 }));
      for (const dx of [-12, 0, 12]) w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2 + dx, y: cellY(10), vx: dx * 4, vy: 1500 });
      return { world: w, events: [], simulate: 4 };
    },
  })),
  { id: 'thermalShock', event: 'thermalShock', name: 'Thermal shock: fire balls crack frozen blocks, which shatter', stage: () => {
    // REQ-030: the 9s are frozen; the volley takes fire from the fire block and comes back up into them.
    const w = flying(stage(['. . . . . 9 9 9 9 9', '.', '.', '.', '. . . . . . . f9'], { volley: 1, lowestRow: 8 }));
    for (const row of w.grid) for (const cell of row) if (cell?.t === 'block' && cell.kind === 'std') cell.frozen = FROZEN_SHOTS;
    for (const dx of [-12, 0, 12]) w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2 + dx, y: cellY(10), vx: dx * 4, vy: 1500 });
    return { world: w, events: [], simulate: 4 };
  } },
  { id: 'steam', event: 'steam', name: 'Steam: a fire block never freezes, and an ice block never burns', stage: () => {
    // REQ-030: ice balls rise into the fire block on the left, fire balls into the ice block on the right.
    const w = flying(stage(['.', '.', '. . . . f9 . . . . . i9', '.', '.'], { volley: 1, lowestRow: 8 }));
    for (const [col, mutation] of [[4, 'ice'], [10, 'fire']] as const)
      for (const dx of [-10, 10]) w.balls.push({ ...makeBall(w, 0), state: 'flying', mutation, x: cellX(col) + CELL / 2 + dx, y: cellY(7), vx: dx * 3, vy: -1400 });
    return { world: w, events: [], simulate: 3 };
  } },
  { id: 'wallSlide', name: 'Sliding wall', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '.'], { volley: 8, lowestRow: 8, walls: [{ axis: 'h', row: 9, col: 5, len: 4, range: [2, 9] }] });
    return { world: w, events: drip(w, toward(w, 9, 7)), simulate: 9 };
  } },
  { id: 'wallRide', name: 'Vertical walls ride up and down', stage: () => {
    const w = stage(['9 9 . . . . . . . . . . . 9 9', '9 9 . . . . . . . . . . . 9 9', '.', '.', '.'], {
      volley: 8, lowestRow: 7, walls: [{ axis: 'v', row: 7, col: 3, len: 2, range: [7, 11] }, { axis: 'v', row: 10, col: 11, len: 2, range: [7, 11] }],
    });
    return { world: w, events: drip(w, toward(w, 10, 2)), simulate: 9 };
  } },
  { id: 'portalWrap', event: 'portalWrap', name: 'A portal that rides off the bottom comes back at the top', stage: () => {
    const w = stage(['9 9 9 . . . . . . . . . 9 9 9', '.', '. . . . . . . Pa', '.', '.', '.', '.', '.', '. . . . Pa'], { volley: 1, lowestRow: 1 });
    w.launcherX = cellX(10) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 5, again: UP };
  } },
  { id: 'switchStay', event: 'switchStay', name: 'A switch that reaches the bottom row stays there', stage: () => {
    const w = stage(['9 9 9 . . . . . . . . . 9 9 9', '.', '. . . . . . . D@1', '.', '.', '.', '.', '.', '. . . . S1'], { volley: 1, lowestRow: 1 });
    w.launcherX = cellX(10) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 5, again: UP };
  } },
  { id: 'beaconWrap', event: 'beaconWrap', name: 'A beacon that rides off the bottom comes back at the top', stage: () => {
    const w = stage(['9 9 9 . . . . . . . . . 9 9 9', '.', '.', '.', '.', '.', '.', '.', '. . . . L*'], { volley: 1, lowestRow: 1, midnight: true });
    w.launcherX = cellX(10) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 5, again: UP };
  } },
  { id: 'oneWayPortal', name: 'One-way wormhole: a portal behind a one-way gate', stage: () => {
    // The left portal sits in a steel pocket with an up gate: balls enter and leave on the right, but a
    // ball that comes in on the right can't get back out through the gate.
    const w = stage(['. . . . . . . . . . 9 9 9 9 9', '.', '. . # # # . . . . . . Pa', '. . # Pa #', '. . # ^ #'], { volley: 5, lowestRow: 7 });
    w.launcherX = cellX(3) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 3 };
  } },
  { id: 'gateSlope', name: 'A down gate drops balls onto angled steel, which sends them sideways', stage: () => {
    const w = flying(stage(['. . . . . . . . . . . . 9 9 9', '. . . . . # # # #', '. . . . . # . . #', '. . . . . # v # #', '. . . . . . ◣ . . . . . 9 9 9'], { volley: 1, lowestRow: 8 }));
    for (let i = 0; i < 4; i++) w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(6) + CELL * 0.4 + i * 4, y: cellY(10) + CELL * (0.3 + 0.15 * i), vx: 300, vy: 1469 });
    return { world: w, events: [], simulate: 3 };
  } },
  { id: 'rotorSwitch', event: 'rotor', name: 'Switch turns rotating blocks', stage: () => {
    const w = stage(['. . . r9@1 . . . . . . . R@1', '.', '.', '. . . . . . . S1'], { volley: 3, lowestRow: 8 });
    w.launcherX = cellX(7) + CELL / 2 + 3;
    return { world: w, events: fire(w, UP), simulate: 2.5 };
  } },
  { id: 'channel', event: 'channel', name: 'Channels send every ball one way; a switch turns the wired one', stage: () => {
    // Five balls come at one up-right channel from five directions and all leave along its line, toward the blocks
    // (REQ-104). A sixth runs along the bottom into the switch, which turns the wired channel on the right a step.
    const w = flying(stage([
      '. . . . . . . . . . . 9 9 9 9', '. . . . . . . . . . . 9 9 9 9', '.', '.', '.', '.', '. . . . . . . Cne . . . . . . .',
      '.', '. . . . . . . . . . . . Cn@1 . .', '. . . . . . . . . . . . . . S1', '.',
    ], { volley: 1, lowestRow: 6 }));
    const cx = cellX(7) + CELL / 2, cy = cellY(10) + CELL / 2, n = Math.SQRT1_2;
    const from: [number, number, number, number][] = [
      [-3.2, 0.2, 1, 0], [0.15, 3.6, 0, -1], [4.4, -0.1, -1, 0], [-4.6, 4.6, n, -n], [5.4, 5.4, -n, -n],
    ];
    for (const [ox, oy, vx, vy] of from) {
      w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cx + ox * CELL, y: cy + oy * CELL, vx: vx * 1500, vy: vy * 1500 });
    }
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(1) + CELL / 2, y: cellY(7) + CELL / 2, vx: 1500, vy: 0 });
    w.launcherX = cellX(9) + CELL / 2;
    return { world: w, events: [], simulate: 5 };
  } },
  { id: 'fuseLine', event: 'fuseLit', name: 'A ball takes fire from a steel fire block and lights a fuse line; the spark creeps along it, lighting the blocks beside it, and burns out the key', stage: () => {
    // A ball bounces off a steel fire block (REQ-126) and hits the loose end as a fire ball (REQ-124). The spark runs left along the line at 4 cells a second, sets the row
    // of blocks under it burning, and burns out the key at the far end, which opens the doors below.
    const w = flying(stage([
      '.', '# # # # # # # # # # # # . . .', '# 3!1 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ . . #f', '# # 3 3 3 3 3 3 3 3 3 # . . .', '.', '.',
      'D@1 D@1 D@1 . . . . . . . . . . . .', '. 5 5 . . . . . . . . . . . .',
    ], { volley: 1, lowestRow: 8 }));
    let end: [number, number] = [0, 0];
    w.grid.forEach((row, r) => row.forEach((x, c) => { if (x?.t === 'fuseLine' && c > end[1]) end = [r, c]; }));
    const y = cellY(end[0]) + CELL / 2;
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(end[1] + 1) + CELL / 2, y, vx: 1500, vy: 0 });
    w.launcherX = cellX(12) + CELL / 2;
    return { world: w, events: [], simulate: 6 };
  } },
  { id: 'portalFlare', event: 'portalFlare', name: 'A ball carries a flare\'s light through a portal and lights the dark room at its far end', stage: () => {
    // Midnight (REQ-070): the ball hits the flare, falls into the portal below it, and the light bursts out of the other end, in the room on the right (REQ-128).
    const w = flying(stage([
      '. . . . . . l3 . . . 5 5 5 5 5', '. . . . . . . . . . 5 4 4 4 5', '. . . . . . . . . . 5 4 . 4 5', '. . . . . . . . . . 5 5 Pa 5 5', '. . . . . . Pa . . . . . . . .', '.',
    ], { volley: 1, lowestRow: 12, midnight: true }));
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(6) + CELL / 2, y: cellY(15) + CELL / 2, vx: 0, vy: -1500 });
    w.launcherX = cellX(6) + CELL / 2;
    return { world: w, events: [], simulate: 5 };
  } },
  { id: 'spiderCrush', event: 'spiderFall', name: 'A push lifts a spider into steel, which crushes it and pays', stage: () => {
    // A charged ball (REQ-050) pushes the block under the spider up; the steel above leaves no room, so the spider falls and pays (REQ-127).
    const w = flying(stage(['# # # # # # # # # # # # # # #', '.', '. . . . . . 4 4 4 . . . . . .', '.'], { volley: 1, lowestRow: 12 }));
    w.spiders.push({ id: 9001, type: 'standard', col: 7, x: cellX(7) + CELL / 2, y: cellY(14) + CELL - 15, state: 'crawling', webHp: 8, capture: 4, webId: null, lane: 14, dir: 1, hp: 3, curl: 1e6 });
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2, y: cellY(11) + CELL / 2, vx: 0, vy: -1500, charged: true });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: [], simulate: 4 };
  } },
  { id: 'steelIce', event: 'hit', name: 'A steel ice block turns every ball that hits it to ice and never breaks', stage: () => {
    // The ball takes ice from the steel ice block (REQ-133) and freezes the first block it meets (REQ-030).
    const w = flying(stage(['.', '#i . . . . . 4 4 4 4 4 . . .', '.', '.'], { volley: 1, lowestRow: 14 }));
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(3) + CELL / 2, y: cellY(16) + CELL / 2, vx: -1450, vy: 45 });
    w.launcherX = cellX(3) + CELL / 2;
    return { world: w, events: [], simulate: 4 };
  } },
  { id: 'steelHeavy', event: 'crumble', name: 'A steel heavy block makes every ball that hits it heavy and never breaks', stage: () => {
    // The ball turns heavy on the steel heavy block (REQ-133) and smashes down through the blocks under it (REQ-030).
    const w = flying(stage(['. . . . . . . #w . . . . . . .', '.', '. . . . . . 3 3 3 . . . . . .', '. . . . . . 3 3 3 . . . . . .', '.'], { volley: 1, lowestRow: 13 }));
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2, y: cellY(16) + CELL / 2, vx: 0, vy: -1500 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: [], simulate: 4 };
  } },
  { id: 'steelFlare', event: 'flare', name: 'A steel flare block flares on every hit and never breaks', stage: () => {
    // Midnight (REQ-070): a ball bounces between two steel flare blocks (REQ-133), and each hit lights the board around it.
    const w = flying(stage([
      '. . 4 . . . 5 . . . 4 . . . .', '.', '#l . . . . . . . . . . . . #l', '.', '. . . 3 . . . . . 3 . . . . .', '.',
    ], { volley: 1, lowestRow: 12, midnight: true }));
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2, y: cellY(15) + CELL / 2, vx: -1500, vy: 110 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: [], simulate: 6 };
  } },
  { id: 'beacon', event: 'hit', name: 'A beacon\'s beam turns all the time and lights the dark as it passes', stage: () => {
    // Midnight (REQ-070): a beacon on steel in the middle (REQ-134); its beam turns once every 6 seconds and stops at the first thing it meets.
    const w = stage([
      '. 5 . . . . 4 . . . . . 6 . .', '.', '. . . 3 . . . . . . 5 . . . .', '.', '. . . . . . . L* . . . . . . .', '.', '. 4 . . . . . . . . . . 3 . .', '.', '. . . . . 6 . . . 4 . . . . .',
    ], { volley: 1, lowestRow: 8, midnight: true });
    return { world: w, events: [], simulate: 12 };
  } },
  { id: 'splitter', event: 'channel', name: 'A splitter channel takes turns: the first ball goes up, the next right, then up again', stage: () => {
    // Four balls in a row fly up into a splitter (REQ-135): the 1st and 3rd leave up, toward the blocks above, and the 2nd and 4th leave right.
    const w = flying(stage([
      '. . . . . . 6 6 6 . . . . . .', '.', '.', '. . . . . . . . . . . . . 6 .', '. . . . . . . Cn/e . . . . . 6 .', '. . . . . . . . . . . . . 6 .', '.', '.', '.', '.',
    ], { volley: 1, lowestRow: 8 }));
    for (let i = 0; i < 4; i++) w.balls.push({ ...makeBall(w, i), state: 'flying', x: cellX(7) + CELL / 2, y: cellY(12) + CELL / 2 + i * CELL * 1.4, vx: 0, vy: -1500 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: [], simulate: 5 };
  } },
  // Pieces built ahead of their levels (REQ-086..REQ-097); AHEAD below names those that no level uses yet.
  { id: 'birdCatch', event: 'birdCatch', name: 'A bird catches a ball and throws it at a block', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { volley: 6, lowestRow: 14, birds: [{ row: 9, col: 4 }, { row: 11, col: 11, dir: 'left', speed: 200 }] });
    return { world: w, events: fire(w, toward(w, 9, 7)), simulate: 6 };
  } },
  { id: 'birdRelease', event: 'birdRelease', name: 'A flock crosses the board', stage: () => {
    const birds = [[8, 2], [10, 5], [9, 8], [11, 12], [7, 11]].map(([row, col], i) => ({ row, col, dir: i % 2 ? 'left' : 'right', speed: 120 + 30 * i }));
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '.', '. . 5 5 . . . . . . . 5 5'], { volley: 10, lowestRow: 12, birds });
    return { world: w, events: fire(w, toward(w, 10, 5)), simulate: 8 };
  } },
  { id: 'owls', event: 'talon', name: 'Owls carry balls over the walls of a dark nest, and throw them with an owl\'s eye', stage: () => {
    const w = stage(['. . . # . . . . . . . # . . .', '. . . # 5 5 5 5 5 5 5 # . . .', '. . . # # # # # # # # # . . .'], { volley: 6, lowestRow: 12, midnight: true, birds: [{ row: 17, col: 2 }, { row: 17, col: 12, dir: 'left' }] });
    // The first owl already holds a ball, so the throw always shows: its owl's eye lights the nest (REQ-103).
    const ev = fire(w, toward(w, 17, 1));
    const held = makeBall(w, 0);
    held.state = 'flying';
    held.extra = true;
    w.birds![0].ball = held;
    return { world: w, events: ev, simulate: 8 };
  } },
  // Kinds of bird (REQ-110, IDEA-042): ideas, in no level yet.
  { id: 'birdHawk', event: 'birdCatch', name: 'Red hawks chase balls in flight, and dive to catch them', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { volley: 6, lowestRow: 14, birds: [{ row: 10, col: 2, kind: 'hawk' }, { row: 11, col: 12, dir: 'left', kind: 'hawk' }] });
    return { world: w, events: fire(w, toward(w, 12, 10)), simulate: 8 };
  } },
  { id: 'birdCrow', event: 'birdRelease', name: 'Black crows catch balls and fling them anywhere at all', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '. . . . . . . . . . . . . . .', '9 9 . . . . . . . . . . . 9 9', '9 9 . . . . . . . . . . . 9 9'], { volley: 8, lowestRow: 12, birds: [{ row: 9, col: 4, kind: 'crow', reach: 0.6 }, { row: 11, col: 10, dir: 'left', kind: 'crow', reach: 0.6 }, { row: 10, col: 7, kind: 'crow', reach: 0.6 }] });
    return { world: w, events: fire(w, toward(w, 10, 6)), simulate: 8 };
  } },
  { id: 'birdDove', name: 'White doves flutter away from balls, and catch one a shot at most', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { volley: 8, lowestRow: 14, birds: [{ row: 9, col: 4, kind: 'dove' }, { row: 11, col: 10, dir: 'left', kind: 'dove' }, { row: 10, col: 7, kind: 'dove' }] });
    return { world: w, events: fire(w, toward(w, 10, 8)), simulate: 8 };
  } },
  { id: 'birdShrike', event: 'spiderHit', name: 'Gray shrikes hunt spiders, and leave balls alone', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { volley: 2, lowestRow: 9, birds: [{ row: 7, col: 2, kind: 'shrike' }, { row: 6, col: 12, dir: 'left', kind: 'shrike' }] });
    const lane = 11;
    ([['standard', 4], ['small', 9], ['large', 12]] as [SpiderType, number][]).forEach(([type, col]) => {
      const t = SPIDER_TYPES[type];
      w.spiders.push({ id: newId(w), type, col, x: cellX(col) + CELL / 2, y: cellY(lane) + CELL + CELL_INSET - SPIDER_R, state: 'crawling', webHp: 8, capture: t.capture, webId: null, lane, dir: 1, hp: t.hp, curl: 0 });
    });
    const ev = fire(w, toward(w, 8, 5));
    w.balls.push({ ...makeBall(w, 1e9) }); // keeps the shot going while they hunt
    return { world: w, events: ev, simulate: 9 };
  } },
  { id: 'birdMagpie', event: 'switch', name: 'Magpies can\'t resist a switch: each pecks one a shot', stage: () => {
    const w = stage(['. 9 9 9 . . . . . . . 9 9 9', '. # D@1 # . . . . . . . # D@2 #', '.', '. . # # # . . . . . # # #', '. . # S1 # . . . . . # S2 #', '. . # # # . . . . . # # #'], { volley: 2, lowestRow: 10, birds: [{ row: 8, col: 7, kind: 'magpie' }, { row: 7, col: 8, dir: 'left', kind: 'magpie' }] });
    const ev = fire(w, toward(w, 12, 7));
    w.balls.push({ ...makeBall(w, 1e9) });
    return { world: w, events: ev, simulate: 5 };
  } },
  // The pieces of Jailbreak (IDEA-043, REQ-111..REQ-113), one at a time and then all together.
  { id: 'cage', event: 'uncage', name: 'A switch opens a cage, and the birds in it get out', stage: () => {
    // No one hits S2, above the blocks, so the crow stays in.
    const w = stage(['. . . . . . . . . . . . . . S2', '9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '. . K@1 K@1 K@1 . . . . . K@2', '.', '.', '. . . . . . . S1'], {
      volley: 8, lowestRow: 10, birds: [{ row: 13, col: 2, caged: true }, { row: 13, col: 3, kind: 'hawk', caged: true }, { row: 13, col: 4, kind: 'dove', caged: true }, { row: 13, col: 10, kind: 'crow', caged: true }],
    });
    const ev = fire(w, toward(w, 10, 7));
    w.balls.forEach((b, i) => { if (i) b.fireAt = w.time + 240 + i * 144; }); // the rest come one by one, once the birds are out
    return { world: w, events: ev, simulate: 7 };
  } },
  { id: 'shrikeWeb', event: 'webTear', name: 'Shrikes tear webs apart: the spiders fall, and the balls in them fly free', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '9 9 9 . 9 9 9 . 9 9 9 . 9 9 9'], {
      volley: 14, lowestRow: 13, webs: [{ row: 13, col: 3, type: 'small', balls: 2 }, { row: 13, col: 7, balls: 4 }, { row: 13, col: 11, type: 'large', balls: 7 }],
      birds: [{ row: 8, col: 2, kind: 'shrike' }, { row: 7, col: 12, dir: 'left', kind: 'shrike' }],
    });
    const ev = fire(w, toward(w, 12, 0));
    w.balls.push({ ...makeBall(w, 1e9) }); // keeps the shot going while they hunt
    return { world: w, events: ev, simulate: 10 };
  } },
  { id: 'startWebs', name: 'A level that starts in trouble: the webs are spun, and all balls but one are caught', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '9 . 9 9 9 . 9 9 9 . 9 9 9 . 9'], { volley: 15, lowestRow: 12, webs: [{ row: 12, col: 1, type: 'small', balls: 2 }, { row: 12, col: 5, balls: 4 }, { row: 12, col: 9, type: 'large', balls: 7 }, { row: 12, col: 13, type: 'small', balls: 1 }] });
    const aim = toward(w, 12, 3);
    return { world: w, events: fire(w, aim), simulate: 5, again: aim };
  } },
  { id: 'jailbreak', event: 'uncage', name: 'Jailbreak: the last ball frees the magpie, the magpie frees the shrikes, and the shrikes free the balls', stage: () => {
    const w = stage(JAILBREAK, {
      volley: 14, lowestRow: 8,
      webs: [{ row: 15, col: 3, balls: 4 }, { row: 15, col: 7, type: 'large', balls: 6 }, { row: 15, col: 11, balls: 3 }],
      birds: [{ row: 8, col: 12, kind: 'magpie', caged: true }, { row: 12, col: 6, kind: 'shrike', caged: true }, { row: 12, col: 7, kind: 'shrike', caged: true }, { row: 12, col: 8, kind: 'shrike', caged: true }],
    });
    return { world: w, events: fire(w, toward(w, 8, 7)), simulate: 16 };
  } },
  // Birds on two boards (REQ-107): no ball can reach the walled-in tunnel, but a bird flies over the walls.
  { id: 'smuggler', event: 'birdCatch', name: 'Smuggler: a bird snatches a passing ball and flies it over the steel, down a tunnel, and into the vault on the board behind', stage: () => {
    const w = stage(SMUGGLE_FRONT, { volley: 7, lowestRow: 16, back: SMUGGLE_BACK, birds: [{ row: 9, col: 4, reach: 0.6 }, { row: 8, col: 10, dir: 'left', reach: 0.6 }] });
    return { world: w, events: fire(w, toward(w, 9, 6)), simulate: 9 };
  } },
  { id: 'smugglerVault', event: 'birdRelease', name: 'Smuggler, seen from the vault: birds come out of the tunnel, throw, and go home', stage: () => {
    const w = stage(SMUGGLE_FRONT, { volley: 1, lowestRow: 16, back: SMUGGLE_BACK, birds: [{ row: 10, col: 4 }, { row: 9, col: 10, dir: 'left' }, { row: 8, col: 7 }] });
    const f = flying(w);
    f.flipped = true;
    f.birds!.forEach((d, i) => { d.ball = { ...makeBall(f, 0), state: 'flying', plane: 0, extra: true }; d.trip = 'out'; d.x = cellX([2, 12, 7][i]) + CELL / 2; });
    return { world: f, events: [], simulate: 9 };
  } },
  { id: 'twoKeyDoor', event: 'keyDone', name: 'A door with two lights opens once both keys are broken', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '# # # # # D@1&2 D@1&2 D@1&2 D@1&2 D@1&2 # # # # #', '.', '.', '. . . 1!1 . . . . . . . 1!2'], { volley: 1, lowestRow: 8 });
    const f = flying(w);
    for (const [c, at] of [[3, 1], [11, 240], [6, 480], [8, 520]]) f.balls.push({ ...makeBall(f, at), state: 'queued', x: cellX(c) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    return { world: f, events: [], simulate: 4 };
  } },
  { id: 'wallReverse', name: 'A switch reverses walls, even one that is stuck', stage: () => {
    // The left wall is stuck against the steel and the creeping wall against the 9s; the switch sends both back.
    const w = stage(['. . . . . . . . . . . 9 9 9', '.', '.', '.', '. . . . . . #', '.', '. . . . . . . S1'], {
      volley: 4, lowestRow: 6, walls: [{ axis: 'creep', row: 8, col: 3, len: 3, dir: 'up', speed: 120, ch: '1' }, { axis: 'creep', row: 11, col: 11, len: 3, dir: 'up', speed: 120, ch: '1' }],
    });
    w.grid[12][4] = { t: 'bumper', id: newId(w) };
    w.launcherX = cellX(7) + CELL / 2 + 3;
    pause(w, 1.2);
    return { world: w, events: drip(w, UP), simulate: 7 };
  } },
  { id: 'wallSpeed', name: 'A switch speeds one wall up and stops another', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '.', '.', '. . . . . . . S1'], {
      volley: 5, lowestRow: 7, walls: [{ axis: 'h', row: 11, col: 1, len: 3, range: [0, 12], fast: 400, ch: '1' }, { axis: 'h', row: 9, col: 10, len: 3, range: [0, 12], speed: 200, fast: 0, ch: '1' }],
    });
    w.launcherX = cellX(7) + CELL / 2 + 3;
    pause(w, 1);
    return { world: w, events: drip(w, UP), simulate: 8 };
  } },
  { id: 'fastWall', name: 'A wall five times as fast', stage: () => {
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '.'], { volley: 10, lowestRow: 8, walls: [{ axis: 'h', row: 9, col: 0, len: 3, range: [0, 12], speed: 5 * CELL }] });
    return { world: w, events: drip(w, toward(w, 9, 7)), simulate: 9 };
  } },
  { id: 'keyDone', event: 'keyDone', name: 'Breaking the last key block opens the doors', stage: () => {
    // The three outlined blocks are the key. When the last one breaks, the doors between the gates and the one on the right open.
    const w = stage(['. . . . . 1!1 1!1 1!1 . . . . 9 9', '. . . . . . . . . . . . D@1 # #', '.', '.', '# # ^ D@1 ^ D@1 ^ ^ ^ D@1 ^ D@1 ^ # #'], { volley: 7, lowestRow: 8 });
    return { world: w, events: fire(w, toward(w, 12, 6)), simulate: 5 };
  } },
  { id: 'keysTwoBoards', event: 'keyDone', name: 'Key blocks on two boards: each board holds the key to the other\'s door', stage: () => {
    // At first both doors turn a ball back, the one behind by way of the tunnel. The key in front opens the door behind;
    // the next ball through the tunnel gets in there and breaks that key, which opens the door in front for the last three.
    const w = flying(stage(
      ['. . . . . . . . . . # 9 9 9 #', '. . . . . . . . . . # 9 9 9 #', '. . . . . . . 1!1 . . # # D@2 # #', '.', '.', '. . . T'],
      { volley: 1, lowestRow: 8, back: ['. . # # # # #', '. . # 1!2 . . #', '. . # D@1 # # #', '.', '.', '.'].map(padRow) },
    ));
    const ball = (c: number, at: number, vx = 0) => ({ ...makeBall(w, at), state: 'queued' as const, x: cellX(c) + CELL / 2, y: 1040, vx, vy: -1500 });
    w.balls.push(ball(3, 1), ball(12, 1), ball(7, 360), ball(3, 600), ...[900, 936, 972].map((at) => ball(12, at)));
    return { world: w, events: [], simulate: 7 };
  } },
  // Magnets (REQ-093..REQ-095): polarity changes which way the same shot goes.
  { id: 'polarize', event: 'polarize', name: 'Polarity blocks give balls a + or − side, and magnets pull or push them', stage: () => {
    // Both volleys meet a + magnet: the + balls (left) are pushed away, the − balls (right) are pulled in.
    const w = flying(stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '. . . M+ . . . . . . . M+', '.', '.', '. . (+) . . . . . . . (-)'], { volley: 1, lowestRow: 8 }));
    for (const c of [2, 10]) for (let i = 0; i < 4; i++) w.balls.push({ ...makeBall(w, 1 + i * 40), state: 'queued', x: cellX(c) + CELL / 2 + (i - 1.5) * 6, y: 1040, vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 3 };
  } },
  { id: 'spark', event: 'spark', name: 'A + ball sparks on a − block and turns neutral', stage: () => {
    // Each ball goes between the two blocks: the first gives it a side, the other takes it away.
    const w = flying(stage(['. . . . . . . +6 . . 9', '.', '.', '.', '. . . . . . . -6'], { volley: 1, lowestRow: 8 }));
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2, y: cellY(10) + CELL / 2, vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 2.2 };
  } },
  { id: 'magnetSwitch', event: 'switch', name: 'Switches turn one magnet off and swap another\'s side', stage: () => {
    const w = flying(stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '. . . M+@1 . . . . . . . X+@1', '. . . . . . . S1', '.', '. . (-) . . . . . . . (-)'], { volley: 1, lowestRow: 8 }));
    for (const c of [2, 10]) for (let i = 0; i < 5; i++) w.balls.push({ ...makeBall(w, 1 + i * 150), state: 'queued', x: cellX(c) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    w.balls.push({ ...makeBall(w, 360), state: 'queued', x: cellX(7) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 5 };
  } },
  { id: 'filter', name: 'A filter lets only one polarity through', stage: () => {
    const w = flying(stage(['. . . 9 9 9 . . . 9 9 9', '. . # [+] [+] [+] # . # [+] [+] [+] #', '.', '.', '. . . . (+) . . . . . (-)'], { volley: 1, lowestRow: 8 }));
    for (const c of [4, 10]) for (let i = 0; i < 5; i++) w.balls.push({ ...makeBall(w, 1 + i * 60), state: 'queued', x: cellX(c) + CELL / 2 + (i - 2) * 4, y: 1040, vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 3 };
  } },
  { id: 'emag', event: 'switch', name: 'An electromagnet holds a wall up until a switch turns it off', stage: () => {
    // The wall creeps down by itself; the electromagnet above holds it. One ball turns it off, so the wall closes the gap; the next turns it on again.
    const w = stage(['9 9 9 9 9 . . E@1 . . 9 9 9 9 9', '.', '.', '.', '.', '# # # # # # . . . # # # # # #', '.', '. . . S1'], {
      volley: 4, lowestRow: 7, walls: [{ axis: 'creep', row: 13, col: 5, len: 5, dir: 'down', speed: 150 }],
    });
    w.launcherX = cellX(3) + CELL / 2 + 3;
    const ev = drip(w, UP);
    return { world: w, events: ev, simulate: 7, again: UP };
  } },
  // Paddles (REQ-097). A switch works once per shot, so each swing here has its own switch on the channel.
  { id: 'trapDoor', event: 'paddle', name: 'A switch swings a trap door open, and the next hit closes it', stage: () => {
    const w = flying(stage(['. . 9 9 9 9 9', '.', '.', '.', '# # . . . . # # # # # # # # #', '.', '.', '. . . . . . . . . . S1 . S1'], {
      volley: 1, lowestRow: 7, paddles: [{ row: 10, col: 2, len: 4, from: 'right', to: 'up', ch: '1' }],
    }));
    for (let i = 0; i < 16; i++) w.balls.push({ ...makeBall(w, 1 + i * 60), state: 'queued', x: cellX(4) + CELL / 2 + (i % 3) * 10, y: 1040, vx: 0, vy: -1500 });
    for (const [c, t] of [[10, 200], [12, 640]]) w.balls.push({ ...makeBall(w, t), state: 'queued', x: cellX(c) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 5 };
  } },
  { id: 'lid', event: 'paddle', name: 'A lid: every block in the vault is a key, and the last one opens the top', stage: () => {
    // The balls are shut in with the key blocks. The lid counts the keys left; at none, both leaves swing up.
    const w = flying(stage(['.', '.', '.', '.',
      '9 # # . . . . . . . . # # . 9', '. . . # 3!1 4!1 3!1 3!1 4!1 3!1 #', '. . . # . . . . . . #',
      '. . . # 4!1 . # # . 4!1 #', '. . . # . . . . . . #', '. . . # # # # # # # #'], {
      volley: 1, lowestRow: 7,
      paddles: [{ row: 12, col: 3, len: 4, from: 'right', to: 'up', ch: '1' }, { row: 12, col: 10, len: 4, from: 'left', to: 'up', ch: '1' }],
    }));
    for (let i = 0; i < 4; i++) w.balls.push({ ...makeBall(w, 1 + i * 20), state: 'queued', x: cellX(5) + CELL / 2, y: cellY(8) + CELL / 2, vx: (i % 2 ? -1 : 1) * (500 + i * 60), vy: -Math.sqrt(1500 ** 2 - (500 + i * 60) ** 2) });
    return { world: w, events: [], simulate: 9 };
  } },
  { id: 'paddle', event: 'paddle', name: 'A paddle bats balls as it swings', stage: () => {
    const w = flying(stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '.', '.', '.', '.', '.', '. . . . . . . . . . S1 S1 S1 S1 S1'], {
      volley: 1, lowestRow: 5, paddles: [{ row: 8, col: 2, len: 5, from: 'down', to: 'right', ch: '1' }],
    }));
    // Balls fall past the hinge side; the paddle flips up under some of them and sends them back.
    for (let i = 0; i < 30; i++) w.balls.push({ ...makeBall(w, 1 + i * 40), state: 'queued', x: cellX(3) + (i % 5) * 26, y: cellY(12), vx: 0, vy: 1500 });
    for (let i = 0; i < 5; i++) w.balls.push({ ...makeBall(w, 120 + i * 200), state: 'queued', x: cellX(10 + i) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 6 };
  } },
  // REQ-144: everything can be on the board behind too. In both, the board switch then brings that board to the front.
  { id: 'spiderBehind', event: 'web', name: 'Spiders on the board behind: one webs a hole there, and its web catches balls', stage: () => {
    const back = ['5 5 5 . 5 5 5 5 5 5 5 . 5 5 5', '.', '.', '.', '.', '.', '.'].map(padRow);
    const w = stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '. . . . . . . . . . . . . F', '.', '.', '.'], {
      volley: 2, lowestRow: 9, back, spiders: [{ atShot: 1, col: 1, board: 'B' }, { atShot: 1, col: 12, type: 'large', board: 'B' }], webs: [{ row: 11, col: 7, balls: 1, webHp: 4, board: 'B' }],
    });
    const ev = fire(w, UP);
    w.balls = [];
    for (let i = 0; i < 8; i++) w.balls.push({ ...makeBall(w, 60 + i * 90), state: 'queued', plane: 1, x: cellX(i < 4 ? 7 : i % 2 ? 3 : 11) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    w.balls.push({ ...makeBall(w, 700), state: 'queued', x: cellX(13) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    return { world: w, events: ev, simulate: 7 };
  } },
  { id: 'paddleBehind', event: 'paddle', name: 'A paddle and a sliding wall on the board behind, worked by a switch in front', stage: () => {
    const back = ['. . 9 9 9 9 9 9', '.', '.', '.', '# # . . . . # # # # # # # # #', '.', '.', '.'].map(padRow);
    const w = flying(stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '.', '.', '.', '.', '. . . . . . . . . . S1 . S1 . F'], {
      volley: 1, lowestRow: 7, back, paddles: [{ row: 10, col: 2, len: 4, from: 'right', to: 'up', ch: '1', board: 'B' }], walls: [{ axis: 'h', row: 12, col: 8, len: 3, range: [7, 12], board: 'B' }],
    }));
    for (let i = 0; i < 14; i++) w.balls.push({ ...makeBall(w, 1 + i * 60), state: 'queued', plane: 1, x: cellX(4) + CELL / 2 + (i % 3) * 10, y: 1040, vx: 0, vy: -1500 });
    for (const [c, t] of [[10, 200], [14, 500], [12, 900]]) w.balls.push({ ...makeBall(w, t), state: 'queued', plane: 0, x: cellX(c) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 6 };
  } },
  { id: 'trapDoorFuse', event: 'paddle', name: 'A fuse opens a trap door for good', stage: () => {
    const w = stage(['. . . . . 9 9 9 9', '.', '.', '.', '# # # # # . . . . # # # # # #', '.', '.', '. . . . . . . S1x'], {
      volley: 8, lowestRow: 7, paddles: [{ row: 10, col: 5, len: 4, from: 'right', to: 'up', ch: '1' }],
    });
    w.launcherX = cellX(7) + CELL / 2 + 3;
    return { world: w, events: fire(w, UP), simulate: 4, again: UP };
  } },
  { id: 'timerSwitch', event: 'switch', name: 'A timer switch flips back after 4 seconds', stage: () => {
    const w = flying(stage(['. . . 9 9 9 . . . . . 9', '. . . D@1 D@1 D@1 . . . . . d@1', '.', '. . . . . . . S1t'], { volley: 1, lowestRow: 8 }));
    for (const c of [7, 4, 11]) w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(c) + CELL / 2, y: cellY(4), vx: 0, vy: -1500 });
    for (let i = 1; i < 14; i++) w.balls.push({ ...makeBall(w, i * 90), state: 'queued', x: cellX(i % 2 ? 4 : 11) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 6 };
  } },
  { id: 'fuse', event: 'fuse', name: 'A fuse is a switch that works once', stage: () => {
    const w = stage(['. . . . . . 9 9 9', '. . . . . . D@1 D@1 D@1', '.', '.', '. . . . . . . S1x'], { volley: 5, lowestRow: 7 });
    w.launcherX = cellX(7) + CELL / 2 + 3;
    return { world: w, events: fire(w, UP), simulate: 3 };
  } },
  { id: 'clank', event: 'clank', name: 'Plated blocks, which only a sped-up ball can hurt', stage: () => {
    // On the left plain balls bounce off; on the right an accelerator bumper gives them the speed first.
    const w = flying(stage(['. . . . k3 . . . . . k3', '.', '.', '.', '. . . . . . . . . . A'], { volley: 1, lowestRow: 7 }));
    for (let i = 0; i < 2; i++) w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(4) + CELL / 2 + i * 8, y: cellY(4 + i), vx: 0, vy: -1500 });
    for (let i = 0; i < 2; i++) w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(10) + CELL / 2 + i * 6, y: cellY(9) + i * CELL / 2, vx: 0, vy: 1500 });
    return { world: w, events: [], simulate: 2.5 };
  } },
  { id: 'rubble', event: 'rubble', name: 'The tornado seals an emptied room with rubble', stage: () => {
    const w = flying(stage(['.', '.', '# # ^ # # # # # # # # # ^ # #', '.', '3 3 3 . . . . . . . . . 3 3 3'], { volley: 2, lowestRow: 10, seal: true }));
    w.balls.push(
      { ...makeBall(w, 0), state: 'flying', x: cellX(10) + CELL / 2, y: cellY(16), vx: 0, vy: -1500, idle: RELEASE_STEPS - 30, idleHits: TRAP_HITS },
      { ...makeBall(w, 0), state: 'flying', x: cellX(10) + CELL / 2 + 5, y: cellY(15), vx: 0, vy: 1500, idle: 0, idleHits: TRAP_HITS },
    );
    return { world: w, events: [], simulate: 7 };
  } },
  { id: 'refill', event: 'advance', name: 'The steel pattern continues at the top as the rows advance', stage: () => {
    const w = stage(['. . . # . . . . . . . # . . .', '. . . # . . 9 9 9 . . # . . .', '. . . # . . 9 9 9 . . # . . .', '. . . # . . . . . . . # . . .'], { volley: 1, lowestRow: 16, refill: '. . . # . . . . . . . # . . .' });
    w.launcherX = cellX(1) + CELL / 2;
    return { world: w, events: fire(w, UP), simulate: 6, again: UP };
  } },
  { id: 'planeFlip', event: 'planeFlip', name: 'Plane switch brings the other plane to the front', stage: () => {
    // A ball hits the plane switch: plane B, with its 6s, comes to the front; the balls stay on plane A.
    const back = ['. . 6 6 6 6 6 6 6 6 6 6 6 . .', '.', '.', '.', '.'].map(padRow);
    const w = stage(['. . . . 9 9 9 . 9 9 9', '.', '.', '.', '. . . . . . . F'], { volley: 4, lowestRow: 8, back });
    w.launcherX = cellX(7) + CELL / 2 + 3;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 3 };
  } },
  { id: 'tunnel', event: 'tunnel', name: 'A ball changes plane through a tunnel', stage: () => {
    const back = ['. . 6 6 6 6 6 6 6 6 6 6 6 . .', '.', '.', '.', '.'].map(padRow);
    const w = stage(['. . . . 9 9 9 . 9 9 9', '.', '.', '.', '. . . . . . . T'], { volley: 4, lowestRow: 8, back });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.01, y: -1 }), simulate: 3 };
  } },
  { id: 'boardClear', event: 'boardClear', name: 'One board of two is clear: the message is blurred on the board behind', stage: () => {
    // REQ-067: a ball goes through the tunnel and breaks board B's last block; board A still has its 9s.
    const back = ['. . . . . . . 1', '.', '.', '.', '.'].map(padRow);
    const w = stage(['. . . . 9 9 9 . 9 9 9', '.', '.', '.', '. . . . . . . T'], { volley: 1, lowestRow: 8, back });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 3 };
  } },
  { id: 'slagBreak', event: 'break', name: 'Melted steel breaks, and pays mad money', stage: () => {
    const w = flying(stage(['9 . . . . . . 9', '.', '.', '. . . . . . . 2'], { volley: 1, lowestRow: 8 }));
    Object.assign(w.grid[8][7]!, { slag: true });
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2, y: cellY(4), vx: 0, vy: -1500 });
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2, y: cellY(2), vx: 0, vy: -1500 });
    return { world: w, events: [], simulate: 2 };
  } },
  { id: 'melt', event: 'melt', name: 'Meteor balls heat steel until it melts', stage: () => {
    // REQ-068: Meteor balls bounce between two steel blocks, already warm so the clip stays short:
    // the steel glows, shimmers, and melts.
    const w = flying(stage(['9 . . . . . . #', '.', '.', '.', '. . . . . . . #'], { volley: 3, lowestRow: 6 }));
    for (const r of [6, 10]) Object.assign(w.grid[r][7]!, { heat: 0.6, heatPool: 0.4, warmAt: w.time });
    w.heating = true;
    for (const dx of [-10, 0, 10]) {
      w.balls.push({ ...makeBall(w, 0), state: 'flying', mad: ['meteor'], x: cellX(7) + CELL / 2 + dx, y: cellY(8) + CELL / 2 + dx * 3, vx: 0, vy: -1500 });
    }
    return { world: w, events: [], simulate: 6 };
  } },
  { id: 'freed', event: 'freed', name: 'A trapped ball drops home (nowhere for a tornado to take it)', stage: () => {
    // REQ-079: two balls bounce between steel; the only block left is sealed in steel, so no spot can
    // see it and no tornado comes: when they have been stuck long enough they say so and fall home.
    const w = flying(stage(['# # # . . . . #', '# 9 # . . . . .', '# # # . . . . .', '.', '. . . . . . . #'], { volley: 2, lowestRow: 6 }));
    for (const dx of [-8, 8]) {
      w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2 + dx, y: cellY(8) + CELL / 2 + dx * 3, vx: 0, vy: -1500, idle: RELEASE_STEPS - 240 * (dx > 0 ? 1 : 2), idleHits: TRAP_HITS });
    }
    return { world: w, events: [], simulate: 4 };
  } },
  // The tornado (REQ-079): each entry plays the whole rescue; they differ in the moment they name.
  { id: 'tornado', event: 'tornado', name: 'A tornado comes for trapped balls', stage: () => tornadoStage() },
  { id: 'tornadoGrab', event: 'tornadoGrab', name: 'The tornado takes the balls', stage: () => tornadoStage() },
  { id: 'tornadoRelease', event: 'tornadoRelease', name: 'The tornado flings them out and dissipates', stage: () => tornadoStage() },
  // REQ-099: three ways for the tornado to take balls to the other board. Levels use C, or A without a tunnel.
  { id: 'tornadoSide', event: 'tornado', name: 'Tornado changes boards A: out one side, in the other', stage: () => crossStage('side') },
  { id: 'tornadoTunnel', event: 'tornado', name: 'Tornado changes boards B: by tunnel', stage: () => crossStage('tunnel') },
  { id: 'tornadoDrop', event: 'tornado', name: 'Tornado changes boards C: drops balls in', stage: () => crossStage('drop') },
  // REQ-086: birds in the funnel's way tumble round and round, then right themselves.
  // REQ-143: other rescuers, to compare with the tornado.
  { id: 'flock', event: 'starlings', name: 'A flock of starlings rescues trapped balls, one each', stage: () => flockStage('starlings', 5) },
  { id: 'flockOne', event: 'starlings', name: 'A flock of starlings comes for a single trapped ball', stage: () => flockStage('starlings', 1) },
  { id: 'flockBats', event: 'bats', name: 'Bats rescue trapped balls in the dark', stage: () => flockStage('bats', 5) },
  { id: 'flockCross', event: 'starlings', name: 'A flock carries trapped balls around the side to the other board', stage: () => ({ ...crossStage('side', 'starlings'), simulate: 9 }) },
  { id: 'flockGulls', event: 'gulls', name: 'A flock of seagulls, one bird rescue in eight', stage: () => flockStage('gulls', 5) },
  { id: 'tornadoBirds', event: 'tornado', name: 'The tornado tumbles the birds in its way', stage: () => {
    const w = flying(stage(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9', '.', '.', '.', '.', '.', '.', '. . . . . . # # # . . . . . .', '. . . . . . # . # . . . . . .', '. . . . . . # # # . . . . . .'],
      { volley: 1, lowestRow: 10, birds: [{ row: 11, col: 2, speed: 40 }, { row: 13, col: 4, dir: 'left', speed: 40 }] }));
    w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2, y: cellY(11) + CELL / 2, vx: 0, vy: -1500, idle: RELEASE_STEPS - 30, idleHits: TRAP_HITS });
    return { world: w, events: [], simulate: 6 };
  } },
  // Light sources for the dark (REQ-100, REQ-101), not in any level yet.
  { id: 'fireflies', event: 'jar', name: 'A firefly jar breaks, and its fireflies light the dark', stage: () => {
    const w = stage(['8 8 8 8 8 8 8 8 8 8 8 8 8 8 8', '8 8 8 8 8 8 8 8 8 8 8 8 8 8 8', '.', '.', '. . . . . . . j1 . . . . . . .', '.', '. . 6 6 . . . . . . . 6 6 . .'], { volley: 3, lowestRow: 11, midnight: true });
    return { world: w, events: fire(w, toward(w, 15, 7)), simulate: 9 };
  } },
  { id: 'moon', event: 'moon', name: 'Moon block: a ball that touches it lights every block it hits, for three shots', stage: () => {
    const w = stage(['8 8 8 8 8 8 8 8 8 8 8 8 8 8 8', '. 8 . 8 . 8 . 8 . 8 . 8 . 8 .', '.', '.', '8 . . o9 . . . . . . . . . . 8', '8 8 . o9 . . . . . . . . . 8 8'], { volley: 5, lowestRow: 11, midnight: true });
    const ev = fire(w, toward(w, 4, 5.5));
    w.balls.push({ ...makeBall(w, 1), x: cellX(9) + CELL / 2, vx: 300, vy: -1469 }); // an ordinary ball, for comparison
    return { world: w, events: ev, simulate: 6 };
  } },
  { id: 'moonlit', event: 'moonlit', name: 'Moonlight reaches the attic: moon blocks under the windows light the dark board behind', stage: () => {
    const front = ATTIC_FRONT.slice(); front[4] = '. . . . . . o4 . o4'; front[5] = '. . . . . . . . . . . . . . S1'; // out of the way: only moonlight
    const w = flying(stage(front, { volley: 1, lowestRow: 8, midnight: 'B', back: ATTIC_BACK.map(padRow) }));
    const paths = [[3.5, 100], [10.5, -100], [5.75, -300], [8.25, 300]]; // past a moon block, then through a window
    for (let i = 0; i < 12; i++) { const [c, vx] = paths[i % 4]; w.balls.push({ ...makeBall(w, 1 + i * 30), x: cellX(0) + c * CELL + CELL / 2, vx, vy: -Math.sqrt(1500 * 1500 - vx * vx) }); }
    return { world: w, events: [], simulate: 7 };
  } },
  { id: 'spinGlow', event: 'spinner', name: 'Spinners glow while they spin, light the dark around them, and fade as they stop', stage: () => {
    const w = stage(['8 8 8 8 8 8 8 8 8 8 8 8 8 8 8', '. . 8 . 8 . . . . . 8 . 8 . .', '. . 8 p1 8 . . . . . 8 p1 8 . .', '. . 8 . 8 . . . . . 8 . 8 . .'], { volley: 1, lowestRow: 11, midnight: true });
    const f = flying(w);
    for (const [c, at] of [[3, 1], [3, 60], [11, 400], [11, 460]]) f.balls.push({ ...makeBall(f, at), x: cellX(c) + CELL / 2 + 5, vx: 0, vy: -1500 });
    f.balls.push({ ...makeBall(f, 1100), x: cellX(7) + CELL / 2, vx: 20, vy: -1499 }); // keeps the shot going while they slow
    return { world: f, events: [], simulate: 7 };
  } },
  { id: 'spotlight', event: 'switch', name: 'A switch turns on a spotlight that sweeps the dark', stage: () => {
    const w = stage(['# # # # # # # L@1 # # # # # # #', '.', '.', '.', '.', '8 8 . . . . . . . . . . . 8 8', '. . . 6 . . . . . . . 6 . . .', '.', '. 6 . . . . . . . . . . . 6 .', '.', '. . . . S1 . . . . . . . . . .'], { volley: 1, lowestRow: 9, midnight: true });
    return { world: w, events: fire(w, toward(w, 12, 4)), simulate: 7 };
  } },
  // One dark board of two (REQ-105).
  { id: 'attic', event: 'switch', name: 'Attic: the board behind is dark, tunnels let light in, and a switch in front turns its bulb on', stage: () => {
    const w = stage(ATTIC_FRONT, { volley: 5, lowestRow: 8, midnight: 'B', back: ATTIC_BACK.map(padRow) });
    w.launcherX = cellX(4) + CELL / 2;
    const ev = fire(w, toward(w, 12, 4));
    for (let i = 0; i < 4; i++) w.balls.push({ ...makeBall(w, 1 + i * 30), x: cellX(i % 2 ? 9 : 5) + CELL / 2 + 3, vx: 0, vy: -1500 });
    return { world: w, events: ev, simulate: 7 };
  } },
  { id: 'atticFlip', event: 'planeFlip', name: 'Attic: the dark board comes to the front, with its bulb lit', stage: () => {
    const w = stage(ATTIC_FRONT, { volley: 5, lowestRow: 8, midnight: 'B', back: ATTIC_BACK.map(padRow) });
    w.launcherX = cellX(7) + CELL / 2;
    const ev = fire(w, { x: 0.0001, y: -1 });
    w.balls.push({ ...makeBall(w, 300), x: cellX(4) + CELL / 2, vx: 0, vy: -1500 });
    return { world: w, events: ev, simulate: 7 };
  } },
  { id: 'flare', event: 'flare', name: 'Flare block lights up the midnight board', stage: () => {
    // Midnight (REQ-070): balls light their way up a dark board; the flare lights it wide, then fades.
    const w = stage(['. . . 6 6 6 6 6 6 6 6 6', '. . . 4 4 4 l3 4 4 4 4 4', '. . . . . . . . . . .', '. . . 2 2 2 . . . 2 2 2'], { volley: 3, midnight: true });
    w.launcherX = cellX(6) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 4 };
  } },
  { id: 'gem', event: 'gem', name: 'A ball breaks the gem', stage: () => {
    // A gem (REQ-074): only a ball's own hit breaks it; a bomb beside it leaves it alone.
    const w = stage(['. . . 4 4 b1 4 4 4', '. . . 4 . *2 . 4', '.', '. . . . . . . .'], { volley: 3 });
    w.launcherX = cellX(5) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 3 };
  } },
  { id: 'midnight', name: 'Midnight: fire and Meteor balls light more', stage: () => {
    // Midnight (REQ-070): a Meteor volley lights a wide warm circle; each block it hits glows and fades.
    const w = stage(['. . . 6 6 6 6 6 6 6 6 6', '. . . 4 4 4 4 4 4 4 4 4', '. . . . . . . . . . .', '. . . 2 2 . . R . . 2 2'], { volley: 4, midnight: true, madness: 'meteor' });
    w.meters[0].ready = true;
    w.launcherX = cellX(8) + CELL / 2;
    return { world: w, events: fire(w, { x: -0.25, y: -1 }), simulate: 4 };
  } },
  { id: 'rotorSteel', event: 'rotor', name: 'Rotating steel turns, and balls alone never break it', stage: () => {
    const w = stage(['. . . . . . . 9', '.', '.', '. . . . . . . R', '.', '.', '.'], { volley: 3 });
    w.launcherX = cellX(7) + CELL / 2 + 3;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 3 };
  } },
  { id: 'spinner', event: 'spinner', name: 'Spinner', stage: () => {
    const w = stage([...BASE.slice(0, 3), '. . . . . . . p1 . . . . . . .'], { volley: 3 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.0001, y: -1 }), simulate: 2.2 };
  } },
  { id: 'spinnerReveal', event: 'spinnerReveal', name: 'Spinner revealed', stage: () => {
    const w = stage([...BASE.slice(0, 3), '. . . . . . . p1 . . . . . . .']);
    return { world: w, events: damage(w, 6, 7, 9), simulate: 0 };
  } },
  { id: 'pushReveal', event: 'pushReveal', name: 'A push block breaks and leaves a steel push block', stage: () => {
    const w = stage([...BASE.slice(0, 3), '. . . . . . . U1 . . . . . . .']);
    return { world: w, events: damage(w, 6, 7, 9), simulate: 0 };
  } },
  { id: 'steelPush', name: 'Steel push block: charges every ball and never breaks', stage: () => {
    const w = stage(['. . . . . . 9 9 9', '. . . . . . 9 9 9', '.', '. . . . . . U . U'], { volley: 3, lowestRow: 4 });
    w.launcherX = cellX(7) + CELL / 2;
    return { world: w, events: fire(w, { x: 0.06, y: -1 }), simulate: 2.2 };
  } },
  { id: 'madness', event: 'madness', name: 'Madness volley', stage: () => {
    const w = base({ madness: 'mitosis' });
    w.meters[0].ready = true;
    return { world: w, events: fire(w, toward(w, 6, 7)), simulate: 2.4 };
  } },
  ...MADNESS_KINDS.map(madnessInAction),
  { id: 'creep', name: 'Creeping wall', stage: () => {
    // A creeping wall resting on three 1-HP blocks. They break at once, and the wall creeps down to the 9s
    // (at 2.5 cells/s here instead of 0.5, to keep the entry short). Two balls at the edges keep the shot running.
    const w = flying(stage(['. . . . . . 1 1 1', '.', '.', '. . . . . . 9 9 9'], { volley: 1, lowestRow: 8, walls: [{ axis: 'creep', row: 12, col: 6, len: 3, dir: 'down', speed: 120 }] }));
    for (const c of [0, 14]) w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(c) + CELL / 2, y: 1040, vx: 0, vy: -1500 });
    const ev = [6, 7, 8].flatMap((c) => damage(w, 11, c, 1));
    return { world: w, events: ev, simulate: 2.6 };
  } },
  { id: 'mutualFire', event: 'mutualFire', name: 'Mutual volley', stage: () => {
    const w = base({ madness: 'mutual' });
    w.mutual.held = true;
    const ev = fire(w, toward(w, 6, 5));
    return { world: w, events: ev, simulate: 2.4, mutualAt: 0.5 };
  } },
  { id: 'push', event: 'push', name: 'Push', stage: () => {
    const w = stage(['. . . . . . . 3', '. . . . . . . 3', '. . . . . . . u4'], { lowestRow: 5 });
    return { world: w, events: [{ type: 'push', c: 7, r0: 4, r1: 6 }], simulate: 0 };
  } },
  ...MADNESS_KINDS.map((k): ViewerEntry => ({
    id: `madnessReady-${k}`, event: 'madnessReady', name: `Madness ready: ${MADNESS_NAME[k]}`, stage: () => {
      const w = base({ madness: k, ...(k === 'moonlight' ? { midnight: true } : {}), ...(k === 'mirrorBack' ? { back: BASE } : {}) });
      w.meters[0].ready = k !== 'mutual';
      return { world: w, events: [{ type: 'madnessReady', kind: k }], simulate: 0, madness: { kinds: [k], text: madnessText(k, k) } };
    },
  })),
  { id: 'madnessReady-multi', event: 'madnessReady', name: 'Madness ready: Mega Mirror (combined)', stage: () => {
    const w = base({ madness: ['mega', 'mirror'] });
    for (const m of w.meters) m.ready = true;
    return { world: w, events: [{ type: 'madnessReady', kind: 'mirror' }], simulate: 0, madness: { kinds: ['mega', 'mirror'], text: combinedMadnessText(['mega', 'mirror']) } };
  } },
  { id: 'advance', event: 'advance', name: 'Rows advance', stage: () => ({ world: base(), events: [{ type: 'advance' }], simulate: 0 }) },
  { id: 'allClear', event: 'allClear', name: 'Success!', stage: () => ({ world: base(), events: [{ type: 'allClear' }], simulate: 0 }) },
  { id: 'oneShot', event: 'allClear', name: 'One shot: clearing the level with its first shot pays mad money', stage: () => ({ world: base(), events: [{ type: 'allClear', oneShot: true }], simulate: 0 }) },
  { id: 'mutualFinish', event: 'allClear', name: 'Mutual finish: clearing the level with the Mutual volley, for three stars, pays mad money', stage: () => ({ world: base(), events: [{ type: 'allClear', mutual: true }], simulate: 0 }) },
  { id: 'clear', event: 'clear', name: 'Level clear', stage: () => ({ world: base(), events: [{ type: 'clear' }], simulate: 0 }) },
  { id: 'fail', event: 'fail', name: 'Level failed', stage: () => ({ world: base(), events: [{ type: 'fail' }], simulate: 0 }) },
];

/**
 * Entries for things no campaign level uses yet: the chapter they are planned for, or 'idea' when nothing
 * is decided (REQ-053). Take an entry out once a level uses it.
 */
export const AHEAD: Record<string, number | 'idea'> = {
  halfPair: 'idea', halfElements: 'idea', halfKinds: 'idea', halfFireIce: 'idea', halfBomb: 'idea', halfOthers: 'idea', steelHalfKinds: 'idea', steelHalves: 'idea', steelPair: 'idea', halfMixed: 'idea', gateAngledSwitch: 'idea',
  steelFlare: 'idea', wallSpeed: 'idea', refill: 'idea', tornadoTunnel: 'idea', spiderBehind: 'idea', paddleBehind: 'idea',
};
/** "Planned for chapter 7", "Idea", or nothing for what is already in the game. */
export const statusOf = (id: string): string => {
  const a = AHEAD[id];
  return a === undefined ? '' : a === 'idea' ? 'Idea' : `Planned for chapter ${a}`;
};
/** An entry's name with its status in front. */
export const labelOf = (e: ViewerEntry): string => (statusOf(e.id) ? `${statusOf(e.id)}: ${e.name}` : e.name);

/** Registry events (with a sound or a visual) that no viewer entry shows; should be empty. */
export function uncoveredEffects(): EventType[] {
  const shown = new Set(VIEWER.map((v) => v.event));
  return (Object.keys(EFFECTS) as EventType[]).filter((t) => EFFECTS[t] && !shown.has(t));
}

