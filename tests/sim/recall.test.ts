import { describe, expect, it } from 'vitest';
import { fire, recall, step } from '../../src/sim/sim';
import { RECALL_AFTER_STEPS } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { lvl, X } from './helpers';

describe('recall (REQ-013)', () => {
  it('is offered after 15 s of game time and ends the shot with an advance', () => {
    // 300 balls at 14-step spacing keep the shot running for > 15 s.
    const w = createWorld(lvl(['9 . . . . . 9'], { volley: 300, lowestRow: 5 }));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    recall(w); // too early: ignored
    expect(w.phase).toBe('flying');
    let n = 0;
    while (!w.canRecall && n < RECALL_AFTER_STEPS + 10) { step(w); n++; }
    expect(w.canRecall).toBe(true);
    expect(n).toBe(RECALL_AFTER_STEPS);
    recall(w);
    const ev = step(w);
    expect(w.phase).toBe('aiming');
    expect(ev.some((e) => e.type === 'advance')).toBe(true);
    expect(w.grid[4][0]).toMatchObject({ t: 'block' });
  });
});
