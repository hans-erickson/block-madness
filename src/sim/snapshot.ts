// Game-state snapshots (REQ-078, DES-040): the level as played plus every input since it started, each
// stamped with the simulation step it happened at. The simulation is deterministic (REQ-036), so
// replaying the inputs rebuilds the exact state; the stored hash proves it. The readable `state` is for
// people and tools to inspect; restoring never reads it.
import { hashWorld, snapshot as stateJson } from './hash';
import { fire, fireMutual, recall, step } from './sim';
import type { GameEvent, Level, Phase, World } from './types';
import { createWorld } from './world';

export interface SnapshotInput {
  /** World step (`w.time`) when the input happened. */
  t: number;
  kind: 'fire' | 'mutual' | 'recall';
  dir?: { x: number; y: number };
}

export interface Snapshot {
  format: 'block-madness-snapshot';
  version: 1;
  created: string;
  /** Level set and position, for people; restoring uses `level`. */
  set: string;
  levelNo: number;
  levelId: string | number | null;
  level: Level;
  inputs: SnapshotInput[];
  /** World step at capture, shot number, and phase. */
  time: number;
  shot: number;
  phase: Phase;
  hash: string;
  /** The world as JSON (level left out), for inspection only. */
  state: unknown;
  /** A play-test note saved with the snapshot (REQ-080); restoring ignores it. */
  note?: string;
}

export function isSnapshot(x: unknown): x is Snapshot {
  const s = x as Snapshot;
  return !!s && s.format === 'block-madness-snapshot' && s.version === 1 && Array.isArray(s.inputs) && !!s.level && typeof s.time === 'number';
}

export function captureSnapshot(w: World, inputs: SnapshotInput[], meta: { set: string; levelNo: number; levelId: string | number | null }): Snapshot {
  return {
    format: 'block-madness-snapshot', version: 1, created: new Date().toISOString(), ...meta,
    level: w.level, inputs: inputs.map((i) => ({ ...i, ...(i.dir ? { dir: { ...i.dir } } : {}) })),
    time: w.time, shot: w.shot, phase: w.phase, hash: hashWorld(w), state: JSON.parse(stateJson(w)),
  };
}

/** Apply one recorded input; returns false if it had no effect (it was not possible at that moment). */
export function applyInput(w: World, i: SnapshotInput): boolean {
  const before = hashWorld(w);
  if (i.kind === 'fire' && i.dir) fire(w, i.dir);
  else if (i.kind === 'mutual' && i.dir) fireMutual(w, i.dir);
  else if (i.kind === 'recall') recall(w);
  return hashWorld(w) !== before;
}

function advance(w: World, t: number, onEvents?: (ev: GameEvent[], w: World) => void): void {
  while (w.time < t) {
    if (w.phase !== 'flying') throw new ReplayDiverged(`the shot ended at step ${w.time}, before step ${t}`, w);
    const ev = step(w);
    if (onEvents && ev.length) onEvents(ev, w);
  }
  if (w.time > t) throw new ReplayDiverged(`already at step ${w.time}, past step ${t}`, w);
}

/** The replay no longer follows the recorded run (the game changed since); `world` is where it got to. */
export class ReplayDiverged extends Error {
  constructor(msg: string, readonly world: World) { super(`snapshot replay: ${msg}`); }
}

/**
 * Rebuild the snapshot's world by replaying its inputs. `exact` is false when the result's hash differs
 * from the stored one (the simulation or the level changed since the snapshot was taken).
 */
export function restoreSnapshot(s: Snapshot, onEvents?: (ev: GameEvent[], w: World) => void): { world: World; exact: boolean } {
  const w = createWorld(s.level);
  for (const i of s.inputs) {
    advance(w, i.t, onEvents);
    if (!applyInput(w, i)) throw new ReplayDiverged(`input ${i.kind} at step ${i.t} had no effect`, w);
  }
  advance(w, s.time, onEvents);
  return { world: w, exact: hashWorld(w) === s.hash };
}
