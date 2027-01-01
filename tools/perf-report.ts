// Read the performance reports in snapshots/perf/ (REQ-150, REQ-151, DES-080).
// Usage: tsx tools/perf-report.ts [--days N] [--device NAME] [--level NN] [--bench]
//   Play: one line for each device, code version, and level, slowest first. --bench: every benchmark, oldest first.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BenchReport, ShotReport } from '../src/app/perf-data';

/** Shots gathered by device, code, and level. Long shots count for more, by their frames. */
export function summarize(shots: ShotReport[]): string[] {
  const groups = new Map<string, ShotReport[]>();
  for (const s of shots) {
    const k = [s.device.name ?? s.device.id, s.code ?? '?', s.set, s.levelNo].join('|');
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const rows = [...groups.values()].map((g) => {
    const n = g.reduce((a, s) => a + s.frames, 0), avg = (f: (s: ShotReport) => number) => g.reduce((a, s) => a + f(s) * s.frames, 0) / Math.max(1, n), s = g[0];
    return { missed: avg((x) => x.missed), text: [(s.device.name ?? s.device.id).padEnd(12), (s.code ?? '?').padEnd(9), `${s.levelNo} ${s.levelName}`.padEnd(26), String(g.length).padStart(5), avg((x) => x.fps).toFixed(0).padStart(5), `${(100 * avg((x) => x.missed)).toFixed(0)}%`.padStart(7),
      avg((x) => x.gap.p95).toFixed(0).padStart(8), Math.max(...g.map((x) => x.gap.max)).toFixed(0).padStart(7), avg((x) => x.sim.mean).toFixed(1).padStart(6), avg((x) => x.draw.mean).toFixed(1).padStart(6)].join(' ') };
  });
  const head = `${'device'.padEnd(12)} ${'code'.padEnd(9)} ${'level'.padEnd(26)} shots   fps  missed  p95 gap  longest   sim   draw   (ms)`;
  return [head, ...rows.sort((a, b) => b.missed - a.missed).map((r) => r.text)];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), opt = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
  const dir = join(import.meta.dirname, '../snapshots/perf'), files = existsSync(dir) ? readdirSync(dir).sort() : [];
  const who = opt('device')?.toLowerCase(), mine = (d: { name: string | null; id: string }) => !who || (d.name ?? d.id).toLowerCase() === who;
  if (args.includes('--bench')) {
    for (const f of files.filter((x) => x.endsWith('.json'))) {
      const r = JSON.parse(readFileSync(join(dir, f), 'utf8')) as BenchReport;
      if (!mine(r.device)) continue;
      console.log(`\n${f}: ${r.device.name ?? r.device.id}, ${r.device.canvas.join('x')}, ${r.hz} Hz, code ${r.code}, drift ${r.drift}${r.hidden ? ', HIDDEN' : ''}\n  ${r.device.gpu}`);
      for (const s of r.scenes) console.log(`  ${s.name.padEnd(26)} play ${s.play.fps.toFixed(0)} fps, ${(100 * s.play.missed).toFixed(0)}% missed, longest ${s.play.gap.max.toFixed(0)} ms, code ${s.play.script.mean} ms${s.play.sim ? ` (sim ${s.play.sim.mean}, effects ${s.play.effects}, draw ${s.play.draw!.mean})` : ''};  ${s.plays ? `plays ${Object.entries(s.plays).map(([k, v]) => `${k} ${v.fps} fps, draw ${v.draw!.mean} ms`).join(', ')};  ` : ''}${Object.entries(s.cost).map(([k, c]) => `${k} ${c.ms} ms (${c.runs.join(', ')}; commands ${c.script})`).join(';  ')}`);
    }
  } else {
    const shots = files.filter((x) => x.endsWith('.jsonl')).slice(-Number(opt('days') ?? 1000)).flatMap((f) => readFileSync(join(dir, f), 'utf8').trim().split('\n').flatMap((l) => { try { return [JSON.parse(l) as ShotReport]; } catch { return []; } }));
    console.log(summarize(shots.filter((s) => mine(s.device) && (!opt('level') || String(s.levelNo) === opt('level')))).join('\n'));
  }
}
