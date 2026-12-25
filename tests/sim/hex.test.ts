// Hex levels (block-madness/hex-madness): the grid, bounces, neighbors, lasers, and the piece list.
import { describe, expect, it } from 'vitest';
import { BALL_R, BALL_SPEED, CELL, W, cellY, type Ball, type Block, type GameEvent, type World } from '../../src/sim/types';
import { HEX_NORMALS, HEX_W, cellAt, centerX, centerY, hexContact, laserLine, neighbors, ring2, rowLength, shortRow } from '../../src/sim/hex';
import { overlaps, previewPath } from '../../src/sim/physics';
import { playShot } from '../../src/sim/replay';
import { Rules } from '../../src/sim/rules';
import { fire, step } from '../../src/sim/sim';
import { createWorld, makeBall } from '../../src/sim/world';
import { loadLevel } from '../../src/sim/level';
import { hit, lvl } from './helpers';

const json = (rows: string[], opts: Record<string, unknown> = {}) => ({ id: 'h', name: 'h', seed: 1, volley: 1, stars: { three: 5, two: 10 }, lowestRow: 6, hex: true, rows, ...opts });
/** Rows of the given tokens, padded to 13 and 12 by turns. */
const pad = (rows: string[]) => rows.map((r, i) => { const t = r.split(/\s+/).filter(Boolean); while (t.length < 13 - (i % 2)) t.push('.'); return t.join(' '); });
const hex = (rows: string[], opts: Record<string, unknown> = {}) => loadLevel(json(pad(rows), opts));
const full = (n: number, tok: string) => Array.from({ length: n }, (_, i) => Array(13 - (i % 2)).fill(tok).join(' '));
const flying = (w: World, o: Partial<Ball>): Ball => ({ ...makeBall(w, 0), state: 'flying', ...o });
const deg = (a: number) => ({ x: Math.cos((a * Math.PI) / 180), y: -Math.sin((a * Math.PI) / 180) });

describe('hex grid (REQ-001, REQ-003)', () => {
  it('has rows of 13 and 12, half a cell apart, across the whole board', () => {
    const w = createWorld(hex(full(4, '1')));
    expect([9, 8, 7, 6].map((r) => rowLength(w, r))).toEqual([13, 12, 13, 12]);
    expect(centerX(w, 9, 0)).toBeCloseTo(HEX_W / 2); expect(centerX(w, 9, 12)).toBeCloseTo(W - HEX_W / 2);
    expect(centerX(w, 8, 0)).toBeCloseTo(HEX_W); expect(centerX(w, 8, 11)).toBeCloseTo(W - HEX_W);
  });
  it('finds the cell of a point, and six neighbors all one cell away', () => {
    const w = createWorld(hex(full(4, '1')));
    for (const [r, c] of [[9, 3], [8, 3], [7, 11], [6, 1]]) {
      for (let a = 0; a < 360; a += 15) expect(cellAt(w, centerX(w, r, c) + 26 * Math.cos(a), centerY(r) + 26 * Math.sin(a))).toEqual([r, c]);
      const near = neighbors(w, r, c);
      expect(new Set(near.map(String)).size).toBe(6);
      for (const [nr, nc] of near) {
        expect(Math.hypot(centerX(w, nr, nc) - centerX(w, r, c), centerY(nr) - centerY(r))).toBeCloseTo(HEX_W, 0);
        expect(neighbors(w, nr, nc).map(String)).toContain(`${r},${c}`);
      }
      expect(ring2(w, r, c)).toHaveLength(12);
    }
  });
  it('moves every block straight down as the rows advance', () => {
    const w = createWorld(hex(full(3, '9')));
    const at = () => { const m = new Map<number, [number, number]>(); w.grid.forEach((row, r) => row.forEach((c, i) => { if (c) m.set(c.id, [centerX(w, r, i), centerY(r)]); })); return m; };
    for (let shot = 0; shot < 3; shot++) {
      const before = at();
      playShot(w, { dir: [deg(80).x, deg(80).y] });
      const after = at();
      expect(after.size).toBeGreaterThan(30);
      for (const [id, [x, y]] of after) { expect(x).toBeCloseTo(before.get(id)![0]); expect(y).toBeCloseTo(before.get(id)![1] + CELL); }
    }
  });
});

describe('bounces off hexagons (REQ-002)', () => {
  it('reflects off each of the six faces', () => {
    const w = createWorld(hex(['. . . . .', '. . . . .', '. . . . . 9']));
    const cx = centerX(w, 6, 5), cy = centerY(6);
    for (const [nx, ny] of HEX_NORMALS) {
      // Come in 20° off the normal, toward the face's middle.
      const s = Math.sin(0.35), k = Math.cos(0.35), vx = -(nx * k - ny * s), vy = -(ny * k + nx * s);
      const d = HEX_W / 2 + BALL_R + 4;
      w.phase = 'flying';
      const b = flying(w, { x: cx + nx * d, y: cy + ny * d, vx: vx * BALL_SPEED, vy: vy * BALL_SPEED });
      w.balls = [b];
      for (let i = 0; i < 6; i++) step(w);
      const dot = vx * nx + vy * ny;
      expect(b.vx / BALL_SPEED).toBeCloseTo(vx - 2 * dot * nx, 5);
      expect(b.vy / BALL_SPEED).toBeCloseTo(vy - 2 * dot * ny, 5);
    }
  });
  it('sends a ball going straight up into a lower face off 30° below level', () => {
    const w = createWorld(hex(['. . . . . 9', '.']));
    w.phase = 'flying';
    const b = flying(w, { x: centerX(w, 7, 5) - HEX_W / 4, y: cellY(4), vx: 0, vy: -BALL_SPEED });
    w.balls = [b];
    for (let i = 0; i < 60 && b.vx === 0; i++) step(w);
    expect(b.vx / BALL_SPEED).toBeCloseTo(-Math.cos(Math.PI / 6), 5);
    expect(b.vy / BALL_SPEED).toBeCloseTo(0.5, 5);
  });
  it('meets faces and corners without a jump, and misses just past a corner', () => {
    const R = (HEX_W / 2 - 2) * 2 / Math.sqrt(3);
    expect(hexContact(0, -R - BALL_R + 0.01, BALL_R, 0, 0)!.ny).toBeCloseTo(-1);
    expect(hexContact(0, -R - BALL_R - 0.01, BALL_R, 0, 0)).toBeNull();
    for (let a = 0; a < 360; a++) {
      const n = (t: number) => { const u = deg(t); for (let d = 60; d > 20; d -= 0.02) { const h = hexContact(u.x * d, u.y * d, BALL_R, 0, 0); if (h) return h; } throw new Error('no contact'); };
      const p = n(a), q = n(a + 1);
      expect(p.nx * q.nx + p.ny * q.ny).toBeGreaterThan(0.9);
    }
  });
  it.each([['one full row', ['.', '.', Array(13).fill('#').join(' '), '.', '.']], ['two rows', ['.', Array(12).fill('#').join(' '), Array(13).fill('#').join(' '), '.', '.']]])('lets nothing through %s, at any speed', (_n, rows) => {
    const L = hex(['3', ...rows.slice(1)]);
    for (const accel of [1, 1.6, 2.56]) for (const r of [BALL_R, 2 * BALL_R]) for (let i = 0; i < 40; i++) {
      const w = createWorld(L), top = centerY(8);
      w.phase = 'flying';
      const u = deg(20 + (i * 37) % 140);
      const b = flying(w, { x: 20 + (i * 97) % (W - 40), y: cellY(4), vx: u.x * BALL_SPEED * accel, vy: u.y * BALL_SPEED * accel, accel, r });
      w.balls = [b];
      for (let k = 0; k < 400 && b.state === 'flying'; k++) { step(w); expect(b.y).toBeGreaterThan(top - 20); }
    }
  });
  it('draws the aiming line where the ball goes', () => {
    const L = hex(['. . . 9 . . 9', '. . 9 . . . 9', '. . . . 9 . . . 9']);
    for (let a = 30; a <= 150; a += 5) {
      const w = createWorld(L), dir = deg(a), path = previewPath(w, dir, 3);
      fire(w, dir);
      const seen: { x: number; y: number }[] = [];
      for (let i = 0; i < 900 && w.phase === 'flying'; i++) { step(w); const b = w.balls[0]; if (b?.state === 'flying') seen.push({ x: b.x, y: b.y }); }
      for (const p of path.slice(1, -1)) expect(Math.min(...seen.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))).toBeLessThan(BALL_SPEED / 240 + 1);
    }
  });
});

describe('six neighbors (REQ-004, REQ-005)', () => {
  const board = () => { const w = createWorld(hex(full(9, '90'), { lowestRow: 4, bombBlast: 5 })); return w; };
  const set = (w: World, r: number, c: number, kind: Block['kind'], hp: number) => { const b = w.grid[r][c] as Block; b.kind = kind; b.hp = hp; b.maxHp = hp; };
  const hurt = (w: World) => { const m: Record<string, number> = {}; w.grid.forEach((row, r) => row.forEach((c, i) => { if (c?.t === 'block' && c.hp < c.maxHp) m[`${r},${i}`] = c.maxHp - c.hp; })); return m; };

  it.each([[8, 5], [7, 5]])('a bomb at %i, %i hurts its six neighbors in full and the next ring by half', (r, c) => {
    const w = board();
    set(w, r, c, 'bomb', 1);
    hit(w, r, c);
    expect(hurt(w)).toEqual(Object.fromEntries([...neighbors(w, r, c).map((q) => [String(q), 5]), ...ring2(w, r, c).map((q) => [String(q), 3])]));
  });
  it('a bomb at the edge stays on the board', () => {
    const w = board();
    set(w, 8, 0, 'bomb', 1);
    hit(w, 8, 0);
    expect(Object.keys(hurt(w))).toHaveLength(3 + 7);
  });
  it('breaking a chain block hurts every connected one, slanted sides included', () => {
    const w = board();
    const line: [number, number][] = [[8, 5]];
    for (let i = 0; i < 3; i++) line.push(neighbors(w, ...line[i])[i % 2] as [number, number]);
    for (const [r, c] of line) set(w, r, c, 'chain', 9);
    set(w, 5, 1, 'chain', 9); // not connected
    hit(w, 8, 5, 9);
    expect(Object.keys(hurt(w)).sort()).toEqual(line.slice(1).map(String).sort());
  });
  it('a breaking block adds 1 HP to the armored blocks among its six neighbors, and to no others', () => {
    const w = board();
    w.grid.forEach((row) => row.forEach((c) => { if (c?.t === 'block') c.kind = 'harden'; }));
    set(w, 8, 5, 'std', 1);
    hit(w, 8, 5);
    const up: string[] = [];
    w.grid.forEach((row, r) => row.forEach((c, i) => { if (c?.t === 'block' && c.hp > 90) up.push(`${r},${i}`); }));
    expect(up.sort()).toEqual(neighbors(w, 8, 5).map(String).sort());
  });
  it.each(['h', 'ne', 'nw'] as const)('a laser (%s) hits every block on its line once, and no other', (dir) => {
    const w = board(), ev: GameEvent[] = [];
    const rules = new Rules(w, ev);
    rules.laser(8, 5, dir); rules.drain();
    const cells = laserLine(w, 8, 5, dir).filter(([r]) => r >= 4 && r <= 12);
    expect(hurt(w)).toEqual(Object.fromEntries(cells.map((q) => [String(q), 1])));
    expect(cells).toHaveLength(dir === 'h' ? 13 : 9);
    // The cells lie on a straight line.
    const slope = cells.map(([r, c]) => centerX(w, r, c) + (dir === 'h' ? 0 : (dir === 'ne' ? 1 : -1) * (HEX_W / 2 / CELL) * centerY(r)));
    if (dir !== 'h') for (const s of slope) expect(s).toBeCloseTo(slope[0]);
  });
  it('a ball collects a pickup and fires a laser it flies through', () => {
    const w = createWorld(hex(['9 9 9 9 9 9 9', '.', '. . . . . . L/', '.', '. . . . . . +'], { lowestRow: 5 }));
    const ev: GameEvent[] = [];
    fire(w, deg(90));
    for (let i = 0; i < 300; i++) ev.push(...step(w));
    expect(ev.some((e) => e.type === 'pickup')).toBe(true);
    expect(ev.some((e) => e.type === 'laser' && e.dir === 'ne')).toBe(true);
  });
});

describe('hex level files (REQ-001, REQ-006)', () => {
  it('checks the length of each row', () => {
    expect(() => loadLevel(json(full(3, '1')))).not.toThrow();
    expect(() => loadLevel(json([full(1, '1')[0], full(1, '1')[0]]))).toThrow(/rows\[1\].*12 tokens/);
    const short = [...full(3, '1')].slice(1);
    expect(shortRow(createWorld(loadLevel(json(short))), 7)).toBe(true); // a short row may come first
  });
  it.each(['f3', 'i3', 'w3', 's3', '*3', 'U', '#f', 'O', 'L|', 'u3', '3*'])('refuses the token %s by name', (tok) => {
    expect(() => hex([tok, '1'])).toThrow(tok);
  });
  it('refuses angled steel, other madness, and moving walls', () => {
    for (const t of ['/|', '|\\', '\\|', '|/']) expect(() => hex([t, '1'])).toThrow(/rows\[0\]\[0\]/);
    expect(() => hex(['1', '1'], { madness: 'magnet' })).toThrow(/magnet/);
    expect(() => hex(['1', '1'], { walls: [] })).toThrow(/walls/);
  });
  it('keeps slanted lasers out of square levels', () => {
    expect(() => lvl(['L/ 1'])).toThrow(/square/);
  });
  it('leaves square levels as they were', () => {
    const w = createWorld(lvl(['1 1 1', '1 1 1']));
    expect(w.hexOdd).toBeUndefined();
    expect(cellAt(w, 100, 100)).toEqual([17, 2]);
    expect(overlaps(w, flying(w, { x: 24, y: centerY(4) }))[0].kind).toBe('block');
  });
});
