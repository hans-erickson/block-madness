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
    const before = w.grid.flat().map((c) => (c && c.t === 'block' ? c.hp : null));
    recall(w);
    const ev: string[] = [];
    let steps = 0;
    for (; steps < 600 && w.phase === 'flying'; steps++) {
      for (const b of w.balls) expect(b.state).toBe('falling'); // queued balls stayed in the launcher
      ev.push(...step(w).map((e) => e.type));
    }
    expect(steps).toBeLessThan(360); // within 1.5 s of game time
    expect(w.phase).toBe('aiming');
    expect(ev).toContain('advance');
    expect(ev.filter((e) => e === 'hit' || e === 'pickup')).toHaveLength(0);
    expect(before.filter((x) => x !== null)).toEqual(w.grid.flat().map((c) => (c && c.t === 'block' ? c.hp : null)).filter((x) => x !== null));
    expect(w.grid[4][0]).toMatchObject({ t: 'block' });
  });
  it('falling balls drop straight down and the first to land sets the launch point', () => {
    const w = createWorld(lvl(['# # # # # # # # # # # # # # 9'], { volley: 1, lowestRow: 19 }));
    w.launcherX = X(3);
    fire(w, { x: 0.5, y: -1 });
    for (let i = 0; i < 60; i++) step(w);
    w.canRecall = true;
    const x = w.balls[0].x;
    recall(w);
    while (w.phase === 'flying') step(w);
    expect(w.launcherX).toBeCloseTo(x, 6);
  });
});
