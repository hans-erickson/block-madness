// Synthesised sound effects (REQ-034, DES-016, DEC-006). No audio files.
import type { GameEvent } from '../sim/types';

export type Sfx =
  | 'launch' | 'hit' | 'break' | 'pickup' | 'bomb' | 'laser' | 'web' | 'spiderFall' | 'spinner'
  | 'mutual' | 'push' | 'madness' | 'madnessReady' | 'clear' | 'fail' | 'webBreak' | 'portalCharge' | 'overload' | 'accel' | 'channel' | 'grow' | 'rotor' | 'gate'
  | 'switch' | 'planeFlip' | 'tunnel' | 'melt' | 'flare' | 'moon' | 'gem' | 'tornado' | 'tornadoGrab' | 'tornadoRelease' | 'starlings' | 'gulls' | 'bats' | 'shatter' | 'shock' | 'steam' | 'crumble' | 'giga' | 'coin' | 'birdCatch' | 'birdRelease' | 'uncage' | 'webTear' | 'clank' | 'fuse' | 'rubble' | 'polarize' | 'spark' | 'paddle';

/** Which sound each simulation event plays (null = silent). */
export const EVENT_SFX: Record<GameEvent['type'], Sfx | null> = {
  launch: 'launch', hit: 'hit', break: 'break', pickup: 'pickup', bomb: 'bomb', laser: 'laser',
  web: 'web', capture: 'web', webBreak: 'webBreak', spiderFall: 'spiderFall', spiderSpawn: null, allClear: 'clear', boardClear: 'switch', thermalShock: 'shock', steam: 'steam', portalWrap: null, switchStay: null, beaconWrap: null, portalCharge: 'portalCharge', overload: 'overload', accel: 'accel', channel: 'channel', grow: 'grow', shatter: 'shatter', crumble: 'crumble', rotor: 'rotor', gate: 'gate', switch: 'switch', planeFlip: 'planeFlip', tunnel: 'tunnel', melt: 'melt', flare: 'flare', portalFlare: 'flare', jar: 'shatter', moon: 'moon', moonlit: null, gem: 'gem', bonusCoin: 'coin', keyDone: 'switch', polarize: 'polarize', spark: 'spark', paddle: 'paddle', fuse: 'fuse', clank: 'clank', rubble: 'rubble', birdCatch: 'birdCatch', birdRelease: 'birdRelease', uncage: 'uncage', webTear: 'webTear', fuseLit: 'spark', talon: 'crumble', gemLost: null, freed: null, tornado: 'tornado', tornadoGrab: 'tornadoGrab', tornadoRelease: 'tornadoRelease', tornadoGone: null, starlings: 'starlings', gulls: 'gulls', bats: 'bats', dmg: null, ignite: null, spiderLand: null, spiderHit: 'hit', release: 'pickup',
  spinner: 'spinner', spinnerReveal: 'spinner', pushReveal: 'push', mutualFire: 'mutual', push: 'push', madness: 'madness', madnessReady: 'madnessReady',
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
  // A snapping crackle plus a rising sweep (REQ-019).
  webBreak: [{ f: 0, type: 'noise', dur: 0.12, gain: 0.2 }, { f: 1500, f2: 500, type: 'square', dur: 0.07, gain: 0.05 }, { f: 300, f2: 1100, type: 'sine', dur: 0.28, gain: 0.14 }],
  // Pitch rises a semitone per charge level, with a growing shimmer (REQ-052).
  portalCharge: [{ f: 330, f2: 495, type: 'sine', dur: 0.2, gain: 0.1 }, { f: 990, f2: 1485, type: 'triangle', dur: 0.14, gain: 0.03 }],
  // A rising zap; higher for a faster ball (REQ-056).
  accel: [{ f: 440, f2: 1760, type: 'sawtooth', dur: 0.16, gain: 0.07 }, { f: 880, f2: 2640, type: 'sine', dur: 0.12, gain: 0.06 }],
  // A soft rising whoosh as a channel sends a ball its way (REQ-104).
  channel: [{ f: 0, type: 'noise', dur: 0.09, gain: 0.04 }, { f: 360, f2: 1080, type: 'sine', dur: 0.12, gain: 0.06 }],
  // A swelling "whomp" as a ball grows (REQ-058).
  grow: [{ f: 140, f2: 420, type: 'triangle', dur: 0.22, gain: 0.16 }, { f: 280, f2: 840, type: 'sine', dur: 0.18, gain: 0.06 }],
  // A bigger, lower swell for a Giga ball (REQ-058).
  giga: [{ f: 90, f2: 360, type: 'triangle', dur: 0.4, gain: 0.2 }, { f: 180, f2: 720, type: 'sawtooth', dur: 0.3, gain: 0.05 }, { f: 0, type: 'noise', dur: 0.12, gain: 0.06 }],
  // Glassy: bright, fast-falling tinkles over a short crack (REQ-030).
  // A soft hiss: fire and ice meet, and neither wins (REQ-030).
  steam: [{ f: 0, type: 'noise', dur: 0.45, gain: 0.06 }, { f: 900, f2: 300, type: 'sine', dur: 0.25, gain: 0.025 }],
  shock: [{ f: 0, type: 'noise', dur: 0.4, gain: 0.13 }, { f: 1900, f2: 500, type: 'square', dur: 0.07, gain: 0.05 }, { f: 320, f2: 160, type: 'sine', dur: 0.2, gain: 0.08 }],
  shatter: [{ f: 0, type: 'noise', dur: 0.06, gain: 0.12 }, { f: 2600, f2: 1700, type: 'sine', dur: 0.16, gain: 0.07 }, { f: 3900, f2: 2900, type: 'triangle', dur: 0.12, gain: 0.04 }],
  // A deep thud with a gravelly tail (REQ-030).
  crumble: [{ f: 110, f2: 45, type: 'sine', dur: 0.22, gain: 0.26 }, { f: 0, type: 'noise', dur: 0.2, gain: 0.12 }],
  // A ratchet click and a short swish as a block turns (REQ-059).
  rotor: [{ f: 0, type: 'noise', dur: 0.05, gain: 0.1 }, { f: 700, f2: 1000, type: 'square', dur: 0.05, gain: 0.04 }],
  // A dull thunk off the closed side of a gate (REQ-060).
  gate: [{ f: 220, f2: 140, type: 'square', dur: 0.06, gain: 0.07 }],
  // A two-part clack: the switch, then its targets (REQ-065).
  switch: [{ f: 0, type: 'noise', dur: 0.04, gain: 0.14 }, { f: 1200, f2: 900, type: 'square', dur: 0.05, gain: 0.05 }, { f: 360, f2: 240, type: 'triangle', dur: 0.12, gain: 0.12 }],
  // A deep whoosh as the planes trade places (REQ-067).
  planeFlip: [{ f: 0, type: 'noise', dur: 0.35, gain: 0.12 }, { f: 120, f2: 480, type: 'sine', dur: 0.35, gain: 0.2 }, { f: 960, f2: 240, type: 'triangle', dur: 0.3, gain: 0.05 }],
  // A short hollow whoop as one ball changes plane (REQ-067).
  tunnel: [{ f: 300, f2: 700, type: 'sine', dur: 0.12, gain: 0.1 }],
  // A sizzle and a sagging groan as steel melts (REQ-068).
  melt: [{ f: 0, type: 'noise', dur: 0.4, gain: 0.16 }, { f: 260, f2: 70, type: 'sawtooth', dur: 0.45, gain: 0.07 }, { f: 2400, f2: 1600, type: 'sine', dur: 0.3, gain: 0.03 }],
  // A bright shimmering whoosh as a flare lights up (REQ-070).
  moon: [{ f: 660, f2: 990, type: 'sine', dur: 0.45, gain: 0.06 }, { f: 1320, f2: 1980, type: 'sine', dur: 0.6, gain: 0.025 }],
  flare: [{ f: 0, type: 'noise', dur: 0.18, gain: 0.08 }, { f: 1200, f2: 2400, type: 'sine', dur: 0.35, gain: 0.08 }, { f: 1800, f2: 3000, type: 'triangle', dur: 0.25, gain: 0.03 }],
  // A deep boom plus a rising burst.
  // A bright two-note chime as the gem breaks (REQ-074).
  gem: [{ f: 1568, f2: 2093, type: 'sine', dur: 0.4, gain: 0.13 }, { f: 3136, f2: 4186, type: 'triangle', dur: 0.3, gain: 0.03 }, { f: 0, type: 'noise', dur: 0.05, gain: 0.04 }],
  // A cash-register ding: two quick bright notes (REQ-074, REQ-082).
  coin: [{ f: 1975, type: 'square', dur: 0.08, gain: 0.06 }, { f: 2637, f2: 2637, type: 'sine', dur: 0.35, gain: 0.12 }, { f: 0, type: 'noise', dur: 0.03, gain: 0.04 }],
  // The tornado (REQ-079): a long rising rush of wind; a suck-in as it takes the balls; a gusty burst as it lets go.
  tornado: [{ f: 0, type: 'noise', dur: 1.1, gain: 0.13 }, { f: 70, f2: 210, type: 'sawtooth', dur: 1.1, gain: 0.035 }],
  tornadoGrab: [{ f: 220, f2: 620, type: 'sine', dur: 0.3, gain: 0.08 }, { f: 0, type: 'noise', dur: 0.2, gain: 0.06 }],
  tornadoRelease: [{ f: 0, type: 'noise', dur: 0.4, gain: 0.22 }, { f: 640, f2: 160, type: 'triangle', dur: 0.35, gain: 0.08 }],
  // A rescue flock (REQ-143): a flutter of many wings and a chatter; bats: a drier flutter and thin squeaks.
  // Seagulls: two long falling cries over a cheap synthesizer chord.
  gulls: [{ f: 0, type: 'noise', dur: 0.6, gain: 0.05 }, { f: 1750, f2: 880, type: 'sawtooth', dur: 0.35, gain: 0.05 }, { f: 1500, f2: 700, type: 'triangle', dur: 0.75, gain: 0.09 }, { f: 262, type: 'square', dur: 0.7, gain: 0.03 }, { f: 330, type: 'square', dur: 0.7, gain: 0.03 }, { f: 392, type: 'square', dur: 0.7, gain: 0.03 }],
  starlings: [{ f: 0, type: 'noise', dur: 0.8, gain: 0.07 }, { f: 1900, f2: 2900, type: 'sine', dur: 0.18, gain: 0.07 }, { f: 2500, f2: 1700, type: 'triangle', dur: 0.4, gain: 0.05 }, { f: 3100, f2: 3800, type: 'sine', dur: 0.6, gain: 0.03 }],
  bats: [{ f: 0, type: 'noise', dur: 0.7, gain: 0.08 }, { f: 4200, f2: 5600, type: 'triangle', dur: 0.12, gain: 0.04 }, { f: 5200, f2: 3600, type: 'sine', dur: 0.35, gain: 0.03 }],
  // Birds (REQ-086): two quick chirps as one catches a ball, a falling one as it lets go.
  birdCatch: [{ f: 2300, f2: 3300, type: 'sine', dur: 0.07, gain: 0.1 }, { f: 2700, f2: 3900, type: 'triangle', dur: 0.12, gain: 0.05 }],
  birdRelease: [{ f: 3200, f2: 1900, type: 'sine', dur: 0.12, gain: 0.08 }],
  // A cage door swings open with a squeak, and its bird trills (REQ-111); a web rips (REQ-112).
  uncage: [{ f: 900, f2: 1500, type: 'sawtooth', dur: 0.12, gain: 0.04 }, { f: 420, f2: 380, type: 'square', dur: 0.06, gain: 0.06 }, { f: 2300, f2: 3700, type: 'sine', dur: 0.3, gain: 0.1 }],
  webTear: [{ f: 0, type: 'noise', dur: 0.14, gain: 0.14 }, { f: 1100, f2: 400, type: 'sawtooth', dur: 0.12, gain: 0.04 }],
  // A paddle swings (REQ-097): a short wooden thwack.
  paddle: [{ f: 0, type: 'noise', dur: 0.06, gain: 0.12 }, { f: 220, f2: 90, type: 'triangle', dur: 0.14, gain: 0.16 }],
  // A soft rising hum as a ball takes a pole, and a short crackle as it loses it (REQ-093).
  polarize: [{ f: 330, f2: 520, type: 'triangle', dur: 0.12, gain: 0.08 }],
  spark: [{ f: 0, type: 'noise', dur: 0.07, gain: 0.12 }, { f: 2600, f2: 700, type: 'square', dur: 0.09, gain: 0.05 }],
  // A dull metal knock (REQ-090), a fizz (REQ-089), and falling stones (REQ-091).
  clank: [{ f: 420, f2: 380, type: 'square', dur: 0.05, gain: 0.05 }, { f: 1270, f2: 1210, type: 'triangle', dur: 0.12, gain: 0.05 }],
  fuse: [{ f: 0, type: 'noise', dur: 0.3, gain: 0.1 }, { f: 900, f2: 120, type: 'sawtooth', dur: 0.2, gain: 0.05 }],
  rubble: [{ f: 0, type: 'noise', dur: 0.45, gain: 0.2 }, { f: 110, f2: 50, type: 'triangle', dur: 0.4, gain: 0.15 }],
  overload: [{ f: 0, type: 'noise', dur: 0.55, gain: 0.35 }, { f: 90, f2: 28, type: 'sine', dur: 0.7, gain: 0.4 }, { f: 300, f2: 2600, type: 'sawtooth', dur: 0.7, gain: 0.1 }, { f: 600, f2: 3200, type: 'square', dur: 0.5, gain: 0.05 }],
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

  /** `level` raises the pitch a semitone per step and adds shimmer (portal charge, DES-016). */
  play(s: Sfx, level = 0): void {
    if (!this.allow(s, performance.now()) || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const m = 2 ** (level / 12);
    for (const [i, v0] of SOUNDS[s].entries()) {
      const v = { ...v0, f: v0.f * m, f2: v0.f2 ? v0.f2 * m : undefined, gain: i > 0 ? v0.gain * (1 + level * 0.35) : v0.gain };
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

}
