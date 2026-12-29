// Angled one-way gates (REQ-142).
import { describe, expect, it } from 'vitest';
import { describe as pieceOf, flipToken } from '../../src/app/editor/pieces';
import { loadLevel, parseToken } from '../../src/sim/level';
import { toggleChannel } from '../../src/sim/rules';
import { step } from '../../src/sim/sim';
import { trapRoom } from '../../src/sim/tornado';
import { CELL, GATE_VEC, cellX, cellY, type Ball, type GateDir, type World } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';

const pad = (r: string) => { const t = r.trim().split(/\s+/); while (t.length < 15) t.push('.'); return t.join(' '); };
const world = (rows: string[]): World =>
  createWorld(loadLevel({ id: 't', name: 'T', seed: 3, volley: 1, stars: { three: 5, two: 9 }, lowestRow: 8, rows: rows.map(pad) }));
const TOKENS: [string, GateDir][] = [['↗', 'ne'], ['↖', 'nw'], ['↘', 'se'], ['↙', 'sw']];
/** A ball that starts two cells from the middle of (9, 7) and flies through it along (vx, vy); its direction half a second of flight later. */
function through(tok: string, vx: number, vy: number): { x: number; y: number } {
  const w = world([`. . . . . . . ${tok}`, '. 9']);
  w.phase = 'flying';
  const b: Ball = { ...makeBall(w, 0), state: 'flying', x: cellX(7) + CELL / 2 - vx * CELL * 2, y: cellY(9) + CELL / 2 - vy * CELL * 2, vx: vx * 1500, vy: vy * 1500 };
  w.balls.push(b);
  for (let i = 0; i < 25; i++) step(w);
  return { x: b.vx / 1500, y: b.vy / 1500 };
}

describe('angled one-way gates (REQ-142)', () => {
  it.each(TOKENS)('%s is read, and written in the editor', (tok, dir) => {
    expect(parseToken(tok)).toEqual({ t: 'gate', dir });
    expect(parseToken(`${tok}@2`)).toEqual({ t: 'gate', dir, ch: '2' });
    const d = pieceOf(`${tok}@2`)!;
    expect(d.piece.id).toBe('angledGate');
    expect(d.piece.write(d.props)).toBe(`${tok}@2`);
  });

  it.each(TOKENS)('%s passes balls from one side and turns them aside from the other', (tok, dir) => {
    const [gx, gy] = GATE_VEC[dir];
    // The two straight ways that go with the gate, then the two against it, which leave along each other's axis.
    for (const [vx, vy] of [[Math.sign(gx), 0], [0, Math.sign(gy)]]) {
      const v = through(tok, vx, vy);
      expect(v.x * vx + v.y * vy, `with ${vx},${vy}`).toBeGreaterThan(0.99);
      const u = through(tok, -vx, -vy);
      expect(vx ? Math.sign(u.y) * Math.sign(gy) : Math.sign(u.x) * Math.sign(gx), `against ${-vx},${-vy}`).toBe(1);
      expect(vx ? Math.abs(u.y) : Math.abs(u.x)).toBeGreaterThan(0.98);
    }
  });

  it('a switch turns it around', () => {
    const w = world(['. . . . . . . ↗@1 . . ↘@1', '. 9 . . S1']);
    toggleChannel(w, '1', []);
    expect(w.grid[9][7]).toMatchObject({ dir: 'sw' });
    expect(w.grid[9][10]).toMatchObject({ dir: 'nw' });
  });

  it('mirrors in the editor', () => {
    expect(flipToken('↗')).toBe('↖');
    expect(flipToken('↘@1')).toBe('↙@1');
  });

  it('a room behind one is a trap, also for a ball above the slant in the gate\'s own cell', () => {
    const rows = ['. . . . # # # #', '. . . . # . . #', '. . . . # ↗ . #', '. . . . # . # #', '9'];
    const w = world(rows);
    const ball = (x: number, y: number) => ({ ...makeBall(w, 0), x, y });
    for (const b of [ball(cellX(6) + 20, cellY(11) + 20), ball(cellX(5) + CELL * 0.75, cellY(10) + CELL * 0.25)]) {
      const room = trapRoom(w, b);
      expect(room).not.toBeNull();
      expect(room!.gates).toEqual([{ r: 10, c: 5 }]);
      expect(room!.cells.size).toBe(3);
    }
    expect(trapRoom(w, ball(cellX(5) + CELL * 0.25, cellY(10) + CELL * 0.75))).toBeNull(); // below the slant: the way out
  });
});
