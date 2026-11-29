import { describe, expect, it } from 'vitest';
import { fire, runShot, step } from '../../src/sim/sim';
import { BURN_STEPS, BURN_TICK, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { Rules } from '../../src/sim/rules';
import { hpAt, lvl, X } from './helpers';

/** Keep a shot "in flight" with a parked ball so time passes without hits. */
function hold(w: World, n: number) {
  w.phase = 'flying';
  w.balls = [{ ...w.balls[0], id: -99, state: 'queued', fireAt: 1e9 } as World['balls'][number]];
  const ev = [];
  for (let i = 0; i < n; i++) ev.push(...step(w));
  return ev;
}

describe('burning (REQ-044)', () => {
  it('a burning block loses 1 HP per second for 3 seconds', () => {
    const w = createWorld(lvl(['. . . 5 . . .'], { lowestRow: 10 }));
    new Rules(w, []).ignite(10, 3);
    expect(w.grid[10][3]).toMatchObject({ burn: BURN_STEPS });
    hold(w, BURN_TICK);
    expect(hpAt(w, 10, 3)).toBe(4);
    const ev = hold(w, 2 * BURN_TICK);
    expect(hpAt(w, 10, 3)).toBe(2);
    expect(w.grid[10][3]).toMatchObject({ burn: 0 });
    expect(ev.filter((e) => e.type === 'dmg')).toHaveLength(2);
  });
  it('re-igniting restarts the burn', () => {
    const w = createWorld(lvl(['. . . 9 . . .'], { lowestRow: 10 }));
    const r = new Rules(w, []);
    r.ignite(10, 3);
    hold(w, BURN_TICK + 10);
    r.ignite(10, 3);
    expect(w.grid[10][3]).toMatchObject({ burn: BURN_STEPS, hp: 8 });
  });
  it('remaining burn damage is dealt when the shot ends (DEC-011)', () => {
    const w = createWorld(lvl(['. . . 5 . . .', '. . . . . . . 1'], { lowestRow: 10, volley: 1 }));
    new Rules(w, []).ignite(11, 3);
    w.launcherX = X(12);
    fire(w, { x: 0.0001, y: -1 }); // a quick shot up an empty column
    runShot(w);
    expect(hpAt(w, 10, 3)).toBe(2); // rows advanced: 5 − 3 burn damage
    expect(w.grid[10][3]).toMatchObject({ burn: 0 });
  });
  it('a block destroyed by burning can clear the level at the end of the shot', () => {
    const w = createWorld(lvl(['. . . 2 . . .'], { lowestRow: 10, volley: 1 }));
    new Rules(w, []).ignite(10, 3);
    w.launcherX = X(12);
    fire(w, { x: 0.0001, y: -1 });
    runShot(w);
    expect(w.phase).toBe('cleared');
  });
  it('inferno madness ignites every block a ball hits', () => {
    const w = createWorld(lvl(['. . . . . . . 9'], { lowestRow: 15, volley: 1 }));
    Object.assign(w.meters[0], { type: 'inferno', ready: true });
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    let lit = false;
    for (let i = 0; i < 300 && !lit; i++) lit = step(w).some((e) => e.type === 'ignite');
    expect(lit).toBe(true);
    expect(w.grid[15][7]).toMatchObject({ hp: 8 });
  });
});
