import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  COS_8DEG, SIN_5DEG, SIN_8DEG, T_15DEG, T_40DEG, len, normalize, reflect, rotate, vec,
} from '../../src/sim/math';
import { Rng } from '../../src/sim/rng';

const deg = (d: number) => (d * Math.PI) / 180;

describe('math kernel', () => {
  it('normalizes', () => {
    const n = normalize(vec(3, 4));
    expect(n.x).toBeCloseTo(0.6, 12);
    expect(n.y).toBeCloseTo(0.8, 12);
    expect(normalize(vec(0, 0))).toEqual({ x: 0, y: 0 });
  });

  it('reflects about a normal', () => {
    expect(reflect(vec(1, 1), vec(0, -1))).toEqual({ x: 1, y: -1 });
    expect(reflect(vec(1, -1), vec(-1, 0))).toEqual({ x: -1, y: -1 });
  });

  it('rotates by rational parametrisation', () => {
    for (const [t, d] of [[T_15DEG, 15], [T_40DEG, 40], [-T_15DEG, -15]] as const) {
      const r = rotate(vec(1, 0), t);
      expect(r.x).toBeCloseTo(Math.cos(deg(d)), 9);
      expect(r.y).toBeCloseTo(Math.sin(deg(d)), 9);
      expect(len(r)).toBeCloseTo(1, 12);
    }
  });

  it('angle constants match', () => {
    expect(SIN_8DEG).toBeCloseTo(Math.sin(deg(8)), 12);
    expect(COS_8DEG).toBeCloseTo(Math.cos(deg(8)), 12);
    expect(SIN_5DEG).toBeCloseTo(Math.sin(deg(5)), 12);
  });

  it('rng is reproducible per seed', () => {
    const a = new Rng(42), b = new Rng(42), c = new Rng(43);
    const sa = Array.from({ length: 5 }, () => a.next());
    const sb = Array.from({ length: 5 }, () => b.next());
    const sc = Array.from({ length: 5 }, () => c.next());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
    expect(sa.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it('sim never uses transcendental functions or Math.random', () => {
    const dir = join(__dirname, '../../src/sim');
    for (const f of readdirSync(dir)) {
      const src = readFileSync(join(dir, f), 'utf8').replace(/\/\/.*$/gm, '');
      expect(src, f).not.toMatch(/Math\.(a?(sin|cos|tan)h?|atan2|random|expm1|exp|log(10|2|1p)?|pow|hypot|cbrt)\b/);
      expect(src.replace(/\/\*[^]*?\*\//g, ''), f).not.toMatch(/\*\*/); // x ** 2 need not round like x * x
    }
  });
});

describe('deterministic dir (DEC-018)', () => {
  it('matches Math.sin/cos', async () => {
    const { dir } = await import('../../src/sim/math');
    for (let a = -20; a <= 20; a += 0.0137) {
      const d = dir(a);
      expect(Math.abs(d.x - Math.cos(a))).toBeLessThan(1e-9);
      expect(Math.abs(d.y - Math.sin(a))).toBeLessThan(1e-9);
    }
  });
  it('gives fixed outputs', async () => {
    const { dir } = await import('../../src/sim/math');
    expect(dir(1)).toEqual({ x: 0.5403023058680302, y: 0.841470984807901 });
    expect(dir(2.5)).toEqual(dir(2.5));
  });
  it('spreads evenly', async () => {
    const { evenDirs } = await import('../../src/sim/math');
    const ds = evenDirs(4, 0.3);
    for (let i = 0; i < 4; i++) {
      const a = ds[i], b = ds[(i + 1) % 4];
      expect(Math.abs(a.x * b.x + a.y * b.y)).toBeLessThan(1e-12);
    }
  });
});
