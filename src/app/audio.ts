// Synthesised sound effects (REQ-034, DES-016, DEC-006). No audio files.
import type { GameEvent } from '../sim/types';

export type Sfx =
  | 'launch' | 'hit' | 'break' | 'pickup' | 'bomb' | 'laser' | 'web' | 'spiderFall' | 'spinner'
  | 'mutual' | 'push' | 'madness' | 'madnessReady' | 'clear' | 'fail';

/** Which sound each simulation event plays (null = silent). */
export const EVENT_SFX: Record<GameEvent['type'], Sfx | null> = {
  launch: 'launch', hit: 'hit', break: 'break', pickup: 'pickup', bomb: 'bomb', laser: 'laser',
  web: 'web', capture: 'web', webBreak: 'break', spiderFall: 'spiderFall', spiderSpawn: null, allClear: 'clear', portalWrap: null, portalCharge: null, overload: null, dmg: null, ignite: null, spiderLand: null, spiderHit: 'hit', release: 'pickup',
  spinner: 'spinner', spinnerReveal: 'spinner', mutualFire: 'mutual', push: 'push', madness: 'madness', madnessReady: 'madnessReady',
  split: null, return: null, advance: null, clear: 'clear', fail: 'fail',
};

interface Voice { f: number; f2?: number; type: OscillatorType | 'noise'; dur: number; gain: number }
const SOUNDS: Record<Sfx, Voice[]> = {
  launch: [{ f: 520, f2: 760, type: 'triangle', dur: 0.06, gain: 0.12 }],
  hit: [{ f: 880, type: 'square', dur: 0.03, gain: 0.05 }],
  break: [{ f: 0, type: 'noise', dur: 0.09, gain: 0.18 }, { f: 660, f2: 330, type: 'triangle', dur: 0.09, gain: 0.08 }],
  pickup: [{ f: 660, f2: 1320, type: 'sine', dur: 0.14, gain: 0.18 }],
  bomb: [{ f: 0, type: 'noise', dur: 0.35, gain: 0.35 }, { f: 120, f2: 40, type: 'sine', dur: 0.35, gain: 0.3 }],
  laser: [{ f: 1800, f2: 300, type: 'sawtooth', dur: 0.18, gain: 0.08 }],
  web: [{ f: 300, f2: 220, type: 'sine', dur: 0.15, gain: 0.15 }],
  spiderFall: [{ f: 900, f2: 120, type: 'triangle', dur: 0.4, gain: 0.15 }],
  spinner: [{ f: 400, f2: 900, type: 'square', dur: 0.08, gain: 0.05 }],
  mutual: [{ f: 520, f2: 1040, type: 'square', dur: 0.12, gain: 0.1 }, { f: 780, f2: 1560, type: 'sine', dur: 0.2, gain: 0.12 }],
  push: [{ f: 180, f2: 420, type: 'triangle', dur: 0.14, gain: 0.16 }, { f: 0, type: 'noise', dur: 0.06, gain: 0.06 }],
  madness: [{ f: 200, f2: 1200, type: 'sawtooth', dur: 0.5, gain: 0.12 }],
  madnessReady: [{ f: 392, f2: 784, type: 'square', dur: 0.18, gain: 0.1 }, { f: 523, f2: 1046, type: 'square', dur: 0.3, gain: 0.1 }, { f: 0, type: 'noise', dur: 0.25, gain: 0.08 }],
  clear: [{ f: 523, f2: 1046, type: 'triangle', dur: 0.6, gain: 0.2 }],
  fail: [{ f: 300, f2: 90, type: 'sawtooth', dur: 0.6, gain: 0.15 }],
};

const MIN_GAP_MS = 30;
const MAX_VOICES = 12;

export class AudioFx {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private last: Partial<Record<Sfx, number>> = {};
  private active = 0;
  muted = false;

  /** Call from a user gesture to create/resume the AudioContext. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const len = Math.floor(this.ctx.sampleRate * 0.4);
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  /** Whether a sound may start now (throttle); exposed for tests. */
  allow(s: Sfx, now: number): boolean {
    if (this.muted) return false;
    const l = this.last[s];
    if (l !== undefined && now - l < MIN_GAP_MS) return false;
    if (this.active >= MAX_VOICES) return false;
    this.last[s] = now;
    return true;
  }

  play(s: Sfx): void {
    if (!this.allow(s, performance.now()) || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const v of SOUNDS[s]) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(v.gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + v.dur);
      g.connect(ctx.destination);
      let src: AudioScheduledSourceNode;
      if (v.type === 'noise') {
        const b = ctx.createBufferSource();
        b.buffer = this.noise;
        src = b;
      } else {
        const o = ctx.createOscillator();
        o.type = v.type;
        o.frequency.setValueAtTime(v.f, t);
        if (v.f2) o.frequency.exponentialRampToValueAtTime(v.f2, t + v.dur);
        src = o;
      }
      src.connect(g);
      this.active++;
      src.onended = () => { this.active--; g.disconnect(); };
      src.start(t);
      src.stop(t + v.dur + 0.02);
    }
  }

  onEvents(evs: GameEvent[]): void {
    for (const e of evs) {
      const s = EVENT_SFX[e.type];
      if (s) this.play(s);
    }
  }
}
