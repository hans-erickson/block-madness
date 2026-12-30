// Chapter 14, Wildlife (REQ-072, DES-039): 131, 133, and 138. The birds matter, and there is no dead end.
import { isRescue } from '../../src/sim/flock';
import { describe, expect, it } from 'vitest';
import { toggleChannel } from '../../src/sim/rules';
import type { Level } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { hits, ids, named, play } from './wildlife-lib';

describe('Bird in the Hand (131)', () => {
  const L = named('Bird in the Hand');
  const isShelf = (row: number, col: number) => row === 4 && col >= 4 && col <= 10;
  const isRoof = (row: number, col: number) => row <= 2 && col >= 3 && col <= 11;
  /** Hits on the shelf over a sweep of first shots with some cages open; `whole`: only shots that leave the roof whole. */
  const shelf = (level: Level, free: string[], whole = false) => {
    let n = 0;
    for (let deg = 12; deg <= 168; deg += 4) {
      const w = createWorld(level), of = ids(w, L, isShelf), roof = ids(w, L, isRoof);
      expect([of.size, roof.size]).toEqual([7, 5]);
      for (const ch of free) toggleChannel(w, ch, []);
      const ev = play(w, deg);
      if (whole && ![...roof].every((id) => w.grid.some((row) => row.some((c) => c?.id === id)))) continue;
      if (!ev.some(isRescue)) n += hits(ev, of);
    }
    return n;
  };
  it('the closed house keeps shots out, and either pair of doves gets balls to the shelf', () => {
    const alone = { ...L, birds: [] };
    expect(shelf(alone, [], true)).toBe(0);
    const none = shelf(alone, []);
    expect(shelf(L, ['1'])).toBeGreaterThan(none + 300);
    expect(shelf(L, ['2'])).toBeGreaterThan(none + 300);
  }, 60_000);
  it('with the shoulders broken, a volley from the middle gets in too', () => {
    // The user's note: from the middle it was nearly impossible to bounce a ball in.
    let inside = 0;
    for (let deg = 12; deg <= 168; deg += 4) {
      const w = createWorld({ ...L, birds: [] }), of = ids(w, L, isShelf), roof = ids(w, L, isRoof);
      w.grid.forEach((row, r) => row.forEach((c, i) => { if (c && roof.has(c.id) && i !== 7) w.grid[r][i] = null; }));
      w.launcherX = 360;
      if (hits(play(w, deg), of) > 0) inside++;
    }
    expect(inside).toBeGreaterThanOrEqual(8);
  }, 60_000);
});

describe('Pest Control (133)', () => {
  const L = named('Pest Control');
  it('a free shrike opens far more of the webs in the shaft than the balls do', () => {
    const broken = (free: boolean) => {
      let n = 0;
      for (let deg = 12; deg <= 168; deg += 6) {
        const w = createWorld(L);
        if (free) toggleChannel(w, '1', []);
        n += play(w, deg).filter((e) => e.type === 'webBreak').length;
      }
      return n / 27;
    };
    expect(broken(true)).toBeGreaterThan(broken(false) + 0.5);
  }, 60_000);
});

describe('Bait and Switch (138)', () => {
  const L = named('Bait and Switch');
  it('one trap door is open and one shut, and a peck swaps them', () => {
    const w = createWorld(L), down = () => w.paddles!.map((p) => (p.from + p.turn * (p.on ? 1 : 0) + 4) % 4 === 1);
    const before = down();
    expect(before.filter(Boolean)).toHaveLength(1);
    play(w, 90);
    expect(down()).toEqual(before.map((d) => !d));
  });
  it('a last nest can be broken whichever door is open, so there is no dead end', () => {
    // An early draft shut both doors at once: with the balls home before the peck, the last nest stayed out of reach.
    for (const side of [3, 11]) for (const pecks of [0, 1]) {
      let broke = 0;
      for (let deg = 12; deg <= 168; deg += 4) for (const x of [210, 360, 510]) {
        const w = createWorld(L);
        w.spiders = w.spiders.filter((s) => s.state === 'webbing' && s.col === side);
        w.grid.forEach((row, r) => row.forEach((c, i) => { if (c?.t === 'block' && c.kind !== 'steel' && !c.steel && !(c.kind === 'web' && i === side)) w.grid[r][i] = null; }));
        for (let k = 0; k < pecks; k++) toggleChannel(w, '1', []);
        w.launcherX = x;
        const ev = play(w, deg), storm = ev.findIndex(isRescue), web = ev.findIndex((e) => e.type === 'webBreak');
        if (web >= 0 && (storm < 0 || web < storm)) broke++;
      }
      expect(broke, `web in column ${side} after ${pecks} pecks`).toBeGreaterThan(3);
    }
  }, 60_000);
});
