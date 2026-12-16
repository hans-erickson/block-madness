// Polarity, magnets, electromagnets, filters, and Magnet madness (REQ-093..REQ-096, DES-049).
import { describe, expect, it } from 'vitest';
import { VIEWER } from '../../src/app/fx-scripts';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { parseToken } from '../../src/sim/level';
import { toggleChannel } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { CELL, MADNESS_ORDER, cellY, type GameEvent, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { scaleLevelJson } from '../../tools/human';
import { UP, X, lvl } from './helpers';

/** Fire one ball straight up from column c, with a polarity if given; collect the events. */
function shoot(w: World, c: number, pole?: 1 | -1, steps = 240 * 6, each: () => void = () => {}): GameEvent[] {
  w.launcherX = X(c);
  const out = [...fire(w, UP)];
  for (let i = 0; i < steps && w.phase === 'flying'; i++) {
    out.push(...step(w));
    if (i === 0 && pole) w.balls.forEach((b) => { b.pole = pole; });
    each();
  }
  return out;
}
const count = (ev: GameEvent[], t: string) => ev.filter((e) => e.type === t).length;

describe('polarity (REQ-093)', () => {
  it('reads its tokens, and scaling HP keeps the sign', () => {
    expect(parseToken('+5')).toMatchObject({ t: 'block', hp: 5, pole: 1 });
    expect(parseToken('-5')).toMatchObject({ t: 'block', hp: 5, pole: -1 });
    expect(parseToken('+')).toEqual({ t: 'pickup' });
    expect(parseToken('M')).toMatchObject({ t: 'pickup', money: true });
    expect(parseToken('X-@2')).toMatchObject({ t: 'well', pole: -1, ch: '2', swap: true });
    expect(parseToken('e@3')).toMatchObject({ t: 'emag', ch: '3', off: true });
    expect(scaleLevelJson({ rows: ['+4 -4 4'] }, 2).rows[0]).toBe('+8 -8 8');
  });
  it('a block polarizes a neutral ball, and the ball keeps it until it returns', () => {
    const w = createWorld(lvl(['+5 . . 9'], { volley: 1, lowestRow: 10 }));
    let last: number | undefined;
    const ev = shoot(w, 0, undefined, 2000, () => { if (w.balls[0]?.state === 'flying') last = w.balls[0].pole; });
    expect(count(ev, 'polarize')).toBe(1);
    expect(last).toBe(1);
    shoot(w, 8, undefined, 5);
    expect(w.balls.every((b) => !b.pole)).toBe(true); // the next shot starts neutral
  });
  it('the opposite pole sparks and leaves the ball neutral; the same pole does nothing', () => {
    for (const [pole, sparks, after] of [[-1, 1, undefined], [1, 0, 1]] as const) {
      const w = createWorld(lvl(['(+) . . 9'], { volley: 1, lowestRow: 10 }));
      let last: number | undefined, ev: GameEvent[] = [];
      w.launcherX = X(0);
      fire(w, UP);
      step(w);
      w.balls[0].pole = pole;
      while (w.balls[0].y > cellY(11)) ev = [...ev, ...step(w)];
      last = w.balls[0].pole;
      expect(count(ev, 'spark')).toBe(sparks);
      expect(last).toBe(after);
      expect(w.grid[10][0]).toMatchObject({ t: 'pickup', pole: 1 }); // the gate stays
    }
  });
  it('a filter lets only its own pole through', () => {
    for (const [pole, hp] of [[1, 8], [-1, 9], [undefined, 9]] as const) {
      const w = createWorld(lvl(['9', '[+]'], { volley: 1, lowestRow: 10 }));
      shoot(w, 0, pole);
      expect(w.grid.flat().find((c) => c?.t === 'block'), String(pole)).toMatchObject({ hp });
    }
  });
});

describe('magnets (REQ-094)', () => {
  const drift = (pole?: 1 | -1, off = false) => {
    const w = createWorld(lvl(['9', '.', '. . . . M+@1 . . . . . . . . S1'], { volley: 1, lowestRow: 8 }));
    if (off) toggleChannel(w, '1', []);
    let dx: number | null = null; // sideways drift as the ball passes the magnet's row
    shoot(w, 3, pole, 2000, () => { const b = w.balls[0]; if (dx === null && b && b.y < cellY(8)) dx = b.x - X(3); });
    return dx!;
  };
  it('pulls opposite balls, pushes like ones, and ignores neutral ones', () => {
    expect(drift()).toBe(0);
    expect(drift(-1)).toBeGreaterThan(5);
    expect(drift(1)).toBeLessThan(-5);
    expect(drift(-1, true)).toBe(0);
  });
  it('a swapping magnet changes its pole with its switch', () => {
    const w = createWorld(lvl(['9 X+@1 . S1'], { volley: 1 }));
    const m = () => w.grid.flat().find((c) => c?.t === 'well');
    toggleChannel(w, '1', []);
    expect(m()).toMatchObject({ pole: -1 });
    expect((m() as { off?: boolean }).off).toBeFalsy();
    toggleChannel(w, '1', []);
    expect(m()).toMatchObject({ pole: 1 });
  });
});

describe('electromagnets (REQ-095)', () => {
  it('holds a creeping wall against its motion, and lets go when switched off', () => {
    const w = createWorld(lvl(['. . . . . E@1 . . . . . . . 9 S1', '.', '.', '.', '.', '.', '.'], {
      volley: 1, lowestRow: 8, walls: [{ axis: 'creep', row: 12, col: 4, len: 3, dir: 'down', speed: 60 }],
    }));
    const y = () => w.walls[0].y!;
    const y0 = y();
    shoot(w, 0, undefined, 200, () => { w.balls.forEach((b) => { b.idle = 0; }); });
    const held = y();
    expect(held).toBeLessThan(y0); // pulled up
    expect(w.walls[0]).toMatchObject({ speed: 60 }); // its own motion is untouched
    toggleChannel(w, '1', []);
    for (let i = 0; i < 60 && w.phase === 'flying'; i++) step(w);
    expect(y()).toBeGreaterThan(held);
  });
  it('is solid to balls, and does not bend their paths', () => {
    const w = createWorld(lvl(['9 . E', '. . .'], { volley: 1, lowestRow: 8 }));
    let x = 0;
    shoot(w, 2, -1, 2000, () => { const b = w.balls[0]; if (b?.state === 'flying') { x = Math.max(x, Math.abs(b.x - X(2))); expect(b.y).toBeGreaterThan(cellY(9) + CELL * 0.9); } });
    expect(x).toBeLessThan(0.001);
  });
});

describe('Magnet madness (REQ-096)', () => {
  it('curves a ball into a block it would have missed; without it the ball flies straight', () => {
    for (const on of [true, false]) {
      const w = createWorld(lvl(['. . . . . 9'], { volley: 1, lowestRow: 10 }));
      w.launcherX = X(3) + 10;
      fire(w, UP);
      step(w);
      if (on) w.balls[0].mad = ['magnet'];
      for (let i = 0; i < 2000 && w.phase === 'flying'; i++) step(w);
      expect((w.grid.flat().find((c) => c?.t === 'block') as { hp: number }).hp < 9).toBe(on);
    }
  });
  it('turns a ball around past level, back to the blocks it left, and wears off', () => {
    const w = createWorld(lvl(['. . . . . . . 99 . 99'], { volley: 1, lowestRow: 8 }));
    w.launcherX = X(7);
    fire(w, UP);
    step(w);
    w.balls[0].mad = ['magnet'];
    let wasDown = false, turned = false;
    for (let i = 0; i < 3000 && w.phase === 'flying'; i++) {
      step(w);
      const b = w.balls[0];
      if (b?.state === 'flying') { if (b.vy > 0 && b.y > cellY(7)) wasDown = true; else if (wasDown && b.vy < 0) turned = true; }
    }
    expect(turned).toBe(true);
    expect(w.phase).toBe('aiming');
  });
  it('ignores blocks behind steel, and heads for the way in instead', () => {
    // A vault over the launcher, with blocks inside and steel below them, open only through one hole in its floor.
    const vault = ['# # # # # # .', '# 9 9 9 9 # .', '# # # # . # .'];
    const hits = (on: boolean) => {
      const w = createWorld(lvl(vault, { volley: 1, lowestRow: 8 }));
      w.launcherX = X(2);
      fire(w, UP);
      step(w);
      if (on) w.balls[0].mad = ['magnet'];
      let n = 0;
      const ids = new Set(w.grid.flat().filter((c) => c?.t === 'block' && c.kind !== 'steel').map((c) => (c as { id: number }).id));
      for (let i = 0; i < 240 * 4 && w.phase === 'flying'; i++) n += step(w).filter((e) => e.type === 'hit' && ids.has(e.id)).length;
      return n;
    };
    expect(hits(true)).toBeGreaterThan(hits(false));
  });
  it('stays out of Myriad', () => expect(MADNESS_ORDER).not.toContain('magnet'));
});

describe('in the effects viewer, and in the campaign from chapter 7 on', () => {
  it.each([['polarize', 'polarize'], ['spark', 'spark'], ['magnetSwitch', 'switch'], ['filter', 'hit'], ['emag', 'switch']])('%s shows %s', (id, type) => {
    const s = VIEWER.find((v) => v.id === id)!.stage(), seen = new Set<string>();
    for (let i = 0; i < s.simulate * 240; i++) {
      if (s.again && s.world.phase === 'aiming') fire(s.world, s.again);
      for (const e of step(s.world)) seen.add(e.type);
    }
    expect(seen.has(type)).toBe(true);
  });
  it('no campaign level uses them before chapter 7, or Magnet madness before chapter 9', () => {
    CAMPAIGN_LEVELS.forEach((L, i) => {
      if (i < 80) expect([L.madness].flat()).not.toContain('magnet');
      if (i >= 60) return;
      expect(L.rows.flat().some((t) => t.t === 'emag' || ('pole' in t && t.pole)), L.name).toBe(false);
    });
  });
});
