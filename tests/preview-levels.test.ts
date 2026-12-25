// Concept preview levels (REQ-064, DEC-031): a separate set, each level clearable, none in the campaign.
import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LEVELS } from '../src/levels';
import { PREVIEW_LEVELS, PREVIEW_NUMBERS, PREVIEW_SET, PREVIEW_SOLUTIONS } from '../src/levels/preview';
import { PATIENT, playShot, replay } from '../src/sim/replay';
import { fire, step } from '../src/sim/sim';
import { BALL_SPEED, CELL, VISIBLE_ROWS, type GameEvent, type World } from '../src/sim/types';
import { createWorld } from '../src/sim/world';

describe('concept preview levels (REQ-064)', () => {
  it('has a few levels, each with a solution that clears it', () => {
    expect(PREVIEW_LEVELS.length).toBeGreaterThanOrEqual(3);
    expect(PREVIEW_LEVELS.length).toBeLessThanOrEqual(32);
    PREVIEW_LEVELS.forEach((L, i) => {
      const sol = PREVIEW_SOLUTIONS[String(PREVIEW_NUMBERS[i]).padStart(2, '0')];
      expect(sol, `preview ${L.name} has a solution`).toBeDefined();
      expect(replay(L, sol).outcome, `preview ${L.name}`).toBe('cleared');
    });
  }, 20_000); // replays every level: about 1.5 s alone, but over 5 s while the full suite loads the machine
  it('keeps each level\'s number when others are deleted', () => {
    expect(PREVIEW_NUMBERS).toHaveLength(PREVIEW_LEVELS.length);
    PREVIEW_LEVELS.forEach((L, i) => expect(L.id).toBe(`p${PREVIEW_NUMBERS[i]}`));
    expect(PREVIEW_LEVELS[PREVIEW_NUMBERS.indexOf(17)].name).toBe('Jailbreak');
  });
  it('uses the experimental mechanics, and stays out of the campaign', () => {
    const toks = PREVIEW_LEVELS.flatMap((L) => L.rows.flat());
    for (const t of ['accel', 'well', 'gate']) expect(toks.some((x) => x.t === t), t).toBe(true);
    for (const k of ['mega', 'rotor']) expect(toks.some((x) => x.t === 'block' && x.kind === k), k).toBe(true);
    // Switches, doors, and two planes with a plane switch (REQ-065..REQ-067).
    for (const t of ['switch', 'door', 'tunnel']) expect(toks.some((x) => x.t === t), t).toBe(true);
    expect(toks.some((x) => x.t === 'portal' && x.ch), 'portal trio').toBe(true);
    expect(PREVIEW_LEVELS.some((L) => L.back && L.rows.flat().some((t) => t.t === 'switch' && t.ch === 'F')), 'plane switch').toBe(true);
    const names = new Set(LEVELS.map((L) => L.name));
    for (const L of PREVIEW_LEVELS) expect(names.has(L.name)).toBe(false);
    expect(LEVELS.length).toBe(50);
    expect(readdirSync(join(__dirname, '../src/levels')).filter((f) => /^\d\d\.json$/.test(f))).toHaveLength(50);
  });
  it('Between the Lines: only its weak ends let a first shot into a corridor, and there it hits far more (REQ-118)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Between the Lines')!;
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
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Level Flight')!;
    const top = L.lowestRow + L.rows.length - 1;
    const without = (r: number, c: number) => ({ ...L, rows: L.rows.map((row, i) => row.map((t, j) => (top - i === r && j === c ? { t: 'empty' as const } : t))) });
    expect(L.rows[top - 15][14]?.t).toBe('well'); // by the lane's mouth
    expect(L.rows[top - 16][4]?.t).toBe('well'); // inside the vault's entrance
    const gemAims = (level: typeof L) => {
      let n = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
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
  it('Web Breaker: balls turned heavy in the notches tear the webs in the peaks of the roof (REQ-123)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Web Breaker')!;
    expect(L.webs?.map((x) => x.col)).toEqual([2, 7, 12]);
    const tearAims = (level: typeof L) => {
      let n = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const a = (deg * Math.PI) / 180, w = createWorld(level);
        let torn = false;
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, 240 * 12, true, undefined, (ev) => { torn ||= ev.some((e) => e.type === 'webTear'); });
        if (torn) n++;
      }
      return n;
    };
    expect(tearAims(L)).toBeGreaterThanOrEqual(6);
    const plain = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'block' && t.kind === 'heavy' ? { ...t, kind: t.steel ? 'steel' as const : 'std' as const, steel: undefined } : t))) };
    expect(tearAims(plain)).toBe(0);
  }, 30_000);
  /** How many first-shot aims (10° to 170° by 2°) pass `test`; `before` plays a fixed first shot, and the sweep is of the second. */
  const sweep = (L: (typeof PREVIEW_LEVELS)[number], test: (ev: GameEvent[]) => boolean, prep?: (w: World) => void, before?: number) => {
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    let n = 0;
    for (let deg = 10; deg <= 170; deg += 2) {
      const w = createWorld(L);
      prep?.(w);
      if (before !== undefined) playShot(w, { dir: dir(before) }, 1, 240 * 15, true);
      const all: GameEvent[] = [];
      playShot(w, { dir: dir(deg) }, 1, 240 * 15, true, undefined, (ev) => all.push(...ev));
      if (test(all)) n++;
    }
    return n;
  };
  const named = (name: string) => PREVIEW_LEVELS.find((l) => l.name === name)!;
  it('Ice Shelf: the switch swings the trap doors, and the steel ice makes shut-in balls break more (REQ-129)', () => {
    const L = named('Ice Shelf');
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'switch'))).toBeGreaterThanOrEqual(10);
    const noIce = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'block' && t.steel && t.kind === 'ice' ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t))) };
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    // Over first shots that hit the switch: total breaks, with the steel ice and with it made plain steel.
    const breaks = (level: typeof L) => {
      let total = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level);
        let n = 0, sw = false;
        playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => { for (const e of ev) { if (e.type === 'break') n++; if (e.type === 'switch') sw = true; } });
        if (sw) total += n;
      }
      return total;
    };
    expect(breaks(L)).toBeGreaterThan(breaks(noIce));
  }, 90_000);
  it('Positive Thinking: the only way into the left chamber is through the right one and the pipe, and no row is closed across the board (REQ-130)', () => {
    const L = named('Positive Thinking');
    const left = (level: typeof L) => {
      const w0 = createWorld(level), ids = new Set<number>();
      for (let r = 15; r <= 18; r++) for (let c = 0; c <= 3; c++) { const x = w0.grid[r][c]; if (x) ids.add(x.id); }
      return sweep(level, (ev) => ev.some((e) => e.type === 'hit' && ids.has(e.id)));
    };
    expect(left(L)).toBeGreaterThanOrEqual(10);
    // Steel where the plus pieces are seals the gap at the top of the right chamber, and then nothing gets in.
    const sealed = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'pickup' && t.pole === 1 ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t))) };
    expect(left(sealed)).toBe(0);
    // The old car closed a row with doors and steel and could leave no way up once the rows came down. (The top row is the
    // chambers' roof, with nothing above it.)
    for (const row of L.rows.slice(1)) expect(row.some((t) => !(t.t === 'door' || (t.t === 'block' && (t.kind === 'steel' || t.steel))))).toBe(true);
  }, 90_000);
  it('Lighthouse: a beacon turns over a dark board, and the cove\'s coin can be reached (REQ-131)', () => {
    const L = named('Lighthouse');
    expect(L.midnight).toBeTruthy();
    expect(L.rows.flat().filter((t) => t.t === 'block' && t.beacon)).toHaveLength(1);
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'bonusCoin'))).toBeGreaterThanOrEqual(4);
  }, 60_000);
  it('Lighthouse: a spider prowls its reef until a ball knocks it down or breaks the floor under it (REQ-131)', () => {
    const L = named('Lighthouse');
    const webs = (ev: GameEvent[]) => ev.some((e) => e.type === 'web');
    expect(sweep(L, webs)).toBeGreaterThanOrEqual(4);
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'spiderFall' && !!e.pays))).toBeGreaterThanOrEqual(1);
    // With floors that can't break, no first shot gives it a hole to web, so the raised ends do hold it.
    const floor = L.rows.length - 9;
    const solid = { ...L, rows: L.rows.map((row, i) => (i === floor ? row.map((t) => (t.t === 'block' && t.kind === 'std' ? { ...t, kind: 'steel' as const, hp: 1 } : t)) : row)) };
    expect(sweep(solid, webs)).toBe(0);
  }, 120_000);
  it('Crusher: the first spider webs over a steel piston, and second shots press it into the ceiling and crush it (REQ-132)', () => {
    const L = named('Crusher');
    // The first spider webs in a gap of the steel gallery floor during the first shot.
    const w = createWorld(L);
    playShot(w, { dir: [0, -1] }, 1, 240 * 15, true);
    const web = w.spiders.find((s) => s.state === 'webbing')!;
    expect(web).toBeDefined();
    const c = web.col, r = w.grid.findIndex((row) => row[c]?.t === 'block' && row[c]?.kind === 'web');
    expect(w.grid[r][c]).toMatchObject({ kind: 'web' });
    expect(w.grid[r - 1][c]).toMatchObject({ kind: 'steel' });
    expect(w.grid[r + 2][c]).toMatchObject({ kind: 'steel' });
    // Second shots crush it, breaking the web.
    expect(sweep(L, (ev) => ev.some((e) => e.type === 'spiderFall' && e.crushed) && ev.some((e) => e.type === 'webBreak'), undefined, 90)).toBeGreaterThanOrEqual(8);
  }, 90_000);
  it('Crusher: a Mirror volley drives pistons on both sides at once (REQ-132)', () => {
    const L = named('Crusher');
    const both = (mirror: boolean) => {
      let n = 0;
      for (let deg = 20; deg <= 160; deg += 4) {
        const w = createWorld(L), a = (deg * Math.PI) / 180, cols = new Set<string>();
        const m = w.meters.find((x) => x.type === 'mirror')!;
        if (mirror) { m.value = m.cap; m.ready = true; }
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, 240 * 4, true, undefined, (ev) => { for (const e of ev) if (e.type === 'push') cols.add(e.c < 7 ? 'left' : 'right'); });
        if (cols.size === 2) n++;
      }
      return n;
    };
    expect(both(true)).toBeGreaterThan(both(false));
  }, 60_000);
  it('Slow Fuse: the vault opens only when a fire ball lights the fuse (REQ-125)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Slow Fuse')!;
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
    const endgame = { ...L, rows: L.rows.map((row, i) => row.map((t) => (t.t === 'block' && !t.steel && t.kind !== 'gem' && !t.key && t.kind !== 'steel' && !(top - i >= 15) ? { t: 'empty' as const } : t))) };
    endgame.rows[0][14] = { t: 'block', kind: 'std', hp: 1, hidesSpinner: false }; // a level needs a breakable block
    expect(aims(endgame).lit).toBeGreaterThanOrEqual(2);
  }, 90_000);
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
  it('Geode: balls iced by the steel heart freeze the armored crystals, which nothing else freezes (DES-039, REQ-133)', () => {
    const L = named('Geode');
    const noIce = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'block' && t.steel && t.kind === 'ice' ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t))) };
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    // Over first shots: how many aims leave armored crystals frozen.
    const freezing = (level: typeof L) => {
      let aims = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level);
        playShot(w, { dir: dir(deg) }, 1, 240 * 60, true);
        if (w.grid.some((row) => row.some((c) => c?.t === 'block' && c.kind === 'harden' && c.frozen > 0))) aims++;
      }
      return aims;
    };
    expect(freezing(L)).toBeGreaterThanOrEqual(5);
    expect(freezing(noIce)).toBe(0);
  }, 90_000);
  it('Sorting Office: each slot has its own stamp, only the right one breaks plated parcels, and no aim traps balls (DES-039, REQ-135)', () => {
    const L = named('Sorting Office');
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    const aims: Record<string, number> = {};
    let longest = 0;
    for (let deg = 10; deg <= 170; deg += 2) {
      const w = createWorld(L), seen = new Set<string>();
      playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => { for (const e of ev) seen.add(e.type); });
      expect(w.phase, `first shot at ${deg}°`).toBe('aiming'); // no single shot clears it
      longest = Math.max(longest, w.time - w.shotStart);
      for (const k of seen) aims[k] = (aims[k] ?? 0) + 1;
    }
    // Fire and ice meet as thermal shock; heavy balls crumble blocks and tear webs; the speed stamp is an accelerator.
    for (const k of ['ignite', 'thermalShock', 'crumble', 'webTear', 'accel']) expect(aims[k] ?? 0, k).toBeGreaterThanOrEqual(5);
    expect(longest / 240, 'longest first shot, s').toBeLessThan(40);
    // Without the speed stamp the plated parcels never break, whatever the aim.
    const noAccel = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'accel' ? { t: 'empty' as const } : t))) };
    const plated = (w: ReturnType<typeof createWorld>) => w.grid.flat().filter((c) => c?.t === 'block' && c.tough).length;
    const all = plated(createWorld(L));
    for (let deg = 10; deg <= 170; deg += 4) {
      const w = createWorld(noAccel);
      playShot(w, { dir: dir(deg) }, 1, 240 * 120, true);
      expect(plated(w), `plated left at ${deg}°`).toBe(all);
    }
  }, 120_000);
  it('Sorting Office: the same outer slot every shot never clears it, and the wall stops in different places (DES-039, REQ-029)', () => {
    const L = named('Sorting Office');
    const always = (col: number) => {
      const w = createWorld(L), stops = new Set<number>();
      while (w.phase === 'aiming') {
        if (w.walls[0]) stops.add(Math.round(w.walls[0].x / 48));
        const dx = (col + 0.5) * 48 - w.launcherX, dy = (19 - Math.max(1, L.lowestRow - w.shotsUsed)) * 48 + 24 - 1056, n = Math.hypot(dx, dy);
        playShot(w, { dir: [dx / n, dy / n] }, 1, 240 * 120, true);
      }
      return { phase: w.phase, stops: stops.size };
    };
    for (const col of [1, 13]) {
      const g = always(col);
      expect(g.phase, `always column ${col}`).toBe('failed');
      expect(g.stops, 'places the wall stopped').toBeGreaterThanOrEqual(3);
    }
  }, 60_000);
  it('Hourglass: balls go in at the top, the keys open the neck, and rotating blocks line the sides (DES-039)', () => {
    const L = named('Hourglass');
    const noAccel = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'accel' ? { t: 'empty' as const } : t))) };
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    const first = (level: typeof L) => {
      let top = 0, neck = 0, rotor = 0, plated = 0, longest = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level), tough = new Set<number>(), seen = new Set<string>();
        for (const row of w.grid) for (const c of row) if (c?.t === 'block' && c.tough) tough.add(c.id);
        playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => {
          for (const e of ev) { seen.add(e.type); if (e.type === 'break' && tough.has(e.id)) plated++; }
        });
        if (seen.has('channel')) top++;
        if (seen.has('keyDone')) neck++;
        if (seen.has('rotor')) rotor++;
        longest = Math.max(longest, (w.time - w.shotStart) / 240);
      }
      return { top, neck, rotor, plated, longest };
    };
    const f = first(L);
    expect(f.top).toBeGreaterThanOrEqual(15);
    expect(f.neck).toBeGreaterThanOrEqual(15); // a ball in the sealed bulb stays until the keys are gone
    expect(f.rotor).toBeGreaterThanOrEqual(30);
    expect(f.plated).toBeGreaterThan(first(noAccel).plated);
    expect(f.longest, 'longest first shot, s').toBeLessThan(40);
  }, 120_000);
  it('Honeycomb: only balls that change sign get into the hive, and emptying the lower left cell swaps the magnet (DES-039, REQ-093, REQ-094)', () => {
    const L = named('Honeycomb');
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    const first = (level: typeof L) => {
      const broke = new Set<string>();
      let inside = 0, keys = 0, cleared = 0;
      for (let deg = 10; deg <= 170; deg += 2) {
        const w = createWorld(level), at = new Map<number, string>();
        w.grid.forEach((row, r) => row.forEach((c, k) => { if (c?.t === 'block') at.set(c.id, `${19 - r},${k}`); }));
        let hive = false;
        playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => {
          for (const e of ev) {
            if (e.type === 'keyDone') keys++;
            // File row 10 is under the hive; everything else that breaks is in a cell or in the bowl on top.
            if (e.type === 'break') { const q = at.get(e.id)!; broke.add(q); if (!q.startsWith('10,')) hive = true; }
          }
        });
        if (hive) inside++;
        if (w.phase === 'cleared') cleared++;
      }
      return { inside, keys, cleared, broke };
    };
    const f = first(L);
    expect(f.inside).toBeGreaterThanOrEqual(15);
    expect(f.keys).toBeGreaterThanOrEqual(3);
    expect(f.cleared).toBe(0);
    for (const cell of ['7,0', '7,14', '5,5', '3,1', '3,13', '1,7']) expect(f.broke.has(cell), `the block at ${cell} breaks`).toBe(true);
    // Without the gates that give balls a sign, no door opens.
    const noGates = { ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'pickup' && t.pole ? { t: 'empty' as const } : t))) };
    expect(first(noGates).inside).toBe(0);
  }, 120_000);
  it('Combination Lock: the dial sends balls to the room it points at, and each room lets them out (DES-039, REQ-104)', () => {
    const L = named('Combination Lock');
    // The dial fixed at one setting, with no switches: in which rooms the feed breaks blocks, and whether a tornado has to come.
    const feed = (dial: number) => {
      const rows = L.rows.map((row) => row.map((t) => (t.t === 'switch' ? { t: 'empty' as const } : t.t === 'channel' && t.ch ? { t: 'channel' as const, dir: dial } : t)));
      const w = createWorld({ ...L, rows }), at = new Map<number, string>(), rooms = new Set<string>();
      w.grid.forEach((row, r) => row.forEach((c, k) => { if (c?.t === 'block') at.set(c.id, 19 - r < 4 ? 'top' : k < 5 ? 'left' : 'right'); }));
      const dx = 5.5 * 48 - w.launcherX, dy = 10.5 * 48 - 1056, n = Math.hypot(dx, dy);
      let tornado = false;
      playShot(w, { dir: [dx / n, dy / n] }, 1, 240 * 120, true, undefined, (ev) => {
        for (const e of ev) { if (e.type === 'break') { const q = at.get(e.id); if (q) rooms.add(q); } if (e.type === 'tornado') tornado = true; }
      });
      return { rooms, tornado };
    };
    // Directions run clockwise from up: 0 n, 1 ne, 2 e, 3 se, 4 s, 5 sw, 6 w, 7 nw.
    for (const [dial, room] of [[6, 'left'], [7, 'top'], [0, 'top'], [1, 'right'], [2, 'right']] as const) expect(feed(dial).rooms.has(room), `dial ${dial} reaches the ${room} room`).toBe(true);
    for (const dial of [5, 6, 7]) expect(feed(dial).rooms.has('right'), `dial ${dial} misses the right room`).toBe(false);
    for (let dial = 0; dial < 8; dial++) expect(feed(dial).tornado, `dial ${dial} needs a tornado`).toBe(false);
  }, 60_000);
  it('Combination Lock: the feed is easy to find, but the same shot never opens the safe (DES-039)', () => {
    const L = named('Combination Lock');
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    let fed = 0, turned = 0;
    for (let deg = 10; deg <= 170; deg += 2) {
      const w = createWorld(L), seen = new Set<string>();
      playShot(w, { dir: dir(deg) }, 1, 240 * 120, true, undefined, (ev) => { for (const e of ev) seen.add(e.type); });
      if (seen.has('channel')) fed++;
      if (seen.has('switch')) turned++;
      expect(w.phase, `first shot at ${deg}°`).toBe('aiming');
    }
    expect(fed).toBeGreaterThanOrEqual(15);
    expect(turned).toBeGreaterThanOrEqual(15);
    // Falling balls must not turn the dial for the player: the switches have steel over them.
    for (const x of [5.2, 5.5, 5.8, 6.2]) {
      const w = createWorld(L);
      while (w.phase === 'aiming' && w.shotsUsed < 20) {
        const dx = x * 48 - w.launcherX, dy = (19 - Math.max(1, L.lowestRow - w.shotsUsed)) * 48 + 24 - 1056, n = Math.hypot(dx, dy);
        playShot(w, { dir: [dx / n, dy / n] }, 1, 240 * 120, true);
      }
      expect(w.phase, `always column ${x}`).not.toBe('cleared');
    }
  }, 60_000);
  it('Volcano: only sped-up balls crack the plug, and nothing gets into the flanks before that (DES-039, REQ-089, REQ-090)', () => {
    const L = named('Volcano');
    const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];
    // First shots up the throat: how many of the seven burn the fuse, with the chamber's accelerators and without.
    const blows = (l: typeof L) => [84, 86, 88, 90, 92, 94, 96].filter((deg) => {
      let fuse = false;
      playShot(createWorld(l), { dir: dir(deg) }, 1, 240 * 60, true, undefined, (ev) => { fuse ||= ev.some((e) => e.type === 'fuse'); });
      return fuse;
    }).length;
    expect(blows(L)).toBeGreaterThanOrEqual(6);
    expect(blows({ ...L, rows: L.rows.map((row) => row.map((t) => (t.t === 'accel' ? { t: 'empty' as const } : t))) })).toBe(0);
    // With a steel plug the mountain never blows, and the blocks in the flanks keep all their HP whatever the aim.
    const steel = L.rows.map((row) => row.map((t) => (t.t === 'block' && t.tough ? { t: 'block' as const, kind: 'steel' as const, hp: 1, hidesSpinner: false } : t)));
    const flanks = (w: ReturnType<typeof createWorld>) => { let hp = 0; for (let r = L.lowestRow; r < L.lowestRow + 4; r++) for (const c of [3, 4, 10, 11]) { const b = w.grid[r - w.shotsUsed]?.[c]; if (b?.t === 'block' && b.kind !== 'steel') hp += b.hp; } return hp; };
    const full = flanks(createWorld({ ...L, rows: steel }));
    expect(full).toBeGreaterThan(50);
    for (let deg = 12; deg <= 168; deg += 6) {
      const w = createWorld({ ...L, rows: steel });
      playShot(w, { dir: dir(deg) }, 1, 240 * 20, true);
      expect(flanks(w), `${deg}°`).toBe(full);
    }
  }, 120_000);
  it('Volcano: the same shot every time never clears it, since the throat turns around when it blows (DES-039)', () => {
    const L = named('Volcano');
    for (const col of [1, 6, 7, 8, 13]) {
      const w = createWorld(L);
      while (w.phase === 'aiming' && w.shotsUsed < 7) {
        const dx = (col + 0.5) * 48 - w.launcherX, dy = (19 - Math.max(1, L.lowestRow - w.shotsUsed)) * 48 + 24 - 1056, n = Math.hypot(dx, dy);
        playShot(w, { dir: [dx / n, dy / n] }, 1, 240 * 120, true);
      }
      expect(w.phase, `always column ${col}`).not.toBe('cleared');
    }
  }, 120_000);
  it('Smugglers: only the birds get balls into the vault (REQ-107)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Smugglers')!;
    const into = (birds: typeof L.birds) => {
      let n = 0;
      for (let deg = 12; deg <= 168; deg += 6) {
        const a = (deg * Math.PI) / 180;
        playShot(createWorld({ ...L, birds }), { dir: [Math.cos(a), -Math.sin(a)] }, 1, undefined, true, undefined, (ev) => { n += ev.filter((e) => e.type === 'tunnel' && e.to === 1).length; });
      }
      return n;
    };
    expect(into(undefined)).toBe(0); // not even off the ceiling: the gate on the cup lets balls out, not in
    expect(into(L.birds)).toBeGreaterThan(20);
  }, 20_000);
  it('the player model can let a shot play out instead of recalling it (DES-017)', () => {
    const L = PREVIEW_LEVELS.find((l) => l.name === 'Smugglers')!;
    const longest = (recallAfter?: number) => {
      let most = 0;
      for (let deg = 12; deg <= 168; deg += 6) {
        const a = (deg * Math.PI) / 180, w = createWorld(L);
        playShot(w, { dir: [Math.cos(a), -Math.sin(a)] }, 1, undefined, true, undefined, undefined, recallAfter);
        most = Math.max(most, w.time / 240);
      }
      return most;
    };
    expect(longest()).toBeLessThan(18); // recalled as soon as it is offered, at 15 s
    expect(longest(PATIENT)).toBeGreaterThan(20);
  }, 20_000);
  it('keeps its own save key', () => {
    expect(PREVIEW_SET.storeKey).not.toBe('block-madness.v1');
  });
});
