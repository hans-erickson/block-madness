// The Hex Madness levels (block-madness/hex-madness REQ-007).
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/levels';
import { HEX_LEVELS, HEX_SET, HEX_SOLUTIONS } from '../src/levels/hex';
import { PREVIEW_SET } from '../src/levels/preview';
import { laserLine, neighbors } from '../src/sim/hex';
import { replay } from '../src/sim/replay';
import { createWorld } from '../src/sim/world';

describe('hex levels', () => {
  it('are hexagonal, apart from the other sets, and each has a solution that clears it', () => {
    expect(HEX_LEVELS.length).toBeGreaterThanOrEqual(1);
    expect(HEX_SET.storeKey).not.toBe(PREVIEW_SET.storeKey);
    HEX_LEVELS.forEach((L, i) => {
      expect(L.hex, L.name).toBe(true);
      const sol = HEX_SOLUTIONS[String(i + 1).padStart(2, '0')];
      expect(replay(L, sol).outcome, L.name).toBe('cleared');
      expect(replay(L, { shots: sol.sturdy!.shots }).outcome, `${L.name}, sturdy`).toBe('cleared');
    });
    expect([...LEVELS, ...PREVIEW_SET.levels].some((L) => L.hex)).toBe(false);
  });
  it("The Queen's Cell: six armored blocks around the queen, and every laser points at the queen", () => {
    const w = createWorld(HEX_LEVELS[0]);
    let queen: [number, number] = [0, 0], top = 0, lasers = 0;
    w.grid.forEach((row, r) => row.forEach((c, i) => { if (c?.t === 'block' && c.kind === 'std' && c.hp > top) { top = c.hp; queen = [r, i]; } }));
    for (const [r, c] of neighbors(w, ...queen)) expect(w.grid[r][c]).toMatchObject({ t: 'block', kind: 'harden' });
    w.grid.forEach((row, r) => row.forEach((c, i) => {
      if (c?.t !== 'laser') return;
      lasers++;
      expect(laserLine(w, r, i, c.dir).map(String)).toContain(String(queen));
    }));
    expect(lasers).toBe(6);
  });
});
