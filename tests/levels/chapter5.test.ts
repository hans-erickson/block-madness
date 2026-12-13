// Chapter 5, Moving Parts (REQ-072, DES-039): each level's walls, switches, and doors do what its idea says.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { fire, step } from '../../src/sim/sim';
import { toggleChannel } from '../../src/sim/rules';
import { CELL, cellY, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { UP } from '../sim/helpers';

const world = (id: string): World => createWorld(CAMPAIGN_LEVELS.find((l) => l.id === id)!);

/** Let time pass: one ball runs from side to side below the board while the walls move. */
function pass(w: World, seconds: number, each: () => void = () => {}): void {
  fire(w, UP);
  step(w);
  w.balls.length = 1;
  for (let i = 0; i < seconds * 240; i++) {
    const b = w.balls[0];
    b.y = cellY(6);
    b.vy = 0;
    b.vx = b.vx < 0 ? -1500 : 1500;
    b.idle = 0;
    step(w);
    each();
  }
}
const clear = (w: World, cells: [number, number][]) => cells.forEach(([r, c]) => {
  expect(w.grid[r][c], `a block at row ${r}, column ${c}`).toBeTruthy();
  w.grid[r][c] = null;
});
/** The cells a ball can reach from below through empty space, pickups, open doors, and gates it may pass upward. */
function reach(w: World): Set<string> {
  const seen = new Set<string>(), todo: [number, number][] = [[1, 7]];
  while (todo.length) {
    const [r, c] = todo.pop()!;
    if (r < 1 || r > 19 || c < 0 || c > 14 || seen.has(`${r},${c}`)) continue;
    const cell = w.grid[r][c];
    const open = !cell || cell.t === 'pickup' || cell.t === 'well' || (cell.t === 'door' && cell.open) || (cell.t === 'gate' && cell.dir === 'up');
    const walled = w.walls.some((m) => {
      const wide = m.axis === 'h' || m.axis === 'creep';
      const r0 = m.row, c0 = Math.round(m.x / CELL);
      return wide ? r === r0 && c >= c0 && c < c0 + m.len : c === c0 && r >= r0 && r < r0 + m.len;
    });
    if (!open || walled) continue;
    seen.add(`${r},${c}`);
    todo.push([r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]);
  }
  return seen;
}

describe('chapter 5 mechanisms (REQ-072, DES-039)', () => {
  it('Short Leash: the wall stays under the doorway until the blocks beside it break', () => {
    const held = world('short-leash');
    pass(held, 6);
    expect(Math.round(held.walls[0].x / CELL)).toBeGreaterThanOrEqual(5);
    expect(Math.round(held.walls[0].x / CELL)).toBeLessThanOrEqual(6);
    const free = world('short-leash');
    clear(free, [[15, 2], [15, 3], [15, 4]]);
    let least = 99;
    pass(free, 12, () => { least = Math.min(least, free.walls[0].x / CELL); });
    expect(least).toBeLessThan(1);
  });

  it('Treasure Rooms: breaking the blocks ahead of a wall opens its room', () => {
    const w = world('treasure-rooms');
    expect(reach(w).has('18,3')).toBe(false); // the doorway; the bomb is the next cell in
    clear(w, [[17, 4], [18, 4]]);
    pass(w, 6);
    expect(reach(w).has('18,3')).toBe(true);
    expect(reach(w).has('18,11')).toBe(false); // the other room is still sealed
  });

  it('Treasure Rooms: a wall that has crossed the board leaves the other doorway at least two columns clear', () => {
    const w = world('treasure-rooms');
    const open = (col: number) => [17, 18].every((r) => !w.grid[r][col] && !w.walls.some((m) => m.axis === 'creepX' && m.col === col));
    clear(w, [[18, 10], [17, 10], [18, 8], [18, 6], [16, 6], [16, 7], [16, 8]]); // everything in the right wall's way
    pass(w, 20);
    clear(w, [[18, 4], [17, 4]]); // then the left room's blocks
    pass(w, 20);
    expect([3, 4].map(open)).toEqual([true, true]);
    expect([10, 11].map(open)).toEqual([true, true]);
  });

  it('Portcullis: breaking the three blocks shuts the main doorway and leaves the side slots', () => {
    const w = world('portcullis');
    const row = 16; // the steel row with the doorway
    expect(reach(w).has(`${row},7`) || reach(w).has(`${row},6`)).toBe(true);
    clear(w, [[17, 6], [17, 7], [17, 8]]);
    pass(w, 8);
    const r = reach(w);
    for (const c of [6, 7, 8]) expect(r.has(`${row},${c}`), `doorway column ${c}`).toBe(false);
    expect(r.has(`${row},1`) && r.has(`${row},13`)).toBe(true);
  });

  it('Switchyard: the switch opens one vault and shuts the other', () => {
    const w = world('switchyard');
    const open = () => [0, 14].map((c) => { const d = w.grid[16][c]; return d?.t === 'door' && d.open; });
    expect(open()).toEqual([false, true]);
    toggleChannel(w, '1', []);
    expect(open()).toEqual([true, false]);
  });

  it('The Grinder: the arena is reached through its gates, and the bombs only through the switched doors', () => {
    const w = world('the-grinder');
    expect(reach(w).has('18,0')).toBe(true);
    expect(reach(w).has('18,7')).toBe(false);
    toggleChannel(w, '1', []);
    expect(reach(w).has('18,7')).toBe(true);
  });

  it('The Grinder: both +1s lie in the open under the arena gates', () => {
    const w = world('the-grinder'), at = w.grid.flatMap((row, r) => row.flatMap((c, i) => (c?.t === 'pickup' && !c.money ? [[r, i]] : [])));
    expect(at).toEqual([[12, 3], [12, 11]]);
    for (const [r, c] of at) for (let k = 3; k < r; k++) expect(w.grid[k][c], `row ${k}`).toBeNull(); // nothing below them
  });
  it('The Grinder: after two shots the low portals wrap to the top, above the ceiling', () => {
    const w = world('the-grinder');
    const rows = () => w.grid.flatMap((row, r) => row.filter((c) => c?.t === 'portal').map(() => r)).sort((a, b) => a - b);
    expect(rows()).toEqual([2, 2, 14, 14]);
    for (let s = 0; s < 2; s++) { fire(w, UP); w.balls.length = 0; step(w); }
    expect(w.phase).toBe('aiming');
    expect(rows()).toEqual([12, 12, 19, 19]);
    expect(w.grid[17].filter((c) => c?.t === 'block')).toHaveLength(15); // the ceiling, two rows below them
  });

  it('Clockwork: the doorstops hide the switch, and the switch opens the way to the gem', () => {
    const w = world('clockwork');
    expect(reach(w).has('16,1')).toBe(false); // beside the switch
    clear(w, [[15, 4], [16, 4]]);
    pass(w, 5);
    expect(reach(w).has('16,1')).toBe(true);
    expect(reach(w).has('18,7')).toBe(false); // beside the gem
    const door = w.grid[17][8];
    expect(door?.t === 'door' && !door.open).toBe(true);
    toggleChannel(w, '1', []);
    expect(reach(w).has('17,8')).toBe(true);
  });
});
