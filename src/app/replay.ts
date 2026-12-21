// Watching a snapshot (REQ-121, DES-068): the level played again from its start with the recorded inputs, one step
// per tick, so the game can draw it at any speed. DOM-free. The simulation is deterministic (REQ-036), so the
// replay ends on the snapshot's exact state unless the game changed since it was taken.
import { fire, fireMutual, recall, step } from '../sim/sim';
import type { Snapshot, SnapshotInput } from '../sim/snapshot';
import type { GameEvent, World } from '../sim/types';
import { createWorld } from '../sim/world';
import { cloneWorld } from '../sim/clone';

/** Ticks the coming aim is shown before each shot fires (0.6 s at normal speed). */
export const AIM_HOLD = 144;
/** A replay never runs longer than this many steps past the snapshot's own (a safety net for a changed game). */
const SLACK = 240 * 60;
/** A copy of the world is kept every this many positions, for going backward. */
export const KEEP = 120;

interface Kept { world: World; next: number }

export class Replay {
  world: World;
  /** Index of the next recorded input to apply. */
  private next = 0;
  private hold = 0;
  /** Why the replay stopped following the recording (the game changed since), or null. */
  diverged: string | null = null;
  /** Indices of the recorded shots (fire inputs), in order. */
  readonly shots: number[];
  /** Position: how many ticks so far changed the state. */
  pos = 0;
  /** A copy every KEEP positions (`kept[k]` at position k·KEEP), and the stretch being played backward. */
  private kept: Kept[] = [];
  private stretch: { base: number; states: Kept[] } | null = null;
  private backHold = 0;

  constructor(readonly snap: Snapshot) {
    this.shots = snap.inputs.flatMap((i, k) => (i.kind === 'fire' ? [k] : []));
    this.world = createWorld(snap.level);
    this.keep();
  }

  private keep(): void {
    if (this.pos % KEEP === 0 && !this.kept[this.pos / KEEP]) this.kept[this.pos / KEEP] = { world: cloneWorld(this.world), next: this.next };
  }

  /**
   * One position backward (REQ-121): the stretch before it is rebuilt from the nearest kept copy, once, and
   * handed out a copy at a time. Before a shot's aim the replay holds as it does going forward. False at the start.
   */
  back(): boolean {
    if (this.aim && this.backHold < AIM_HOLD) { this.backHold++; return true; }
    if (this.pos === 0) return false;
    this.backHold = 0;
    const target = this.pos - 1, base = target - (target % KEEP);
    if (this.stretch?.base !== base) {
      const from = this.kept[base / KEEP];
      const r = Object.create(Replay.prototype) as Replay;
      Object.assign(r, this, { world: cloneWorld(from.world), next: from.next, pos: base, hold: 0, diverged: null, kept: [], stretch: null });
      const states: Kept[] = [];
      while (states.length < KEEP && r.pos === base + states.length) {
        states.push({ world: cloneWorld(r.world), next: r.next });
        if (r.done) break;
        r.tick(true);
      }
      this.stretch = { base, states };
    }
    const s = this.stretch.states[target - base];
    this.world = cloneWorld(s.world);
    this.next = s.next;
    this.pos = target;
    this.hold = 0;
    this.diverged = null;
    return true;
  }

  /** The replay has reached the snapshot's moment, or left the recording. */
  get done(): boolean {
    if (this.diverged) return true;
    if (this.next < this.snap.inputs.length) return false;
    return this.world.phase !== 'flying' || this.world.time >= this.snap.time;
  }

  /** The aim about to be fired, while the replay holds before a shot (for the aim line). */
  get aim(): { x: number; y: number } | null {
    const i = this.snap.inputs[this.next];
    return this.world.phase === 'aiming' && i?.kind === 'fire' && i.dir && !this.diverged ? i.dir : null;
  }

  /** Shots fired so far. */
  get fired(): number {
    return this.shots.filter((k) => k < this.next).length;
  }

  /** The shot on screen: the one about to be fired while aiming, else the last one fired. */
  get shot(): number {
    return this.world.phase === 'aiming' && this.next < this.snap.inputs.length ? this.fired + 1 : Math.max(1, this.fired);
  }

  /** The inputs played so far: what the game keeps when the player takes over. */
  played(): SnapshotInput[] {
    return this.snap.inputs.slice(0, this.next).map((i) => ({ ...i, ...(i.dir ? { dir: { ...i.dir } } : {}) }));
  }

  /** One step of the replay; `fast` skips the pause before each shot. Returns the step's events. */
  tick(fast = false): GameEvent[] {
    const w = this.world, t = w.time, ph = w.phase, n = this.next;
    const ev = this.advance(fast);
    if (this.world.time !== t || this.world.phase !== ph || this.next !== n) {
      this.pos++;
      this.backHold = 0;
      this.keep();
    }
    return ev;
  }

  private advance(fast: boolean): GameEvent[] {
    if (this.done) return [];
    const w = this.world, inputs = this.snap.inputs;
    const i = inputs[this.next];
    if (w.phase === 'aiming') {
      if (!i) return [];
      if (i.kind !== 'fire' || !i.dir || i.t !== w.time) return this.leave(`expected a shot at step ${i.t}, but the game is aiming at step ${w.time}`);
      if (!fast && this.hold < AIM_HOLD) { this.hold++; return []; }
      this.hold = 0;
      const ev = fire(w, i.dir);
      if ((w.phase as string) !== 'flying') return this.leave(`the shot at step ${i.t} did not fire`);
      this.next++;
      return ev;
    }
    if (w.phase === 'flying') {
      const ev: GameEvent[] = [];
      for (let j = inputs[this.next]; j && j.t === w.time && j.kind !== 'fire'; j = inputs[this.next]) {
        if (j.kind === 'mutual' && j.dir) ev.push(...fireMutual(w, j.dir));
        else if (j.kind === 'recall') recall(w);
        this.next++;
      }
      const n = inputs[this.next];
      if (n && n.t < w.time) return this.leave(`input ${n.kind} at step ${n.t} was missed (now step ${w.time})`);
      if ((w.phase as string) !== 'flying' || this.done) return ev; // a recall ends the shot
      if (w.time > this.snap.time + SLACK) return this.leave(`the shot runs past step ${this.snap.time + SLACK}`);
      ev.push(...step(w));
      if (w.phase !== 'flying' && inputs[this.next]?.kind !== 'fire' && this.next < inputs.length)
        return this.leave(`the shot ended at step ${w.time}, before input ${inputs[this.next].kind} at step ${inputs[this.next].t}`);
      return ev;
    }
    // The level ended: fine only if nothing was left to play.
    if (this.next < inputs.length) this.leave(`the level ended at step ${w.time}, with ${inputs.length - this.next} inputs left`);
    return [];
  }

  /** Rebuild the world, without drawing, to just before shot `k` (1-based) fires; past the last shot, to the snapshot's moment. */
  seek(k: number): void {
    this.world = createWorld(this.snap.level);
    this.next = 0;
    this.hold = 0;
    this.pos = 0;
    this.backHold = 0;
    this.diverged = null;
    const target = k >= 1 && k <= this.shots.length ? this.shots[k - 1] : Infinity;
    while (!this.done && !(this.next === target && this.world.phase === 'aiming')) this.tick(true);
  }

  private leave(why: string): GameEvent[] {
    this.diverged = why;
    return [];
  }
}
