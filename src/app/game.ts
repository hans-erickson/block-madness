// Game controller: wires simulation, input, renderer, audio, HUD and screens.
import { EXTRA_LEVELS, LEVELS } from '../levels';
import { madnessFromParam } from '../sim/level';
import { canFireMutual, createWorld, fire, fireMutual, mutualOrigin, recall, step } from '../sim/sim';
import { previewPath } from '../sim/physics';
import { starFill, starShot, stars } from '../sim/stars';
import { BALL_R, LAUNCH_Y, MADNESS_ORDER, type GameEvent, type Level, type World } from '../sim/types';
import { availableBalls } from '../sim/world';
import { twinAims, type Aim } from './aim';
import { AudioFx } from './audio';
import { attachAimInput } from './input';
import { FixedStepper } from './loop';
import { LOGICAL_H, LOGICAL_W, MADNESS_COLOR, Renderer } from './render/renderer';
import { playEffects } from './fx';
import { Store, unlockedAt } from './store';
import { combinedMadnessText, madnessText } from './madness';
import { GEMS_NEEDED, Hud, Overlay, comingSoon, el, levelSelect, pauseScreen, resultScreen, titleScreen, type Nav } from './ui/screens';

/** A level set other than the campaign, e.g. the concept preview levels (REQ-064, DEC-031). */
export interface LevelSet {
  levels: Level[];
  /** Shown on the title screen and as the level select's heading. */
  title: string;
  /** Separate save key, so preview stars never mix with campaign progress. */
  storeKey: string;
  /** Every level playable without unlocking (dev sets). */
  allUnlocked?: boolean;
  /** Chapters of 10 levels each, in order (REQ-072, DES-035); the level select groups by them. */
  chapters?: { name: string; theme: string }[];
  /** The set has gems (REQ-075, DES-037). */
  gems?: boolean;
}

export class Game {
  private store: Store;
  private levels: Level[];
  private set: LevelSet | undefined;
  private audio = new AudioFx();
  private stepper = new FixedStepper();
  private renderer: Renderer;
  private hud: Hud;
  private overlay = new Overlay();
  private toast = el('div', { class: 'toast' });
  private canvas = el('canvas');
  private world: World | null = null;
  private level: Level | null = null;
  private levelNo = 0;
  private aim: Aim | null = null;
  private resultTimer = 0;
  private lastT = 0;
  private fps: number | null;
  private frames: number[] = [];
  private nav: Nav;
  /** Number of points in the drawn aim preview (0 = none); read by e2e tests. */
  lastPreviewLength = 0;

  /** Midnight forced on or off by the URL (REQ-070), or null to use the level's own flag. */
  private midnightOverride: boolean | null = null;

  constructor(root: HTMLElement, set?: LevelSet) {
    this.set = set;
    this.levels = set?.levels ?? LEVELS;
    this.store = new Store(undefined, set?.storeKey);
    const params = new URLSearchParams(location.search);
    this.fps = params.has('fps') ? 0 : null;
    // `&midnight=1` (or `=0`) turns Midnight on (or off) for any level while testing (REQ-070).
    const mid = params.get('midnight');
    this.midnightOverride = mid === null ? null : mid !== '0';
    this.nav = {
      play: (n) => this.startLevel(n),
      levels: () => this.showLevels(),
      title: () => this.showTitle(),
      resume: () => this.resume(),
      retry: () => this.levelNo && this.startLevel(this.levelNo),
      // Sound on/off sits on the title and pause screens (DES-014); redraw whichever is showing.
      toggleMute: () => { this.toggleMute(); if (this.world && this.stepper.paused) pauseScreen(this.overlay, this.nav, this.store.muted); else this.showTitle(); },
    };
    this.hud = new Hud({
      pause: () => this.pause(),
      ff: () => this.cycleSpeed(),
      recall: () => this.world && recall(this.world),
    });
    this.audio.muted = this.store.muted;
    this.toast.hidden = true;
    const stage = el('div', { class: 'stage' }, this.canvas);
    root.append(el('div', { class: 'game' }, this.hud.root, stage, this.toast, this.overlay.root));
    this.renderer = new Renderer(this.canvas);
    const onResize = () => this.renderer.resize();
    window.addEventListener('resize', onResize);
    new ResizeObserver(onResize).observe(stage);
    onResize();
    root.addEventListener('pointerdown', () => this.audio.unlock(), { capture: true });

    attachAimInput(this.canvas, {
      canAim: () => !!this.world && !this.overlay.visible && !this.stepper.paused &&
        (this.world.phase === 'aiming' || canFireMutual(this.world)),
      origin: () => {
        const w = this.world!;
        return { x: w.phase === 'flying' ? mutualOrigin(w) : w.launcherX, y: LAUNCH_Y - BALL_R - 0.5 };
      },
      toSim: (cx, cy) => {
        const r = this.canvas.getBoundingClientRect();
        return { x: ((cx - r.left) * LOGICAL_W) / r.width, y: ((cy - r.top) * LOGICAL_H) / r.height };
      },
      // Starting to aim clears any message (REQ-041).
      onAim: (a) => { if (a) this.showToast(''); this.aim = a; },
      onRelease: (a) => this.release(a),
    });

    const lvlParam = params.get('level');
    // Dev levels can take a madness override, e.g. ?level=showcase&madness=mirrorSide (REQ-063).
    const madParam = params.get('madness');
    const madOverride = madParam ? madnessFromParam(madParam) : null;
    if (lvlParam && EXTRA_LEVELS[lvlParam]) {
      const L = EXTRA_LEVELS[lvlParam];
      this.startLevel(0, { ...L, ...(madOverride ? { madness: madOverride } : {}) });
    }
    else if (lvlParam && Number(lvlParam) >= 1 && Number(lvlParam) <= this.levels.length) this.startLevel(Number(lvlParam));
    else this.showTitle();
    requestAnimationFrame((t) => this.frame(t));
  }

  private showTitle(): void {
    this.world = null;
    titleScreen(this.overlay, this.nav, this.store.muted, this.set?.title);
  }
  private showLevels(): void {
    this.stepper.paused = false;
    levelSelect(this.overlay, this.nav, this.levels, (n) => !!this.set?.allUnlocked || unlockedAt(this.store, this.levels.map((L) => L.id), n), (n) => this.store.best(this.levels[n - 1].id), this.set?.title, this.set?.chapters,
      this.set?.gems ? {
        has: (n) => hasGem(this.levels[n - 1]), got: (n) => this.store.gem(this.levels[n - 1].id),
        collected: this.store.gemCount(this.levels.map((L) => L.id)), needed: GEMS_NEEDED,
        roguelike: () => comingSoon(this.overlay, this.nav),
      } : undefined);
  }

  startLevel(n: number, custom?: Level): void {
    const base = custom ?? this.levels[n - 1];
    if (!base) return;
    const L = this.midnightOverride === null ? base : { ...base, midnight: this.midnightOverride };
    this.levelNo = n;
    this.level = L;
    this.world = createWorld(L);
    this.renderer.setLevel(this.world);
    this.stepper.reset();
    this.stepper.paused = false;
    this.setSpeed(1);
    this.resultTimer = 0;
    this.overlay.hide();
    this.showToast(L.hint ?? '');
  }

  private showToast(s: string): void {
    this.toast.textContent = s;
    this.toast.hidden = !s;
  }

  private release(a: Aim): void {
    const w = this.world;
    if (!w || !a.dir) return;
    let ev: GameEvent[] = [];
    if (w.phase === 'aiming') ev = fire(w, a.dir);
    else if (canFireMutual(w)) ev = fireMutual(w, a.dir);
    this.showToast('');
    this.handle(ev);
  }

  private pause(): void {
    if (!this.world || this.world.phase === 'cleared' || this.world.phase === 'failed') return;
    this.stepper.paused = true;
    pauseScreen(this.overlay, this.nav, this.store.muted);
  }
  private resume(): void {
    this.stepper.paused = false;
    this.overlay.hide();
  }
  private cycleSpeed(): void {
    this.setSpeed(this.stepper.speed === 1 ? 2 : this.stepper.speed === 2 ? 4 : 1);
  }
  private setSpeed(s: 1 | 2 | 4): void {
    this.stepper.speed = s;
    this.hud.setSpeed(s);
  }
  private toggleMute(): void {
    this.store.muted = !this.store.muted;
    this.audio.muted = this.store.muted;
  }

  private handle(ev: GameEvent[]): void {
    if (!ev.length) return;
    playEffects(this.renderer, this.audio, ev);
    for (const e of ev) {
      if (e.type === 'gem' && this.levelNo > 0) this.store.collectGem(this.levels[this.levelNo - 1].id); // REQ-074
      if (e.type === 'madnessReady' && this.world) {
        const w = this.world;
        const i = Math.max(0, w.meters.findIndex((m) => m.type === e.kind || (m.source === 'myriad')));
        const rot = w.meters[i]?.source === 'myriad';
        // A Myriad meter has already moved on when Mutual is granted; otherwise it moves on when spent.
        const next = rot ? (e.kind === 'mutual' ? w.meters[i].type : MADNESS_ORDER[(MADNESS_ORDER.indexOf(e.kind) + 1) % MADNESS_ORDER.length]) : undefined;
        this.hud.madnessBurst(MADNESS_COLOR[e.kind], i);
        const ready = w.meters.filter((m) => m.ready).map((m) => m.type);
        this.showToast(ready.length > 1 ? combinedMadnessText(ready) : madnessText(e.kind, w.level.madness, next));
      }
    }
  }

  private frame(t: number): void {
    const dt = this.lastT ? (t - this.lastT) / 1000 : 0;
    this.lastT = t;
    if (this.fps !== null && dt > 0) {
      this.frames.push(dt);
      if (this.frames.length > 60) this.frames.shift();
      this.fps = this.frames.length / this.frames.reduce((a, b) => a + b, 0);
    }
    const w = this.world;
    if (w) {
      const wasFlying = w.phase === 'flying';
      const n = w.phase === 'flying' ? this.stepper.steps(dt) : 0;
      const ev: GameEvent[] = [];
      for (let i = 0; i < n && w.phase === 'flying'; i++) ev.push(...step(w));
      this.handle(ev);
      if (wasFlying && w.phase !== 'flying') {
        this.stepper.reset();
        this.setSpeed(1);
        this.aim = null;
      }
      if ((w.phase === 'cleared' || w.phase === 'failed') && !this.overlay.visible) {
        this.resultTimer += dt;
        if (this.resultTimer > 0.7) this.finish(w);
      }
      this.hud.set(this.levelNo, this.level!.name, w.shot, availableBalls(w),
        w.meters.map((m) => ({ fill: m.value / m.cap, ready: m.ready, color: MADNESS_COLOR[m.type] })), w.mutual.held);
      const sn = starShot(w);
      this.hud.stars.set(starFill(sn, w.level.stars), stars(sn, w.level.stars));
      this.hud.recallBtn.hidden = !(w.phase === 'flying' && w.canRecall);
      const mutual = canFireMutual(w);
      const preview = this.aim?.dir && (w.phase === 'aiming' || mutual)
        ? previewPath(mutual ? { ...w, launcherX: mutualOrigin(w) } : w, this.aim.dir)
        : null;
      this.lastPreviewLength = preview?.length ?? 0;
      // One faint line per twin volley the next shot will fire (Mirror, Top Mirror, Side Mirror).
      const twins = preview && this.aim?.dir ? twinAims(w, this.aim.dir) : [];
      const mirrorPreview = twins.length ? twins.map((t) => previewPath(w, t.dir, 2, 900, t.start)) : null;
      this.renderer.draw(w, {
        preview, mirrorPreview, aiming: this.aim !== null, cancel: this.aim !== null && !this.aim.dir, aimingMutual: mutual && this.aim !== null,
        mutualHeld: w.mutual.held, showFps: this.fps,
      }, dt);
    }
    requestAnimationFrame((tt) => this.frame(tt));
  }

  private finish(w: World): void {
    const cleared = w.phase === 'cleared';
    const s = stars(w.shotsUsed, w.level.stars);
    if (cleared && this.levelNo > 0) this.store.record(this.levels[this.levelNo - 1].id, s);
    resultScreen(this.overlay, this.nav, {
      cleared, levelNo: this.levelNo, shots: w.shotsUsed, stars: s, hasNext: this.levelNo > 0 && this.levelNo < this.levels.length,
      ...(hasGem(w.level) ? { gem: w.gemTaken ? 'taken' as const : 'missed' as const } : {}),
    });
  }
}

/** The level holds a gem (REQ-074) on either plane. */
export function hasGem(L: Level): boolean {
  return [...L.rows, ...(L.back ?? [])].some((row) => row.some((t) => t.t === 'block' && t.kind === 'gem'));
}
