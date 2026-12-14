// The tornado changing boards (REQ-099): around the side, through a tunnel, or dropping the balls into one.
import { describe, expect, it } from 'vitest';
import { VIEWER } from '../../src/app/fx-scripts';
import { hashWorld } from '../../src/sim/hash';
import { recall, step } from '../../src/sim/sim';
import { RELEASE_STEPS } from '../../src/sim/tornado';
import { CELL, TRAP_HITS, W, cellY, type Ball, type GameEvent, type World } from '../../src/sim/types';
import { cloneWorld } from '../../src/sim/clone';
import { createWorld, makeBall } from '../../src/sim/world';
import { X, lvl } from './helpers';

const full = (r: string) => { const t = r.split(/\s+/); while (t.length < 15) t.push('.'); return t.join(' '); };
const CAGE = ['. . . . #', '.', '.', '.', '. . . . #', '.'].map(full);
const WORK = ['.', '.', '. . . . . . . . . . . T', '.', '.', '3 3 3 . . . . . . . . . 3 3 3'].map(full);
const NO_TUNNEL = WORK.map((r) => r.replace('T', '.'));
const KINDS = ['side', 'tunnel', 'drop'] as const;

/** Two balls trapped on board `plane`, with blocks only on the other one. */
function board(cross: string | undefined, plane: 0 | 1 = 1, work = WORK): World {
  // Tunnels are always written in the front rows.
  const front = plane ? work : CAGE.map((r, i) => (work[i].includes('T') ? work[i] : r));
  const back = plane ? CAGE : work.map((r) => r.replace('T', '.'));
  const w = createWorld(lvl(front, { lowestRow: 8, back, ...(cross ? { cross } : {}) }));
  w.phase = 'flying';
  w.balls = [0, 1].map((i): Ball => ({
    ...makeBall(w, 0), state: 'flying', plane, x: X(4) + i * 6, y: cellY(11) + i * 20, vx: 0, vy: i ? 1500 : -1500,
    idle: RELEASE_STEPS - 10, idleHits: TRAP_HITS,
  }));
  return w;
}
function run(w: World, until: (w: World, ev: GameEvent[]) => boolean, max = 12 * 240): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < max; i++) { const ev = step(w); all.push(...ev); if (until(w, ev)) return all; }
  throw new Error('never happened');
}
const has = (t: GameEvent['type']) => (_: World, ev: GameEvent[]) => ev.some((e) => e.type === t);

describe('the tornado changes boards (REQ-099)', () => {
  it.each(KINDS.flatMap((k) => [[k, 1], [k, 0]] as const))('%s: takes every ball off board %i to the other one', (kind, plane) => {
    const w = board(kind, plane);
    const balls = [...w.balls], other = plane ? 0 : 1;
    const ev = run(w, has('tornadoGrab'));
    expect(ev.some((e) => e.type === 'freed')).toBe(false);
    // Each ball, at the moment it is back in play, is on the other board.
    const seen = new Set<number>();
    const rest = run(w, () => { for (const b of balls) if (w.balls.includes(b) && !seen.has(b.id)) { seen.add(b.id); expect(b.plane).toBe(other); expect(b.state).toBe('flying'); } return !w.tornado; });
    expect(seen.size).toBe(2);
    expect(rest.filter((e) => e.type === 'tornadoRelease')).toHaveLength(kind === 'drop' ? 0 : 1);
  });

  it('around the side: leaves past the edge it is nearer and comes in from the opposite one', () => {
    const w = board('side');
    run(w, has('tornadoGrab'));
    let last = 0;
    run(w, () => { if (w.tornado!.plane === 0) return true; last = w.tornado!.x; return false; });
    expect(last).toBeLessThan(-2 * CELL);
    expect(w.tornado!.x).toBeGreaterThan(W + 2 * CELL);
  });

  it('through the tunnel: the funnel changes boards in the tunnel', () => {
    const w = board('tunnel');
    run(w, has('tornadoGrab'));
    const ev = run(w, () => w.tornado!.plane === 0);
    expect(w.tornado).toMatchObject({ phase: 'dive', x: X(11) });
    expect(ev.filter((e) => e.type === 'tunnel')).toHaveLength(1);
  });

  it('drop-off: the funnel stays, and the balls go through one at a time', () => {
    const w = board('drop');
    run(w, has('tornadoGrab'));
    const at: number[] = [];
    run(w, (_, ev) => { if (ev.some((e) => e.type === 'tunnel')) { at.push(w.time); expect(w.tornado!.plane).toBe(1); } return at.length === 2; });
    expect(at[1]).toBeGreaterThan(at[0]);
  });

  it('by itself, a level drops the balls into its tunnel, or goes around the side when it has none', () => {
    for (const [work, kind] of [[WORK, 'drop'], [NO_TUNNEL, 'side']] as const) {
      const w = board(undefined, 1, work);
      run(w, has('tornado'));
      expect(w.tornado!.via!.kind).toBe(kind);
    }
  });

  it('never drops them through a tunnel whose other end sees no block, such as into a gem room', () => {
    const gemRoom = ['# # # #', '# *9 . T #', '# # # # #', '.', '.', '3 3 3 . . . . . . . . . 3 3 3'].map(full);
    const w = createWorld(lvl(gemRoom, { lowestRow: 8, back: ['.', '.', '. . . . #', '.', '. . . . #', '.'].map(full) }));
    w.phase = 'flying';
    w.balls = [{ ...makeBall(w, 0), state: 'flying', plane: 1, x: X(4), y: cellY(10) + CELL / 2, vx: 0, vy: 1500, idle: RELEASE_STEPS - 5, idleHits: TRAP_HITS }];
    run(w, has('tornado'));
    expect(w.tornado!.via!.kind).toBe('side');
  });

  it('the balls drop home when the named way needs a tunnel and there is none, or no block can be seen', () => {
    const sealed = ['# # # . . . . . . . . T', '# 9 #', '# # #', '.', '.', '.'].map(full);
    for (const w of [board('tunnel', 1, NO_TUNNEL), board('drop', 1, NO_TUNNEL), board(undefined, 1, sealed)]) {
      const ev = run(w, has('freed'));
      expect(ev.some((e) => e.type === 'tornado')).toBe(false);
    }
  });

  it('stays on its own board while that one has something to break', () => {
    const w = board('side');
    w.back!.grid[12][12] = { ...w.grid[8][0]! };
    run(w, has('tornado'));
    expect(w.tornado!.via).toBeUndefined();
  });

  it('Recall past the edge brings the balls home from inside the board', () => {
    const w = board('side');
    run(w, has('tornadoGrab'));
    run(w, () => w.tornado!.x < -CELL);
    w.canRecall = true;
    recall(w);
    for (const b of w.balls) { expect(b.x).toBeGreaterThan(0); expect(b.x).toBeLessThan(W); }
    run(w, () => w.phase !== 'flying');
  });

  it.each(KINDS)('%s is deterministic and survives a copy', (kind) => {
    const go = (w: World) => { for (let i = 0; i < 1500; i++) step(w); return hashWorld(w); };
    const a = board(kind);
    run(a, has('tornadoGrab'));
    expect(go(cloneWorld(a))).toBe(go(a));
  });

  it.each(['tornadoSide', 'tornadoTunnel', 'tornadoDrop'])('the viewer entry %s plays the whole rescue', (id) => {
    const s = VIEWER.find((v) => v.id === id)!.stage();
    const ev: GameEvent[] = [];
    let crossed = 0;
    for (let i = 0; i < s.simulate * 240 && s.world.phase === 'flying'; i++) {
      ev.push(...step(s.world));
      crossed = Math.max(crossed, s.world.balls.filter((b) => b.plane === 0).length);
    }
    expect(crossed).toBe(4);
    for (const t of ['tornado', 'tornadoGrab', 'tornadoGone', 'break'] as const) expect(ev.some((e) => e.type === t), t).toBe(true);
    expect(ev.some((e) => e.type === 'freed')).toBe(false);
  });
});
