import { describe, expect, it } from 'vitest';
import { Rules } from '../../src/sim/rules';
import { canFireMutual, fire, fireMutual, runShot, step } from '../../src/sim/sim';
import type { GameEvent, World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { lvl, X } from './helpers';

const L = (opts: Record<string, unknown> = {}) =>
  lvl(['9 9 9 9 9 9 9 9 9 9 9 9 9 9 9'], { volley: 10, lowestRow: 10, madness: 'mutual', ...opts });

/** Fill the mutual meter with one combo break. */
function fill(w: World): GameEvent[] {
  const ev: GameEvent[] = [];
  const m = w.meters[0];
  m.value = m.cap - 2;
  w.combo = { len: 2, lastBreak: w.time };
  w.grid[15][0] = { t: 'block', id: 9999 + w.time, kind: 'std', hp: 1, maxHp: 1, hidesSpinner: false, webId: null, frozen: 0, burn: 0 };
  const r = new Rules(w, ev);
  r.damage(15, 0, 1, 'ball');
  r.drain();
  return ev;
}

describe('mutual madness (REQ-045)', () => {
  it('a full meter grants a reserve, and the meter empties', () => {
    const w = createWorld(L());
    const ev = fill(w);
    expect(ev).toContainEqual({ type: 'madnessReady', kind: 'mutual' });
    expect(w.mutual.held).toBe(true);
    expect(w.meters[0]).toMatchObject({ value: 0, ready: false });
  });
  it('fires a second volley of the whole ball count while the first is still in flight', () => {
    const w = createWorld(L());
    fill(w);
    w.launcherX = X(7);
    fire(w, { x: 0.3, y: -1 });
    let returned = 0;
    while (returned < 4) for (const e of step(w)) if (e.type === 'return') returned++;
    expect(w.balls.filter((b) => b.state === 'flying' || b.state === 'queued').length).toBeGreaterThan(0);
    expect(canFireMutual(w)).toBe(true);
    const before = w.balls.length;
    const ev = fireMutual(w, { x: -0.3, y: -1 });
    expect(ev).toContainEqual({ type: 'mutualFire', n: 10 });
    expect(w.balls.length - before).toBe(10);
    expect(w.balls.filter((b) => b.state === 'queued').every((b) => b.extra && b.x === w.firstReturnX)).toBe(true);
    expect(w.balls.slice(before).every((b) => b.mutual)).toBe(true); // drawn in the Mutual color (DES-013)
    expect(w.balls.slice(0, before).some((b) => b.mutual)).toBe(false);
    expect(w.mutual.held).toBe(false);
    runShot(w);
    expect(w.volley).toBe(10);
    fire(w, { x: 0.3, y: -1 });
    expect(w.balls).toHaveLength(10);
  });
  it('a clear in the shot that fired it says so, which pays a bonus, if it earns three stars; a clear with it still held does not (REQ-082)', () => {
    const clear = (useIt: boolean, shot = 2) => {
      const w = createWorld(L());
      w.shot = shot; w.shotsUsed = shot - 1;
      fill(w);
      w.launcherX = X(7);
      fire(w, { x: 0.3, y: -1 });
      while (!canFireMutual(w)) step(w);
      if (useIt) fireMutual(w, { x: -0.3, y: -1 });
      for (const row of w.grid) row.fill(null);
      return step(w).find((e) => e.type === 'allClear');
    };
    expect(clear(true)).toEqual({ type: 'allClear', mutual: true });
    expect(clear(true, 5)).toEqual({ type: 'allClear', mutual: true }); // the last three-star shot
    expect(clear(true, 6)).toEqual({ type: 'allClear' });
    expect(clear(false)).toEqual({ type: 'allClear' });
    expect(clear(false, 1)).toEqual({ type: 'allClear', oneShot: true });
    expect(clear(true, 1)).toEqual({ type: 'allClear', mutual: true, oneShot: true });
  });
  it('cannot be fired while aiming', () => {
    const w = createWorld(L());
    fill(w);
    expect(canFireMutual(w)).toBe(false);
    expect(fireMutual(w, { x: 0, y: -1 })).toEqual([]);
  });
  it('an unused reserve carries over to the next shot; rows still advance', () => {
    const w = createWorld(L());
    fill(w);
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    const ev = runShot(w);
    expect(ev.some((e) => e.type === 'advance')).toBe(true);
    expect(w.grid[9][0]).toMatchObject({ t: 'block' }); // the row at 10 advanced to 9
    expect(w.mutual.held).toBe(true);
    fire(w, { x: 0.0001, y: -1 });
    step(w);
    expect(canFireMutual(w)).toBe(true);
  });
  it('a meter filling while a reserve is held stays full, then grants the next reserve when it is fired', () => {
    const w = createWorld(L());
    fill(w);
    fill(w);
    expect(w.mutual.held).toBe(true);
    expect(w.meters[0]).toMatchObject({ ready: true });
    expect(w.meters[0].value).toBe(w.meters[0].cap);
    w.launcherX = X(7);
    fire(w, { x: 0.0001, y: -1 });
    step(w);
    const ev = fireMutual(w, { x: 0.2, y: -1 });
    expect(ev).toContainEqual({ type: 'madnessReady', kind: 'mutual' });
    expect(w.mutual.held).toBe(true);
    expect(w.meters[0]).toMatchObject({ value: 0, ready: false });
  });
});
