import { describe, expect, it } from 'vitest';
import { perfFile, spread, type ShotReport } from '../../src/app/perf-data';
import { summarize } from '../../tools/perf-report';

(globalThis as Record<string, unknown>).location ??= { search: '' };
const { FrameMeter, sceneOf } = await import('../../src/app/perf');

describe('performance reports (REQ-150)', () => {
  it('measures the rate and the frames missing from 60 a second', () => {
    const m = new FrameMeter();
    for (let i = 0; i < 60; i++) m.seen(1000 / 60);
    for (let i = 0; i < 100; i++) m.flying(1000 / 30, 1, 4, 6, 1, i, 5); // every other refresh missed
    const r = m.take();
    expect(r).toMatchObject({ frames: 100, fps: 30, hz: 60, missed: 0.5 });
    expect(r.sim.mean).toBe(1); expect(r.draw.p95).toBe(4); expect(r.script.max).toBe(6);
    expect(m.frames).toBe(0);
  });
  it('knows a 120 Hz screen, keeps the three longest gaps, and leaves out time away', () => {
    const m = new FrameMeter();
    for (let i = 0; i < 60; i++) m.seen(1000 / 120);
    for (const [i, g] of [8, 50, 8, 90, 70, 8, 60_000, 30].entries()) m.flying(g, 0, 0, 2, i < 4 ? 2 : 1, i, 1);
    const r = m.take();
    expect(r.hz).toBe(120);
    expect(r.frames).toBe(7);
    expect(r.worst.map((x) => [x.t, x.gap])).toEqual([[3, 90], [4, 70], [1, 50]]);
    expect(r.fast).toBeCloseTo(4 / 7, 1);
  });
  it('counts a steady 60 as smooth on a screen that can show 90', () => {
    const m = new FrameMeter();
    for (let i = 0; i < 60; i++) m.seen(1000 / 90);
    for (let i = 0; i < 100; i++) m.flying(1000 / 60, 0, 0, 0, 1, i, 1);
    expect(m.take()).toMatchObject({ hz: 90, fps: 60, missed: 0 });
  });
  it('says what was on the board', async () => {
    const { loadLevel } = await import('../../src/sim/level'), { createWorld } = await import('../../src/sim/world');
    const { readFileSync } = await import('node:fs');
    const w = createWorld(loadLevel(JSON.parse(readFileSync('src/levels/campaign/127.json', 'utf8'))));
    const s = sceneOf(w);
    expect(s.boards).toBe(2);
    expect(s.blocks).toBeGreaterThan(s.steel);
    expect(s.balls).toBe(w.volley);
  });
  it('takes the spread of a list', () => {
    expect(spread([])).toEqual({ mean: 0, p50: 0, p95: 0, max: 0 });
    expect(spread([4, 1, 3, 2])).toEqual({ mean: 2.5, p50: 3, p95: 4, max: 4 });
  });
  it('files shots by day, one a line, and a benchmark on its own; nothing can leave the folder', () => {
    const shot = { format: 'block-madness-perf', fps: 60 };
    expect(perfFile(JSON.stringify(shot, null, 2), '20270101-120000')).toEqual({ file: '20270101.jsonl', text: `${JSON.stringify(shot)}\n`, append: true });
    const f = perfFile(JSON.stringify({ format: 'block-madness-bench', scenes: [], device: { id: 'x', name: '../../My Tablet' } }), '20270101-120000')!;
    expect(f).toMatchObject({ file: '20270101-120000-bench-my-tablet.json', append: false });
    for (const bad of ['', 'null', '[]', '{"format":"other"}', '{"format":"block-madness-perf"}']) expect(perfFile(bad, '20270101-120000')).toBeNull();
  });
  it('gathers shots by device, code, and level, the worst first', () => {
    const s = (levelNo: number, missed: number, frames: number) => ({ device: { id: 'a', name: 'Tablet' }, code: 'abc', set: 'S', levelNo, levelName: 'L', frames, fps: 60 * (1 - missed), missed, gap: spread([20]), sim: spread([1]), draw: spread([5]) }) as unknown as ShotReport;
    const t = summarize([s(1, 0, 100), s(2, 0.5, 100), s(2, 0.1, 300)]);
    expect(t).toHaveLength(3);
    expect(t[1]).toMatch(/2 L .* 2 +48 +20%/);
  });
});
