// Concept levels 46 to 48, the first drafts of chapter 14 (IDEA-058, T-310): the birds matter, and do what the level says.
import { describe, expect, it } from 'vitest';
import { PREVIEW_LEVELS } from '../src/levels/preview';
import { PATIENT, playShot } from '../src/sim/replay';
import { toggleChannel } from '../src/sim/rules';
import { cellX, cellY, type GameEvent, type Level, type World } from '../src/sim/types';
import { createWorld } from '../src/sim/world';

const named = (name: string): Level => PREVIEW_LEVELS.find((l) => l.name === name)!;
const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
const play = (w: World, deg: number): GameEvent[] => {
  const all: GameEvent[] = [];
  playShot(w, { dir: dir(deg) }, 1, undefined, true, undefined, (ev) => all.push(...ev), PATIENT);
  return all;
};
/** Ids of the breakable blocks that `pick` chooses by row (from the top of the level) and column. */
const ids = (w: World, L: Level, pick: (row: number, col: number) => boolean): Set<number> => {
  const top = L.lowestRow + L.rows.length - 1, out = new Set<number>();
  w.grid.forEach((cells, r) => cells.forEach((c, i) => { if (c?.t === 'block' && c.kind !== 'steel' && c.kind !== 'gem' && !c.steel && pick(top - r, i)) out.add(c.id); }));
  return out;
};
const hits = (ev: GameEvent[], of: Set<number>): number => ev.filter((e) => e.type === 'hit' && of.has((e as { id: number }).id)).length;

describe('The Thieving Magpie (46)', () => {
  const L = named('The Thieving Magpie');
  it('the magpie pecks even when only a shut room is left, so its doors open again', () => {
    // The dead end of an early draft: an empty field, the last blocks behind shut doors, and balls home before the peck.
    for (const deg of [30, 60, 90, 120, 150]) for (const shots of [0, 5]) {
      const w = createWorld(L);
      w.grid.forEach((row, r) => row.forEach((c, i) => { if (c?.t === 'block' && c.kind === 'std' && i < 9) w.grid[r][i] = null; }));
      for (let k = 0; k < shots && w.phase === 'aiming'; k++) play(w, 90);
      if (w.phase !== 'aiming') continue;
      expect(play(w, deg).filter((e) => e.type === 'switch'), `${deg}° after ${shots} shots`).toHaveLength(1);
    }
  }, 30_000);
  it('without the magpie the right room stays shut', () => {
    const count = (level: Level) => {
      let n = 0;
      for (let deg = 14; deg <= 166; deg += 8) {
        const w = createWorld(level), right = ids(w, L, (row, col) => row <= 3 && col >= 9);
        for (let k = 0; k < 2 && w.phase === 'aiming'; k++) { const ev = play(w, deg); if (ev.some((e) => e.type === 'tornado')) break; n += hits(ev, right); }
      }
      return n;
    };
    expect(count(L)).toBeGreaterThan(50);
    expect(count({ ...L, birds: [] })).toBe(0);
  }, 30_000);
});

describe('Pecking Order (47)', () => {
  const L = named('Pecking Order');
  /** Hits over a sweep of first shots with some cages open, on the blocks that `key` picks: a key's channel, or 'pit'. */
  const count = (free: string[], key: string) => {
    let n = 0;
    for (let deg = 12; deg <= 168; deg += 2) {
      const w = createWorld(L), of = new Set<number>();
      w.grid.forEach((row) => row.forEach((c, i) => { if (c?.t === 'block' && c.kind === 'std' && (c.key ?? (i >= 6 && i <= 8 ? 'pit' : '')) === key) of.add(c.id); }));
      for (const ch of free) toggleChannel(w, ch, []);
      n += hits(play(w, deg), of);
    }
    return n;
  };
  it('each bird opens the way to the next: the dove to the crow\'s key, the crow to the hawk\'s, and the hawk to the pit', () => {
    expect(count(['1'], '2')).toBeGreaterThan(1.5 * count([], '2'));
    expect(count([], '3')).toBe(0);
    expect(count(['2'], '3')).toBeGreaterThan(3);
    expect(count([], 'pit')).toBe(0);
    expect(count(['3'], 'pit')).toBeGreaterThan(40);
  }, 60_000);
});

describe('Nest Egg (48)', () => {
  const L = named('Nest Egg');
  const inNest = (row: number, col: number) => row >= 2 && row <= 3 && col >= 5 && col <= 9;
  it('the magpie pecks its own switch, never a timer', () => {
    for (const deg of [40, 75, 90, 105, 140]) {
      const w = createWorld(L);
      for (let k = 0; k < 6 && w.phase === 'aiming'; k++) {
        const n = w.shot, bird = w.birds![0];
        let near = '';
        playShot(w, { dir: dir(deg) }, 1, undefined, true, undefined, () => {
          if (near || bird.deed !== n) return;
          let best = Infinity;
          w.grid.forEach((row, r) => row.forEach((c, i) => {
            if (c?.t !== 'switch') return;
            const d = (cellX(i) + 24 - bird.x) ** 2 + (cellY(r) + 24 - bird.y) ** 2;
            if (d < best) { best = d; near = c.ch; }
          }));
        }, PATIENT);
        if (bird.deed === n) expect(near, `${deg}°, shot ${n}`).toBe('1');
      }
    }
  }, 30_000);
  it('without the magpie nothing gets into the nest', () => {
    const count = (level: Level) => {
      let n = 0;
      for (let deg = 14; deg <= 166; deg += 8) {
        const w = createWorld(level), nest = ids(w, L, inNest);
        for (let k = 0; k < 2 && w.phase === 'aiming'; k++) { const ev = play(w, deg); if (ev.some((e) => e.type === 'tornado')) break; n += hits(ev, nest); }
      }
      return n;
    };
    expect(count(L)).toBeGreaterThan(50);
    expect(count({ ...L, birds: [] })).toBe(0);
  }, 60_000);
  it('each timer works its own doors, so they can\'t undo each other', () => {
    const timers = L.rows.flat().filter((t) => t.t === 'switch' && t.timer).map((t) => (t as { ch: string }).ch);
    expect(new Set(timers).size).toBe(timers.length);
  });
});
