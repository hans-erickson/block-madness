// The benchmark (REQ-151, DES-080): `?bench` plays fixed scenes on this device, measures what drawing them costs, and
// sends the results to the dev server. The scenes are copies (src/levels/bench/), so retuning a level changes nothing here.
import scenesJson from '../levels/bench/scenes.json';
import { loadLevel } from '../sim/level';
import { fire, step } from '../sim/sim';
import type { GameEvent, World } from '../sim/types';
import { createWorld } from '../sim/world';
import { AudioFx } from './audio';
import { playEffects } from './fx';
import { FixedStepper } from './loop';
import { codeVersion, device, FrameMeter, sendReport } from './perf';
import { spread, type BenchPlay, type BenchReport, type BenchScene } from './perf-data';
import { Renderer, type Overlay } from './render/renderer';
import { el } from './ui/screens';

/** The ways of drawing to compare; the first is the game's own. Each run sets up a new renderer. */
export const WAYS: Record<string, (r: Renderer) => void> = {
  now: () => {},
  pages: (r) => { r.pics.packing = 'pages'; },
  separate: (r) => { r.pics.packing = 'separate'; },
};
const SCENES = scenesJson as unknown as { name: string; dir: [number, number]; level: unknown }[];
const OVERLAY: Overlay = { preview: null, aiming: false, cancel: false, aimingMutual: false, mutualHeld: false, showFps: null };
/** Steps into the shot at which a scene is held still to measure it, and the world step its real-time play ends at. */
const HOLD = 300, PLAY = 360;
/** Frames in a measurement must last this many refreshes: waiting for the screen must no longer hide the cost, and a frame's end on a refresh rounds it by less. */
const BUSY = 5;
const MAX_TIMES = 64;

const frame = () => new Promise<number>((r) => requestAnimationFrame(r));

export class Bench {
  private canvas = el('canvas');
  private stage = el('div', { class: 'stage' }, this.canvas);
  private info = el('pre', { 'data-testid': 'bench', style: 'position:fixed;left:0;bottom:0;margin:0;padding:8px;max-width:100vw;max-height:100vh;overflow:auto;box-sizing:border-box;font:12px/1.4 monospace;user-select:text;background:#0e1220' });
  private meter = new FrameMeter();
  private audio = new AudioFx();
  private last: Renderer | null = null;
  private hidden = document.hidden;

  /** `quick` measures two scenes briefly (the tests); `?bench=quick`. */
  constructor(root: HTMLElement, private quick = new URLSearchParams(location.search).get('bench') === 'quick') {
    this.audio.muted = true;
    root.append(el('div', { class: 'game' }, el('div', { class: 'hud' }), this.stage), this.info); // the empty bar keeps the canvas the size it has in play
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.hidden = true; });
  }

  async run(): Promise<void> {
    const code = await codeVersion(), scenes = this.quick ? SCENES.slice(0, 2) : SCENES, out: BenchScene[] = [];
    this.say('Benchmark: keep this page in front for about two minutes.');
    for (let i = 0, last = await frame(); i < 90; i++) { const t = await frame(); this.meter.seen(t - last); last = t; } // the screen's own rate
    let drift = 1;
    for (const [i, s] of scenes.entries()) {
      this.say(`Benchmark: keep this page in front.\n${i + 1} of ${scenes.length}: ${s.name}`);
      const held = createWorld(loadLevel(s.level));
      fire(held, { x: s.dir[0], y: s.dir[1] });
      for (let k = 0; k < HOLD && held.phase === 'flying'; k++) step(held);
      const names = Object.keys(WAYS), plays: Record<string, BenchPlay> = {}, cost: BenchScene['cost'] = {};
      const times: Record<string, number> = {}, runs: Record<string, number[]> = {}, scripts: Record<string, number[]> = {};
      for (const n of names) plays[n] = await this.play(createWorld(loadLevel(s.level)), s.dir, WAYS[n]);
      // The game's own way first and last, so that a device slowing down shows.
      for (const n of [...names, 'now']) {
        const c = await this.cost(held, WAYS[n], times[n]);
        times[n] = c.times;
        (runs[n] ??= []).push(c.ms); (scripts[n] ??= []).push(c.script);
      }
      for (const n of names) cost[n] = { ms: mean(runs[n]), runs: runs[n], script: mean(scripts[n]) };
      out.push({ name: s.name, play: plays.now, plays, cost });
    }
    if (scenes.length) {
      const s = scenes[0], w = createWorld(loadLevel(s.level));
      fire(w, { x: s.dir[0], y: s.dir[1] });
      for (let k = 0; k < HOLD && w.phase === 'flying'; k++) step(w);
      drift = round((await this.cost(w, WAYS.now)).ms / Math.max(0.001, out[0].cost.now.ms));
    }
    const report: BenchReport = { format: 'block-madness-bench', version: 1, created: new Date().toISOString(), code, device: device(this.canvas), hz: Math.round(1000 / this.meter.refresh), scenes: out, drift, hidden: this.hidden };
    const name = await sendReport(report);
    this.stage.style.display = 'none';
    this.say(`${benchText(report)}\n\n${name ? `Saved: snapshots/perf/${name}` : 'Could not be saved: no dev server answered.'}`);
    this.info.dataset.done = '1';
  }

  private say(s: string): void { this.info.textContent = s; }

  private renderer(w: World, set: (r: Renderer) => void): Renderer {
    this.last?.pics.clear();
    const r = this.last = new Renderer(this.canvas);
    set(r);
    r.resize();
    r.setLevel(w);
    return r;
  }

  /** Play the shot in real time, as the game does. */
  private async play(w: World, dir: [number, number], set: (r: Renderer) => void): Promise<BenchPlay> {
    const r = this.renderer(w, set), stepper = new FixedStepper(), end = this.quick ? 120 : PLAY;
    for (let i = 0; i < 30; i++) { await frame(); r.draw(w, OVERLAY, 1 / 60); } // as while the player aims
    fire(w, { x: dir[0], y: dir[1] });
    let last = await frame();
    while (w.phase === 'flying' && w.time < end && !document.hidden) {
      const t = await frame(), gap = t - last, t0 = performance.now();
      last = t;
      this.meter.seen(gap);
      // As in the game: every step first, then the effects of all of them.
      const evs: GameEvent[] = [];
      for (let n = stepper.steps(gap / 1000); n > 0 && w.phase === 'flying'; n--) evs.push(...step(w));
      const ts = performance.now();
      playEffects(r, this.audio, evs);
      const t1 = performance.now();
      r.draw(w, OVERLAY, gap / 1000);
      const t2 = performance.now();
      this.meter.flying(gap, ts - t0, t2 - t1, t2 - t0, 1, w.time, w.balls.length);
    }
    const m = this.meter.take();
    return { fps: m.fps, missed: m.missed, gap: m.gap, script: m.script, sim: m.sim, effects: Math.max(0, round(m.script.mean - m.sim.mean - m.draw.mean)), draw: m.draw };
  }

  /**
   * Milliseconds to draw a still scene once. Drawing it once a frame tells little, since the screen caps the rate, so it is
   * drawn more and more times a frame until frames take several refreshes; then the frame's length over the times is the cost.
   */
  private async cost(w: World, set: (r: Renderer) => void, known?: number): Promise<{ ms: number; script: number; times: number }> {
    const r = this.renderer(w, set), g = this.canvas.getContext('2d')!;
    g.save();
    // The browser skips what a full repaint would cover, so the repeats would be free. Leaving out a pixel's edge stops that.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.beginPath(); g.rect(1, 1, this.canvas.width - 2, this.canvas.height - 2); g.clip();
    const measure = async (times: number, frames: number) => {
      const gaps: number[] = [], scripts: number[] = [];
      let last = await frame();
      for (let f = 0; f < frames + 3; f++) {
        const t0 = performance.now();
        for (let i = 0; i < times; i++) r.draw(w, OVERLAY, 1 / 60 / times);
        const script = performance.now() - t0, t = await frame();
        if (f > 2) { gaps.push(t - last); scripts.push(script); } // the first frames still hold the last measurement's work
        last = t;
      }
      return { gap: spread(gaps).mean, script: spread(scripts).mean };
    };
    let times = known ?? 1;
    if (!known) while (times < MAX_TIMES && (await measure(times, 2)).gap < BUSY * this.meter.refresh) times *= 2;
    const m = await measure(times, this.quick ? 4 : 7);
    g.restore();
    return { ms: round(m.gap / times), script: round(m.script / times), times };
  }
}

const round = (n: number) => Math.round(n * 100) / 100;
const mean = (v: number[]) => round(v.reduce((a, b) => a + b, 0) / v.length);

/** The results as a small table. */
export function benchText(r: BenchReport): string {
  const ways = [...new Set(r.scenes.flatMap((s) => Object.keys(s.cost)))], w = Math.max(24, ...r.scenes.map((s) => s.name.length));
  const cell = (s: string) => s.padStart(13);
  return [
    `${r.device.name ?? r.device.id}, ${r.device.canvas.join(' × ')}, ${r.hz} Hz, code ${r.code ?? '?'}`,
    r.device.gpu ?? 'graphics chip not named', '',
    `${'Frames a second in play'.padEnd(w)}${ways.map(cell).join('')}${cell('longest gap')}`,
    ...r.scenes.map((s) => `${s.name.padEnd(w)}${ways.map((n) => cell(s.plays?.[n]?.fps.toFixed(0) ?? '')).join('')}${cell(`${s.play.gap.max.toFixed(0)} ms`)}`),
    '', `${'Our code, in play'.padEnd(w)}${ways.map(cell).join('')}`,
    ...r.scenes.map((s) => `${s.name.padEnd(w)}${ways.map((n) => cell(s.plays?.[n] ? `${s.plays[n].script.mean.toFixed(1)} ms` : '')).join('')}`),
    '', `${'To draw it once'.padEnd(w)}${ways.map(cell).join('')}`,
    ...r.scenes.map((s) => `${s.name.padEnd(w)}${ways.map((n) => cell(s.cost[n] ? `${s.cost[n].ms.toFixed(1)} ms` : '')).join('')}`),
    '', 'now: pictures packed on pages, as bitmaps; pages: the pages as canvases; separate: a canvas each.',
    `The first scene at the end took ${r.drift.toFixed(2)} times what it took at the start.`,
    ...(r.hidden ? ['The page was hidden at some point: run it again.'] : []),
  ].join('\n');
}
