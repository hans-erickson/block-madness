// Breakable half blocks (REQ-141): one, or two that fit together, in a cell.
import { describe, expect, it } from 'vitest';
import { describe as pieceOf, flipToken } from '../../src/app/editor/pieces';
import { cloneWorld } from '../../src/sim/clone';
import { loadLevel, parseToken } from '../../src/sim/level';
import { Rules } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { CELL, FROZEN_SHOTS, cellX, cellY, type Block, type GameEvent, type World } from '../../src/sim/types';
import { breakableCount, createWorld, makeBall, totalBreakableHp } from '../../src/sim/world';

const pad = (r: string) => { const t = r.trim().split(/\s+/); while (t.length < 15) t.push('.'); return t.join(' '); };
const world = (rows: string[], opts: Record<string, unknown> = {}): World =>
  createWorld(loadLevel({ id: 't', name: 'T', seed: 3, volley: 1, stars: { three: 5, two: 9 }, lowestRow: 8, ...opts, rows: rows.map(pad) }));
const at = (w: World, r: number, c: number) => w.grid[r][c] as Block;
/** One ball flying straight up (or as given) from under column `c`. */
function shoot(w: World, c: number, over: Record<string, unknown> = {}): void {
  w.phase = 'flying';
  w.balls.push({ ...makeBall(w, 0), state: 'flying', x: cellX(c) + CELL / 2, y: cellY(4), vx: 0, vy: -1500, ...over });
}
/** Step until the ball has hit something, and return its events. */
function untilHit(w: World): GameEvent[] {
  const ev: GameEvent[] = [];
  for (let i = 0; i < 400 && !ev.some((e) => e.type === 'hit'); i++) ev.push(...step(w));
  return ev;
}
const rulesOn = (w: World) => { const ev: GameEvent[] = []; return { rules: new Rules(w, ev), ev }; };

describe('breakable half blocks (REQ-141)', () => {
  it('reads one half, two that fit, and nothing else', () => {
    expect(parseToken('5◣')).toMatchObject({ t: 'block', kind: 'std', hp: 5, slope: 0 });
    expect(parseToken('5◣3◥')).toMatchObject({ hp: 5, slope: 0, other: { hp: 3, slope: 3 } });
    expect(parseToken('4◢12◤')).toMatchObject({ hp: 4, slope: 1, other: { hp: 12, slope: 2 } });
    for (const bad of ['5◣3◣', '5◣3◢', '5◣3', '0◣', '5◣!1', 'h5◣', 's5◣']) expect(parseToken(bad), bad).toBeNull();
  });

  it.each([['◤', 1], ['◥', -1]])('%s sends a rising ball sideways until it breaks', (half, side) => {
    const w = world([`. . . . . . . 2${half}`, '. 9']);
    shoot(w, 7);
    untilHit(w);
    expect(Math.sign(w.balls[0].vx)).toBe(side);
    expect(Math.abs(w.balls[0].vy)).toBeLessThan(200); // a flat ball keeps a little climb
    expect(at(w, 9, 7).hp).toBe(1);
    shoot(w, 7);
    untilHit(w);
    expect(w.grid[9][7]).toBeNull();
  });

  it('lets balls through the empty half', () => {
    const w = world(['. . . . . . . 2◣', '. 9']);
    shoot(w, 7, { x: cellX(8) - 8, y: cellY(9) + 2, vx: 0, vy: -1500 });
    step(w); step(w);
    expect(at(w, 9, 7).hp).toBe(2);
  });

  it('counts, and gives a ball only the half it hits, and leaves the other', () => {
    const w = world(['. . . . . . . 5◥1◣', '. 9']);
    expect(breakableCount(w)).toBe(3);
    expect(totalBreakableHp(w)).toBe(15);
    const upper = at(w, 9, 7).id;
    shoot(w, 7);
    const ev = untilHit(w);
    expect(ev.filter((e) => e.type === 'break')).toHaveLength(1);
    expect(at(w, 9, 7)).toMatchObject({ id: upper, slope: 3, hp: 5 });
    expect(at(w, 9, 7).other).toBeUndefined();
    expect(breakableCount(w)).toBe(2);
  });

  it('keeps the second half when the first one breaks', () => {
    const w = world(['. . . . . . . 1◣5◥', '. 9']);
    shoot(w, 7);
    untilHit(w);
    expect(at(w, 9, 7)).toMatchObject({ slope: 3, hp: 5 });
  });

  it('takes area damage on both halves', () => {
    const w = world(['. . . . . . b1 9◤7◢', '. 9'], { bombBlast: 4 });
    const { rules } = rulesOn(w);
    rules.damage(9, 6, 1, 'ball');
    rules.drain();
    expect(at(w, 9, 7).hp).toBe(5);
    expect(at(w, 9, 7).other!.hp).toBe(3);
  });

  it('freezes only the half that is hit; a frozen half that breaks shatters the frozen one beside it', () => {
    const w = world(['. . . . . . . 5◥5◣', '. 9']);
    shoot(w, 7, { mutation: 'ice' });
    untilHit(w);
    expect(at(w, 9, 7).frozen).toBe(0);
    expect(at(w, 9, 7).other!.frozen).toBe(FROZEN_SHOTS);
    at(w, 9, 7).frozen = FROZEN_SHOTS;
    const { rules } = rulesOn(w);
    rules.damage(9, 7, 9, 'ball', at(w, 9, 7).other!.id);
    rules.drain();
    expect(at(w, 9, 7)).toMatchObject({ slope: 3, hp: 3 });
  });

  it('burns each half by itself, and at the end of a shot too', () => {
    const w = world(['. . . . . . . 9◥9◣', '. 9']);
    at(w, 9, 7).other!.burn = 3 * 240;
    fire(w, { x: 0.9, y: -0.4 });
    for (let i = 0; i < 9000 && w.phase === 'flying'; i++) step(w);
    expect(w.phase).toBe('aiming');
    expect(at(w, 8, 7).hp).toBe(9);
    expect(at(w, 8, 7).other).toMatchObject({ hp: 6, burn: 0 });
  });

  it('pushes the whole square, and keeps a pair in a copy', () => {
    const w = world(['. . . . . . . 5◥5◣', '. 9']);
    shoot(w, 7, { charged: true });
    untilHit(w);
    expect(w.grid[9][7]).toBeNull();
    expect(at(w, 10, 7)).toMatchObject({ slope: 3, hp: 5, other: { slope: 0, hp: 4 } });
    expect(cloneWorld(w).grid).toEqual(w.grid);
  });

  it('fails the level when a half reaches the fail line, and clears it with the last half', () => {
    const w = world(['. . . . . . . 1◥1◣'], { lowestRow: 1 });
    fire(w, { x: -0.9, y: -0.4 });
    for (let i = 0; i < 9000 && w.phase === 'flying'; i++) step(w);
    expect(w.phase).toBe('failed');
    const v = world(['. . . . . . . 1◥1◣']);
    shoot(v, 7); untilHit(v);
    expect(v.allClear).toBe(false);
    shoot(v, 7); untilHit(v);
    expect(v.allClear).toBe(true);
  });

  it('is a piece in the level editor', () => {
    for (const tok of ['5◣', '5◣3◥', '4◢12◤']) {
      const d = pieceOf(tok)!;
      expect(d.piece.id).toBe('half');
      expect(d.piece.write(d.props)).toBe(tok);
    }
    expect(flipToken('5◣3◥')).toBe('5◢3◤');
    expect(pieceOf('◣')!.piece.id).toBe('angled');
    expect(pieceOf('5')!.piece.id).not.toBe('half');
  });

  it('reads halves with an effect, and writes them in the editor', () => {
    expect(parseToken('f5◣i3◥')).toMatchObject({ kind: 'fire', hp: 5, slope: 0, other: { kind: 'ice', hp: 3, slope: 3 } });
    for (const tok of ['b5◣', 'c5◢', 'f5◤', 'i5◥', 'w5◣', 'u5◣', 'm5◣', 'l5◣', '5◣b2◥', 'f5◣i3◥']) {
      const d = pieceOf(tok)!;
      expect(d.piece.id, tok).toBe('half');
      expect(d.piece.write(d.props)).toBe(tok);
    }
    expect(pieceOf('u5')!.piece.id).toBe('push');
  });

  it('gives the ball the effect of the half it hits', () => {
    const w = world(['. . . . . . . f9◥i9◣', '. 9']);
    shoot(w, 7);
    untilHit(w);
    expect(w.balls[0].mutation).toBe('ice');
    const v = world(['. . . . . . . u9◤', '. 9']);
    shoot(v, 7); untilHit(v);
    expect(v.balls[0].charged).toBe(true);
    const m = world(['. . . . . . . m9◤', '. 9']);
    shoot(m, 7); untilHit(m);
    expect(m.balls[0].mad).toContain('mega');
  });

  it('a bomb half damages the half beside it and the blocks around', () => {
    const w = world(['. . . . . . 9 9◥b1◣', '. 9'], { bombBlast: 4 });
    shoot(w, 7); untilHit(w);
    expect(at(w, 9, 7)).toMatchObject({ slope: 3, hp: 5 });
    expect(at(w, 9, 6).hp).toBe(5);
  });

  it('a chain runs through halves, in the same square too, but not through plain ones', () => {
    const w = world(['. . . . . . . c9◥c1◣ c9◢c9◤ c9 . 9◥c9◣ c9', '. 9'], { chainDamage: 2 });
    shoot(w, 7); untilHit(w);
    expect(at(w, 9, 7).hp).toBe(7);
    expect([at(w, 9, 8).hp, at(w, 9, 8).other!.hp, at(w, 9, 9).hp]).toEqual([7, 7, 7]);
    expect([at(w, 9, 11).hp, at(w, 9, 11).other!.hp, at(w, 9, 12).hp]).toEqual([9, 9, 9]);
  });
});

describe('steel halves with an effect, and mixed squares (REQ-084, REQ-141)', () => {
  it('reads and writes them; the half that breaks comes first', () => {
    expect(parseToken('#f◣')).toMatchObject({ kind: 'fire', steel: true, slope: 0 });
    expect(parseToken('U◣◥')).toMatchObject({ kind: 'push', steel: true, other: { kind: 'steel', slope: 3 } });
    expect(parseToken('◣5◥')).toEqual(parseToken('5◥◣'));
    for (const tok of ['◣', '#f◣', '#i◢', '#w◤', '#l◥', 'U◣', '#f◣#i◥', '◣U◥']) expect([pieceOf(tok)!.piece.id, pieceOf(tok)!.piece.write(pieceOf(tok)!.props)], tok).toEqual(['angled', tok]);
    for (const tok of ['5◣◥', 'f5◣#i◥', '5◣U◥']) expect([pieceOf(tok)!.piece.id, pieceOf(tok)!.piece.write(pieceOf(tok)!.props)], tok).toEqual(['half', tok]);
    for (const [tok, id] of [['#f', 'steelElement'], ['U', 'steelPush'], ['#', 'steel']]) expect(pieceOf(tok)!.piece.id).toBe(id);
    for (const bad of ['#b◣', '#m◣', '#◣', '#f◣◣']) expect(parseToken(bad), bad).toBeNull();
  });

  it.each([['#f◤', 'fire'], ['#i◤', 'ice'], ['#w◤', 'heavy']])('%s sends a ball sideways with its effect, and never breaks', (tok, effect) => {
    const w = world([`. . . . . . . ${tok}`, '. 9']);
    for (let i = 0; i < 3; i++) {
      w.balls = [];
      shoot(w, 7); untilHit(w);
      expect(w.balls[0].mutation).toBe(effect);
      expect(w.balls[0].vx).toBeGreaterThan(1400);
    }
    expect(at(w, 9, 7)).toMatchObject({ steel: true, slope: 2 });
    expect(breakableCount(w)).toBe(1);
  });

  it('a steel push half charges, and a steel flare half flares', () => {
    const w = world(['. . . . . . . U◤ . . . #l◤', '. 9']);
    shoot(w, 7); untilHit(w);
    expect(w.balls[0].charged).toBe(true);
    shoot(w, 11);
    expect(untilHit(w).some((e) => e.type === 'flare')).toBe(true);
  });

  it('counts only the half that breaks, and leaves the steel when it does', () => {
    const w = world(['. . . . . . . 1◣#f◥']);
    expect([breakableCount(w), totalBreakableHp(w)]).toEqual([1, 1]);
    shoot(w, 7); untilHit(w);
    expect(at(w, 9 - 1, 7)).toMatchObject({ kind: 'fire', steel: true, slope: 3 });
    expect(w.allClear).toBe(true);
  });

  it('a bomb leaves the steel half alone', () => {
    const w = world(['. . . . . . b1 9◤◢', '. 9']);
    const { rules } = rulesOn(w);
    rules.damage(9, 6, 1, 'ball');
    rules.drain();
    expect(at(w, 9, 7)).toMatchObject({ hp: 4, other: { kind: 'steel', hp: 1, slope: 1 } });
  });

  it('steel that melts beside a half becomes half a block of slag, and the other half stays', () => {
    const w = world(['. . . . . . . 9◤◢', '. 9']);
    shoot(w, 0);
    const steel = at(w, 9, 7).other!;
    steel.heat = 0.99999; steel.heatPool = 1; steel.warmAt = w.time; w.heating = true;
    for (let i = 0; i < 20; i++) step(w);
    expect(at(w, 9, 7)).toMatchObject({ slag: true, slope: 1, other: { hp: 9, slope: 2 } });
    expect(breakableCount(w)).toBe(3);
  });
});
