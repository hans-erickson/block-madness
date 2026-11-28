import { describe, expect, it } from 'vitest';
import { EXTRA_LEVELS } from '../src/levels';
import { fire, step } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { X } from './sim/helpers';

describe('simulation budget (REQ-038)', () => {
  it('runs 4× speed (960 steps/s) with 100 balls well within a frame budget', () => {
    const w = createWorld(EXTRA_LEVELS.stress);
    w.launcherX = X(3);
    fire(w, { x: 0.15, y: -1 });
    for (let i = 0; i < 1500; i++) step(w); // all 100 balls launched and trapped above the steel floor
    expect(w.balls.length).toBeGreaterThanOrEqual(90);
    const t0 = performance.now();
    for (let i = 0; i < 960; i++) step(w);
    const ms = performance.now() - t0;
    console.log(`960 steps with ${w.balls.length} balls: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(1000); // < 1 s of CPU per second of game at 4×
  });
});
