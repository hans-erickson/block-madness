import { describe, expect, it } from 'vitest';
import { stepBall } from '../../src/sim/physics';
import { Rules, gameHandler } from '../../src/sim/rules';
import { BALL_SPEED, CELL, cellX, cellY } from '../../src/sim/types';
import { createWorld, makeBall } from '../../src/sim/world';
import { hpAt, lvl } from './helpers';

function shootUp(w: ReturnType<typeof createWorld>, x: number, y: number, mutation: 'fire' | 'ice' | 'heavy' | null = null) {
  const ev: never[] = [];
  const h = gameHandler(w, new Rules(w, ev), ev, []);
  const b = makeBall(w, 0);
  Object.assign(b, { x, y, vx: 0, vy: -BALL_SPEED, state: 'flying', mutation });
  for (let i = 0; i < 40; i++) stepBall(w, b, h);
  return b;
}

describe('ball mutations (REQ-030)', () => {
  const x = cellX(3) + CELL / 2;
  it('fire block gives the ball fire; its next hit deals 2', () => {
    const w = createWorld(lvl(['. . . 9 . . .', '. . . . . . .', '. . . f1 . . .'], { lowestRow: 3 }));
    const b = shootUp(w, x, cellY(3) + CELL + 30);
    expect(b.mutation).toBe('fire');
    const w2 = createWorld(lvl(['. . . 9 . . .'], { lowestRow: 4 }));
    shootUp(w2, x, cellY(4) + CELL + 30, 'fire');
    expect(hpAt(w2, 4, 3)).toBe(7);
  });
  it('ice freezes a hardening block it hits', () => {
    const w = createWorld(lvl(['. . . h5 . . .'], { lowestRow: 4 }));
    shootUp(w, x, cellY(4) + CELL + 30, 'ice');
    expect(w.grid[4][3]).toMatchObject({ frozen: 1, hp: 4 });
  });
  it('heavy pierces one block per shot', () => {
    const w = createWorld(lvl(['. . . 9 . . .', '. . . 9 . . .'], { lowestRow: 4 }));
    const b = shootUp(w, x, cellY(4) + CELL + 30, 'heavy');
    expect(hpAt(w, 4, 3)).toBe(8); // pierced
    expect(hpAt(w, 5, 3)).toBe(8); // hit and reflected
    expect(b.vy).toBeGreaterThan(0);
  });
});
