import { describe, expect, it } from 'vitest';
import { canFireSecondary, fire, fireSecondary, runShot, step } from '../../src/sim/sim';
import { createWorld } from '../../src/sim/world';
import { lvl, X } from './helpers';

const L = () => lvl(['9 . . . . . 9', '. . . t1 . . .'], { volley: 8, lowestRow: 4 });

describe('secondary volley (REQ-022)', () => {
  it('arms on trigger break; returned balls can be fired while others fly', () => {
    const w = createWorld(L());
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    let ready = false;
    while (w.phase === 'flying' && w.secondary.pool < 4) {
      for (const e of step(w)) if (e.type === 'secondaryReady') ready = true;
    }
    expect(ready).toBe(true);
    expect(w.secondary.pool).toBe(4);
    const inFlight = w.balls.filter((b) => b.state === 'flying' || b.state === 'queued').length;
    expect(inFlight).toBeGreaterThan(0);
    expect(canFireSecondary(w)).toBe(true);
    fireSecondary(w, { x: 0.3, y: -1 });
    const queued = w.balls.filter((b) => b.state === 'queued');
    expect(queued.length).toBeGreaterThanOrEqual(4);
    expect(canFireSecondary(w)).toBe(false);
    runShot(w);
    expect(w.freeTurn).toBe(false);
    expect(w.grid[3][3]).toBeNull();
    expect(w.grid[4][0]).toMatchObject({ t: 'block' }); // advanced from row 5
  });

  it('unused, it becomes a free turn: no rows advance', () => {
    const w = createWorld(L());
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(ev.some((e) => e.type === 'freeTurn')).toBe(true);
    expect(w.freeTurn).toBe(true);
    expect(w.grid[5][0]).toMatchObject({ t: 'block' }); // did not advance
    expect(w.shotsUsed).toBe(1);
    expect(w.shot).toBe(2);
  });

  it('only one secondary per shot', () => {
    const w = createWorld(lvl(['9 . . t1 . . 9', '. . . t1 . . .'], { volley: 8, lowestRow: 4 }));
    w.launcherX = X(3);
    fire(w, { x: 0.0001, y: -1 });
    while (w.phase === 'flying' && w.secondary.pool < 2) step(w);
    fireSecondary(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.secondary.armed).toBe(false);
  });
});
