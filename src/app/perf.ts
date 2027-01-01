// Performance reports (REQ-150, DES-080): the game times its frames while a shot is in flight and sends one summary a
// shot to the dev server, which keeps them in snapshots/perf/. Only on a dev server with the development tools on.
import { frontPlane } from '../sim/world';
import type { World } from '../sim/types';
import { DEV_TOOLS } from './devtools';
import { spread, type BenchReport, type Device, type ShotReport } from './perf-data';

/** A test browser reports only when asked with `?perf`, so that test runs don't fill the folder. */
export const PERF = import.meta.env.DEV && DEV_TOOLS && (!navigator.webdriver || new URLSearchParams(location.search).has('perf'));

/** Longer gaps are a hidden page or a sleeping device, not a slow frame. */
const AWAY = 1000;
const MAX_FRAMES = 20_000;
/** Frames a second that count as smooth. A screen may show 90 or 120 and change its rate as it likes, so a steady 60 misses nothing. */
const TARGET = 60;

/** Collects the frames of one shot. All times in milliseconds. */
export class FrameMeter {
  private gaps: number[] = [];
  private sims: number[] = [];
  private draws: number[] = [];
  private scripts: number[] = [];
  private fast = 0;
  private worst: ShotReport['worst'] = [];
  /** Recent gaps of any frame, to learn the screen's own rate; the menus draw next to nothing, so theirs are at full rate. */
  private recent: number[] = [];
  private best = Infinity;

  get frames(): number { return this.gaps.length; }

  /** Any frame at all. */
  seen(gap: number): void {
    if (gap <= 0 || gap > AWAY) return;
    this.recent.push(gap);
    if (this.recent.length < 30) return;
    // The middle of 30 in a row: single gaps wobble too much. The quickest such stretch is the screen's rate.
    this.best = Math.min(this.best, this.recent.sort((a, b) => a - b)[15]);
    this.recent = [];
  }
  /** Milliseconds from one refresh of the screen to the next. */
  get refresh(): number { return Number.isFinite(this.best) ? this.best : 1000 / 60; }

  flying(gap: number, sim: number, draw: number, script: number, speed: number, t: number, balls: number): void {
    if (gap <= 0 || gap > AWAY || this.gaps.length >= MAX_FRAMES) return;
    this.gaps.push(gap); this.sims.push(sim); this.draws.push(draw); this.scripts.push(script);
    if (speed > 1) this.fast++;
    if (this.worst.length < 3 || gap > this.worst[2].gap) {
      const r = (n: number) => Math.round(n * 10) / 10;
      this.worst = [...this.worst, { t, gap: r(gap), script: r(script), balls }].sort((a, b) => b.gap - a.gap).slice(0, 3);
    }
  }

  /** The shot's numbers; starts afresh. */
  take(): Pick<ShotReport, 'frames' | 'seconds' | 'fps' | 'hz' | 'missed' | 'gap' | 'sim' | 'draw' | 'script' | 'fast' | 'worst'> {
    const n = this.gaps.length, ms = this.gaps.reduce((a, b) => a + b, 0), due = Math.max(n, Math.round(ms / (1000 / TARGET)));
    const out = {
      frames: n, seconds: Math.round(ms / 10) / 100, fps: ms ? Math.round((n / ms) * 10_000) / 10 : 0, hz: Math.round(1000 / this.refresh), missed: due ? Math.round((1 - n / due) * 1000) / 1000 : 0,
      gap: spread(this.gaps), sim: spread(this.sims), draw: spread(this.draws), script: spread(this.scripts), fast: n ? Math.round((this.fast / n) * 100) / 100 : 0, worst: this.worst,
    };
    this.gaps = []; this.sims = []; this.draws = []; this.scripts = []; this.fast = 0; this.worst = [];
    return out;
  }
}

/** What is on the board, for telling which scenes are slow. */
export function sceneOf(w: World): ShotReport['scene'] {
  let blocks = 0, steel = 0;
  for (const row of [...w.grid, ...(w.back?.grid ?? [])]) for (const c of row) if (c?.t === 'block') { blocks++; if (c.kind === 'steel' || c.steel) steel++; }
  const m = w.level.midnight, front = frontPlane(w);
  return {
    balls: w.volley, blocks, steel, walls: w.walls.length + (w.back?.walls.length ?? 0), creatures: w.spiders.length + (w.back?.spiders.length ?? 0) + (w.birds?.length ?? 0),
    dark: m === 'A' ? front === 0 : m === 'B' ? front === 1 : !!m, boards: w.back ? 2 : 1,
  };
}

const DEVICE_KEY = 'block-madness.device.v1';

/** This browser: a random id it keeps, and a name if it was ever opened with `?device=<name>`. */
export function device(canvas: HTMLCanvasElement): Device {
  let kept: { id?: string; name?: string | null } = {};
  try { kept = JSON.parse(localStorage.getItem(DEVICE_KEY) ?? '{}'); } catch { /* unreadable: a new id */ }
  const asked = new URLSearchParams(location.search).get('device')?.trim().slice(0, 40);
  const id = kept.id ?? Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0'), name = asked || kept.name || null;
  try { localStorage.setItem(DEVICE_KEY, JSON.stringify({ id, name })); } catch { /* private mode: a new id each time */ }
  return { id, name, agent: navigator.userAgent, gpu: gpuName(), cores: navigator.hardwareConcurrency ?? null, canvas: [canvas.width, canvas.height], dpr: window.devicePixelRatio || 1 };
}

let gpu: string | null | undefined;
function gpuName(): string | null {
  if (gpu !== undefined) return gpu;
  gpu = null;
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    if (gl) gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* no WebGL */ }
  return gpu;
}

/** The code's version as the dev server sees it; asked once, when the page loads. */
let code: Promise<string | null> | null = null;
export function codeVersion(): Promise<string | null> {
  if (!import.meta.env.DEV) return Promise.resolve(null); // keeps the address out of a built game
  return code ??= fetch('__perf').then(async (r) => (r.ok ? ((await r.json()) as { code: string | null }).code : null)).catch(() => null);
}

/** Send a report; the saved file's name, or null if the server didn't take it. Never throws. */
export async function sendReport(r: ShotReport | BenchReport): Promise<string | null> {
  if (!import.meta.env.DEV) return null;
  try {
    const res = await fetch('__perf', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r), keepalive: true });
    return res.ok ? ((await res.json()) as { name: string }).name : null;
  } catch { return null; }
}
