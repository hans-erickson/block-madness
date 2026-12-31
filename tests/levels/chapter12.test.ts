// Chapter 12, Switchwork (REQ-072, DES-039): the levels came from the concept set, with their tests.
import { describe, expect, it } from 'vitest';
import { hasGem } from '../../src/app/game';
import { CAMPAIGN_LEVELS } from '../../src/levels/campaign';
import { playShot } from '../../src/sim/replay';
import { fire, step } from '../../src/sim/sim';
import { BALL_SPEED, CELL, VISIBLE_ROWS, type GameEvent, type Level, type Token, type World } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';

const CH12 = CAMPAIGN_LEVELS.slice(110, 120);
const STEEL: Token = { t: 'block', kind: 'steel', hp: 1, hidesSpinner: false };

describe('chapter 12 mechanisms (REQ-072, DES-039)', () => {
  const named = (name: string): Level => CH12.find((l) => l.name === name)!;
  const aim = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
  const swap = (L: Level, f: (t: Token) => Token): Level => ({ ...L, rows: L.rows.map((row) => row.map(f)) });
  /** The rows of empty space and bumpers above the level's own top row, which the file rows below don't count. */
  const lead = (L: Level): number => L.rows.findIndex((row) => row.some((t) => t.t !== 'empty' && t.t !== 'bumper'));
  /** First shots at 10° to 170° by 2°: their events, and whether one hits a breakable block whose file row and column pass `at` (before any tornado, which drops balls anywhere). */
  const firsts = (L: Level, at: (row: number, col: number) => boolean = () => false): { ev: GameEvent[]; hit: boolean; w: World }[] => {
    const out = [], top = L.lowestRow + L.rows.length - 1 - lead(L);
    for (let deg = 10; deg <= 170; deg += 2) {
      const w = createWorld(L), ids = new Set<number>(), ev: GameEvent[] = [];
      w.grid.forEach((row, r) => row.forEach((c, k) => { if (c?.t === 'block' && c.kind !== 'steel' && !c.steel && at(top - r, k)) ids.add(c.id); }));
      playShot(w, { dir: aim(deg) }, 1, 240 * 30, true, undefined, (e) => ev.push(...e));
      const own = ev.findIndex((e) => e.type === 'tornado'), before = own < 0 ? ev : ev.slice(0, own);
      out.push({ ev, hit: before.some((e) => e.type === 'hit' && ids.has(e.id)), w });
    }
    return out;
  };
  const count = <T>(v: T[], f: (x: T) => boolean): number => v.filter(f).length;

  it('is in the agreed order, with its gem in Level Flight', () => {
    expect(CH12.map((l) => l.name)).toEqual(['Revolving Doors', 'Slow Fuse', 'Airlock', 'Between the Lines', 'Event Horizon', 'Level Flight', 'Burn Through', 'Fireworks Factory', 'Cyclotron', 'Showstopper']);
    expect(CH12.filter(hasGem).map((l) => l.name)).toEqual(['Level Flight']);
    expect(named('Level Flight').madness).toBe('mirrorSide');
    for (const n of ['Slow Fuse', 'Burn Through']) expect(named(n).rows.flat().filter((t) => t.t === 'pickup' && t.money), n).toHaveLength(1);
  });
  it('Revolving Doors: the doors turn, and first shots get into the rooms', () => {
    const f = firsts(named('Revolving Doors'), (r) => r <= 3);
    expect(count(f, (x) => x.ev.some((e) => e.type === 'rotor'))).toBeGreaterThanOrEqual(15);
    expect(count(f, (x) => x.hit)).toBeGreaterThanOrEqual(5);
  }, 90_000);
  it('Airlock: the hatches are never open inward together, and only the switch lets balls into the cabin', () => {
    const L = named('Airlock'), cabin = (r: number, c: number) => r <= 5 && c >= 4 && c <= 10;
    const hatch = (w: World, n: number) => { const row = w.grid.filter((g) => g.some((c) => c?.t === 'gate' && c.ch === '1')); return row[n].find((c) => c?.t === 'gate' && c.ch === '1'); };
    const w = createWorld(L), dirs = () => [0, 1].map((n) => { const g = hatch(w, n); return g?.t === 'gate' && g.dir; });
    expect(new Set(dirs()).size).toBe(2);
    expect(count(firsts(L, cabin), (x) => x.hit)).toBeGreaterThanOrEqual(3);
    expect(count(firsts(swap(L, (t) => (t.t === 'switch' ? STEEL : t)), cabin), (x) => x.hit)).toBe(0);
  }, 90_000);
  it('Event Horizon: a switch turns every well off at once', () => {
    const L = named('Event Horizon'), f = firsts(L);
    expect(L.rows.flat().filter((t) => t.t === 'well')).toHaveLength(5);
    const sw = f.filter((x) => x.ev.filter((e) => e.type === 'switch').length === 1);
    expect(sw.length).toBeGreaterThanOrEqual(5);
    for (const x of sw) expect(x.w.grid.flat().every((c) => c?.t !== 'well' || c.off)).toBe(true);
  }, 90_000);
  it('Fireworks Factory: nothing but fire lights the wick, and it opens the way up', () => {
    const L = named('Fireworks Factory'), up = (r: number, c: number) => r <= 6 && c >= 1 && c <= 13;
    const f = firsts(L, up);
    expect(count(f, (x) => x.ev.some((e) => e.type === 'fuseLit'))).toBeGreaterThanOrEqual(5);
    expect(count(f, (x) => x.hit)).toBeGreaterThanOrEqual(3);
    const cold = firsts(swap(L, (t) => (t.t === 'block' && t.kind === 'fire' ? STEEL : t)), up);
    expect(count(cold, (x) => x.hit || x.ev.some((e) => e.type === 'fuseLit'))).toBe(0);
  }, 90_000);
  it('Cyclotron: balls reach the vault only once the ring switch points the portal at it, and none stick in its passage', () => {
    const L = named('Cyclotron'), vault = (r: number, c: number) => r >= 6 && r <= 8 && c >= 10;
    const f = firsts(L, vault);
    expect(count(f, (x) => x.hit)).toBeGreaterThanOrEqual(5);
    expect(count(f, (x) => x.ev.some((e) => e.type === 'tornado'))).toBeLessThanOrEqual(8);
    expect(count(firsts(swap(L, (t) => (t.t === 'switch' ? STEEL : t)), vault), (x) => x.hit)).toBe(0);
  }, 90_000);
  it('Showstopper: many first shots break something on both boards', () => {
    const both = count(firsts(named('Showstopper')), (x) => { const b = x.ev.filter((e) => e.type === 'break') as (GameEvent & { plane?: number })[]; return b.some((e) => e.plane) && b.some((e) => !e.plane); });
    expect(both).toBeGreaterThanOrEqual(12);
  }, 90_000);
  it('Slow Fuse: the vault opens only when a fire ball lights the fuse (REQ-125)', () => {
    const L = named('Slow Fuse');
    const aims = (level: typeof L) => {
      let lit = 0, opened = 0, both = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const a = (deg * Math.PI) / 180, w = createWorld(level);
        let l = false;
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, 240 * 15, true, undefined, (ev) => { l ||= ev.some((e) => e.type === 'fuseLit'); });
        const o = !!w.channels?.['1'];
        if (l) lit++; if (o) opened++; if (l && o) both++;
      }
      return { lit, opened, both };
    };
    const r = aims(L);
    expect(r.lit).toBeGreaterThanOrEqual(5);
    expect(r.both).toBe(r.opened);
    const plain = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'block' && t.kind === 'fire' ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t))) };
    expect(aims(plain).opened).toBe(0);
    // No soft lock: with the fire block gone and only the vault left, a bank off the steel fire block still lights it.
    const top = L.lowestRow + L.rows.length - 1;
    const endgame = { ...L, rows: L.rows.map((row, i) => row.map((t) => (t.t === 'block' && !t.steel && t.kind !== 'gem' && !t.key && t.kind !== 'steel' && !(top - i >= 16) ? { t: 'empty' as const } : t))) };
    endgame.rows[0][14] = { t: 'block', kind: 'std', hp: 1, hidesSpinner: false }; // a level needs a breakable block
    expect(aims(endgame).lit).toBeGreaterThanOrEqual(2);
  }, 90_000);
  it('Between the Lines: only its weak ends let a first shot into a corridor, and there it hits far more (REQ-118)', () => {
    const L = named('Between the Lines');
    const shots = (level: typeof L) => {
      const inside: number[] = [], outside: number[] = [];
      for (let deg = 12; deg <= 168; deg += 4) {
        const a = (deg * Math.PI) / 180, w = createWorld(level);
        let hits = 0, got = false;
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, undefined, true, undefined, (ev) => {
          hits += ev.filter((e) => e.type === 'hit').length;
          got ||= w.balls.some((b) => b.state === 'flying' && b.y < (VISIBLE_ROWS - L.lowestRow - 2) * CELL);
        });
        (got ? inside : outside).push(hits);
      }
      return { inside, outside };
    };
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const { inside, outside } = shots(L);
    expect(inside.length).toBeGreaterThanOrEqual(4);
    expect(outside.length).toBeGreaterThan(inside.length); // it takes aim
    expect(mean(inside)).toBeGreaterThan(3 * mean(outside));
    const strong = { ...L, rows: L.rows.map((r) => r.map((t) => (t.t === 'block' && t.hp < 12 ? { ...t, kind: 'std' as const, hp: 12 } : t))) };
    expect(shots(strong).inside).toHaveLength(0);
  }, 20_000);
  it('Level Flight: a level ball made by the lane well, bent down by the vault well, reaches the gem (REQ-120)', () => {
    const L = named('Level Flight');
    const top = L.lowestRow + L.rows.length - 1;
    const without = (r: number, c: number) => ({ ...L, rows: L.rows.map((row, i) => row.map((t, j) => (top - i === r && j === c ? { t: 'empty' as const } : t))) });
    expect(L.rows[top - 15][14]?.t).toBe('well'); // by the lane's mouth
    expect(L.rows[top - 16][4]?.t).toBe('well'); // inside the vault's entrance
    const gemAims = (level: typeof L) => {
      let n = 0;
      for (let deg = 10; deg <= 170; deg++) {
        const a = (deg * Math.PI) / 180, w = createWorld(level);
        const gem = w.grid.flat().find((x) => x?.t === 'block' && x.kind === 'gem')!.id;
        let got = false;
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, 240 * 10, true, undefined, (ev) => { got ||= ev.some((e) => e.type === 'hit' && e.id === gem); });
        if (got) n++;
      }
      return n;
    };
    const vaultOnly = without(15, 14);
    const both = gemAims(L), noWells = gemAims({ ...vaultOnly, rows: vaultOnly.rows.map((row) => row.map((t) => (t.t === 'well' ? { t: 'empty' as const } : t))) });
    expect(both).toBeGreaterThan(gemAims(vaultOnly));
    expect(both).toBeGreaterThan(gemAims(without(16, 4)));
    expect(noWells).toBeLessThanOrEqual(1); // a ball clipping a corner can turn
    // Level balls fired into the vault's entrance: about half reach the gem.
    let ok = 0, n = 0;
    for (let th = -6; th <= 6; th++) for (const dy of [-10, 0, 10]) {
      n++;
      const w = createWorld({ ...L, volley: 1 });
      fire(w, { x: 0, y: -1 }); step(w);
      const gem = w.grid.flat().find((x) => x?.t === 'block' && x.kind === 'gem')!.id;
      const b = w.balls[0], a = (th * Math.PI) / 180;
      Object.assign(b, { x: 6.5 * CELL, y: 2.5 * CELL + dy, vx: -BALL_SPEED * Math.cos(a), vy: -BALL_SPEED * Math.sin(a) });
      for (let i = 0; i < 720 && b.state === 'flying'; i++) if (step(w).some((e) => e.type === 'hit' && e.id === gem)) { ok++; break; }
    }
    expect(ok / n).toBeGreaterThan(0.35);
  }, 30_000);
  it('Burn Through: only the burnt fuse lets balls into the vault, and once it has burned, many shots get in (REQ-137)', () => {
    const L = named('Burn Through');
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    const vault = (w: World) => { const s = new Set<number>(); for (let r = 15; r <= 16; r++) for (let c = 2; c <= 8; c++) { const x = w.grid[r][c]; if (x) s.add(x.id); } return s; };
    const first = (level: typeof L) => {
      const lit: number[] = [], inside: number[] = [];
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level), ids = vault(w);
        let l = false, v = false;
        playShot(w, { dir: dir(deg) }, 1, 240 * 30, true, undefined, (ev) => { for (const e of ev) { if (e.type === 'fuseLit') l = true; if (e.type === 'hit' && ids.has(e.id)) v = true; } });
        if (l) lit.push(deg); if (v) inside.push(deg);
      }
      return { lit, inside };
    };
    const f = first(L);
    expect(f.lit.length).toBeGreaterThanOrEqual(5);
    expect(f.inside.every((d) => f.lit.includes(d))).toBe(true);
    // With the fuse laid as plain steel, nothing gets in.
    const sealed = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'fuseLine' ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t))) };
    expect(first(sealed).inside).toHaveLength(0);
    // After a first shot that lights it, many second shots reach the vault through the tube.
    let enter = 0;
    for (let deg = 10; deg <= 170; deg += 2) {
      const w = createWorld(L);
      playShot(w, { dir: dir(f.lit[0]) }, 1, 240 * 30, true);
      const ids = vault(w);
      let v = false;
      playShot(w, { dir: dir(deg) }, 1, 240 * 30, true, undefined, (ev) => { v ||= ev.some((e) => e.type === 'hit' && ids.has(e.id)); });
      if (v) enter++;
    }
    expect(enter).toBeGreaterThanOrEqual(10);
  }, 90_000);
});
