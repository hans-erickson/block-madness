// What the performance reports hold (REQ-150, REQ-151, DES-080), and how the dev server (vite.config.ts) files them.
// No imports, so the Vite config can load it.

/** A spread of times in milliseconds. */
export interface Spread { mean: number; p50: number; p95: number; max: number }

export interface Device {
  /** A random id kept in the browser, and a name given once with `?device=<name>`. */
  id: string;
  name: string | null;
  agent: string;
  /** The graphics chip as WebGL names it, when the browser tells. */
  gpu: string | null;
  cores: number | null;
  /** The game's canvas in real pixels, and real pixels per CSS pixel. */
  canvas: [number, number];
  dpr: number;
}

/** One shot of play. */
export interface ShotReport {
  format: 'block-madness-perf';
  version: 1;
  created: string;
  /** The code's commit, with a + when files have changed since. */
  code: string | null;
  device: Device;
  set: string;
  levelNo: number;
  levelId: string | number | null;
  levelName: string;
  shot: number;
  /** False when the player left before the shot was over. */
  ended: boolean;
  frames: number;
  seconds: number;
  /** Frames shown a second, and the screen's own rate at its quickest. */
  fps: number;
  hz: number;
  /** Frames missing from 60 a second, as a share (until 2027-01-01, from the screen's own rate). */
  missed: number;
  /** Time between frames; time in the simulation; time giving drawing commands; all of our time in a frame. */
  gap: Spread;
  sim: Spread;
  draw: Spread;
  script: Spread;
  /** Share of the frames at ×2 or ×4. */
  fast: number;
  /** The longest gaps, with the world step each came at. */
  worst: { t: number; gap: number; script: number; balls: number }[];
  /** What was on the board when the shot began. */
  scene: { balls: number; blocks: number; steel: number; walls: number; creatures: number; dark: boolean; boards: 1 | 2 };
}

export interface BenchPlay {
  fps: number; missed: number; gap: Spread; script: Spread;
  /** The parts of `script`: the simulation, starting effects, and drawing commands. Absent in the first reports. */
  sim?: Spread; effects?: number; draw?: Spread;
}

export interface BenchScene {
  name: string;
  /** Playing its shot in real time, the game's own way. */
  play: BenchPlay;
  /** The same for each way of drawing. What a browser does once a frame shows only here: `cost` spreads it over many drawings. Absent in the first reports. */
  plays?: Record<string, BenchPlay>;
  /** Milliseconds to draw the scene once, the graphics chip's share included, for each way of drawing, measured in turns. */
  cost: Record<string, { ms: number; runs: number[]; script: number }>;
}

export interface BenchReport {
  format: 'block-madness-bench';
  version: 1;
  created: string;
  code: string | null;
  device: Device;
  hz: number;
  scenes: BenchScene[];
  /** The first scene's cost at the end over its cost at the start: above 1, the device slowed down meanwhile. */
  drift: number;
  /** The page was hidden at some point, so the numbers can't be trusted. */
  hidden: boolean;
}

export const spread = (v: number[]): Spread => {
  if (!v.length) return { mean: 0, p50: 0, p95: 0, max: 0 };
  const s = [...v].sort((a, b) => a - b), r = (n: number) => Math.round(n * 100) / 100;
  return { mean: r(s.reduce((a, b) => a + b, 0) / s.length), p50: r(s[Math.floor(s.length * 0.5)]), p95: r(s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]), max: r(s[s.length - 1]) };
};

/** Where the dev server puts a report under snapshots/perf/: shots go on the end of the day's file, one a line; a benchmark gets a file of its own. Null when it isn't a report. */
export function perfFile(body: string, stamp: string): { file: string; text: string; append: boolean } | null {
  let r: Partial<ShotReport | BenchReport>;
  try { r = JSON.parse(body); } catch { return null; }
  if (r?.format === 'block-madness-perf' && typeof r.fps === 'number') return { file: `${stamp.slice(0, 8)}.jsonl`, text: `${JSON.stringify(r)}\n`, append: true };
  if (r?.format === 'block-madness-bench' && Array.isArray(r.scenes)) {
    const who = String(r.device?.name ?? r.device?.id ?? 'device').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'device';
    return { file: `${stamp}-bench-${who.slice(0, 40)}.json`, text: `${JSON.stringify(r, null, 1)}\n`, append: false };
  }
  return null;
}
