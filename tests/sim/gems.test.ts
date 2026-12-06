// Gem blocks (REQ-074, DES-036): an optional target that only a ball's own hit can break.
import { describe, expect, it } from 'vitest';
import { parseToken } from '../../src/sim/level';
import { playShot } from '../../src/sim/replay';
import { Rules } from '../../src/sim/rules';
import { isBreakable, type GameEvent } from '../../src/sim/types';
import { breakableCount, createWorld } from '../../src/sim/world';
import { hit, hpAt, lvl } from './helpers';

describe('gem blocks (REQ-074)', () => {
  it('parses *N as a gem that never counts as breakable', () => {
    expect(parseToken('*3')).toMatchObject({ t: 'block', kind: 'gem', hp: 3 });
    expect(parseToken('*0')).toBeNull();
    const w = createWorld(lvl(['. *2 . 1'], { lowestRow: 8 }));
    expect(isBreakable(w.grid[8][1])).toBe(false);
    expect(breakableCount(w)).toBe(1);
  });
  it('bombs, lasers, chains, and burning leave a gem alone', () => {
    const w = createWorld(lvl(['. *2 . .'], { lowestRow: 8 }));
    const ev: GameEvent[] = [];
    const rules = new Rules(w, ev);
    for (const src of ['bomb', 'laser', 'chain', 'burn'] as const) rules.damage(8, 1, 5, src);
    rules.drain();
    rules.ignite(8, 1);
    expect(hpAt(w, 8, 1)).toBe(2);
    const cell = w.grid[8][1];
    expect(cell && cell.t === 'block' && cell.burn).toBe(0);
    expect(ev).toEqual([]);
  });
  it('a bomb breaking beside it does not touch it', () => {
    const w = createWorld(lvl(['. *2 b1 .'], { lowestRow: 8 }));
    hit(w, 8, 2);
    expect(hpAt(w, 8, 1)).toBe(2);
  });
  it('a ball breaks it and the gem is taken at once', () => {
    const w = createWorld(lvl(['. *2 . .'], { lowestRow: 8 }));
    hit(w, 8, 1);
    expect(w.gemTaken).toBeUndefined();
    const ev = hit(w, 8, 1);
    expect(ev).toContainEqual({ type: 'gem', r: 8, c: 1 });
    expect(w.grid[8][1]).toBeNull();
    expect(w.gemTaken).toBe(true);
  });
  it('the level clears with the gem still there', () => {
    // The ball goes straight up the launcher's column into the only breakable block.
    const w = createWorld(lvl(['*3 . . . . . . 1'], { lowestRow: 8 }));
    w.launcherX = 7 * 48 + 24;
    playShot(w, { dir: [0.0001, -1] });
    expect(w.phase).toBe('cleared');
    expect(w.gemTaken).toBeUndefined();
  });
  it('a gem crossing the fail line is lost, never a failure', () => {
    const w = createWorld(lvl(['. . . . . . . . . . . . . . 9', '.', '.', '*3'], { lowestRow: 1 }));
    w.launcherX = 7 * 48 + 24;
    playShot(w, { dir: [0.0001, -1] }); // hits nothing breakable; the rows advance
    expect(w.grid[0][0]).toBeNull();
    expect(w.phase).toBe('aiming');
  });
});
