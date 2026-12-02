import { describe, expect, it } from 'vitest';
import { EXTRA_LEVELS } from '../src/levels';
import { evenDirs } from '../src/sim/math';
import { fire, step } from '../src/sim/sim';
import { CELL, cellX, cellY } from '../src/sim/types';
import { createWorld, makeBall } from '../src/sim/world';

describe('simulation budget (REQ-038)', () => {
  it('runs 4× speed (960 steps/s) with 100 balls well within a frame budget', () => {
    const w = createWorld(EXTRA_LEVELS.stress);
    fire(w, { x: -0.05, y: -1 });
    for (let i = 0; i < 1500; i++) step(w); // all 100 balls launched and trapped above the steel floor
    expect(w.balls.length).toBeGreaterThanOrEqual(90);
    const t0 = performance.now();
    for (let i = 0; i < 960; i++) step(w);
    const ms = performance.now() - t0;
    console.log(`960 steps with ${w.balls.length} balls: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(1000); // < 1 s of CPU per second of game at 4×
  });

  it('keeps up at 2× with an Overload (120 bonus balls) on top of the 100-ball stress shot (REQ-038, REQ-052)', () => {
    const w = createWorld(EXTRA_LEVELS.stress);
    fire(w, { x: -0.05, y: -1 });
    for (let i = 0; i < 1500; i++) step(w);
    const cx = cellX(7) + CELL / 2, cy = cellY(8) + CELL / 2;
    for (const d of evenDirs(120, 0.1)) {
      const b = makeBall(w, w.time);
      Object.assign(b, { state: 'flying', extra: true, x: cx + d.x * 24, y: cy + d.y * 24, vx: d.x * 1500, vy: d.y * 1500 });
      w.balls.push(b);
    }
    const t0 = performance.now();
    for (let i = 0; i < 480; i++) step(w);
    const ms = performance.now() - t0;
    console.log(`480 steps with up to ${w.balls.length} balls: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(1000); // < 1 s of CPU per second of game at 2×
  });
});
