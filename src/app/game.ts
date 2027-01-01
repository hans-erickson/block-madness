// Game controller: wires simulation, input, renderer, audio, HUD and screens.
import { EXTRA_LEVELS, LEVELS } from '../levels';
import { madnessFromParam } from '../sim/level';
import { canFireMutual, createWorld, fire, fireMutual, mutualOrigin, recall, step } from '../sim/sim';
import { previewPath } from '../sim/physics';
import { captureSnapshot, isSnapshot, restoreSnapshot, type Snapshot, type SnapshotInput } from '../sim/snapshot';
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
import { BONUS_COIN, MAD_BREAK, SLAG_BREAK, SPIDER_DOWN, clearMoney, finishBonus, gemMoney } from './money';
import { MADNESS_NAME, combinedMadnessText, madnessText } from './madness';
import { GEMS_NEEDED, Hud, Overlay, comingSoon, el, levelSelect, noteScreen, pauseScreen, snapshotScreen, resultScreen, titleScreen, WatchBar, watchRate, watchRateLabel, type Nav } from './ui/screens';
import type { SnapshotItem } from './snapshot-list';
import { DEV_TOOLS } from './devtools';
import { FrameMeter, PERF, codeVersion, device, sceneOf, sendReport } from './perf';
import type { ShotReport } from './perf-data';
import { Replay } from './replay';
import { hashWorld } from '../sim/hash';

/** A level set other than the campaign, e.g. the concept preview levels (REQ-064, DEC-031). */
export interface LevelSet {
  levels: Level[];
  /** The number each level goes by, when they don't count up from 1 (concept levels keep theirs when others are deleted, REQ-064). */
  numbers?: number[];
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
  /** Mad money earned in this attempt, and the madness breaks already paid for (REQ-082). */
  private earned = 0;
  private paidMadBreaks = 0;
  /** The clear bonus was paid (the results screen can show again after a pause or a note). */
  private paidClear = false;
  private lastT = 0;
  private fps: number | null;
  private frames: number[] = [];
  /** Frame times for the performance reports (REQ-150), and what the shot being timed began with. */
  private meter = PERF ? new FrameMeter() : null;
  private timed: Pick<ShotReport, 'set' | 'levelNo' | 'levelId' | 'levelName' | 'shot' | 'scene'> | null = null;
  private nav: Nav;
  /** Number of points in the drawn aim preview (0 = none); read by e2e tests. */
  lastPreviewLength = 0;

  /** Midnight forced on or off by the URL (REQ-070), or null to use the level's own flag. */
  private midnightOverride: boolean | null = null;
  /** Every input since the level started, stamped with its world step (REQ-078). */
  private inputs: SnapshotInput[] = [];
  /** The note box is open (REQ-080): game keys wait. */
  private noteOpen = false;
  /** A snapshot being watched (REQ-121, DES-068): the player can't aim, and nothing is paid or recorded. */
  private replay: Replay | null = null;
  /** The watching speed's slider stop, −7..7 (`watchRate`); negative plays backward. */
  private watchSpeed = 7;
  /** How the replay ended, once it has. */
  private watchEnd: string | null = null;
  private watchBar: WatchBar | null = null;

  constructor(root: HTMLElement, set?: LevelSet) {
    this.set = set;
    this.levels = set?.levels ?? LEVELS;
    this.store = new Store(undefined, set?.storeKey);
    const params = new URLSearchParams(location.search);
    this.fps = params.has('fps') ? 0 : null;
    if (PERF) void codeVersion(); // asked now, before the files can change
    // `&midnight=1` (or `=0`) turns Midnight on (or off) for any level while testing (REQ-070).
    const mid = params.get('midnight');
    this.midnightOverride = mid === null ? null : mid !== '0';
    this.nav = {
      play: (n) => this.startLevel(n),
      levels: () => this.showLevels(),
      title: () => this.showTitle(),
      resume: () => this.resume(),
      retry: () => this.levelNo && this.startLevel(this.levelNo),
      // Development tools (REQ-081): without them the screens show no snapshot or note buttons.
      ...(DEV_TOOLS ? { snapshot: () => void this.saveSnapshot(), note: () => this.openNote(), browse: () => void this.browseSnapshots() } : {}),
      // Sound on/off sits on the title and pause screens (DES-014); redraw whichever is showing.
      toggleMute: () => { this.toggleMute(); if (this.world && this.stepper.paused) pauseScreen(this.overlay, this.nav, this.store.muted); else this.showTitle(); },
    };
    this.hud = new Hud({
      pause: () => this.pause(),
      ff: () => this.cycleSpeed(),
      recall: () => {
        const w = this.world;
        if (w && w.phase === 'flying' && w.canRecall) { this.inputs.push({ t: w.time, kind: 'recall' }); recall(w); }
      },
    });
    this.audio.muted = this.store.muted;
    this.toast.hidden = true;
    const stage = el('div', { class: 'stage' }, this.canvas);
    if (DEV_TOOLS) this.watchBar = new WatchBar({
      playPause: () => this.watchPlayPause(),
      restart: () => this.watchSeek(1, false),
      prev: () => { const r = this.replay; if (r) this.watchSeek(Math.max(1, r.world.phase === 'aiming' && !r.done ? r.shot - 1 : r.shot)); },
      next: () => { const r = this.replay; if (r && !r.done) this.watchSeek(r.shot + 1); },
      speed: (v) => this.setWatchSpeed(v),
      takeOver: () => this.takeOver(),
      exit: () => { this.endReplay(); this.world = null; void this.browseSnapshots(); },
    });
    root.append(el('div', { class: 'game' }, this.hud.root, stage, ...(this.watchBar ? [this.watchBar.root] : []), this.toast, this.overlay.root));
    this.renderer = new Renderer(this.canvas);
    const onResize = () => this.renderer.resize();
    window.addEventListener('resize', onResize);
    new ResizeObserver(onResize).observe(stage);
    onResize();
    root.addEventListener('pointerdown', () => this.audio.unlock(), { capture: true });
    // S saves a snapshot of the game state (REQ-078) and N opens a note (REQ-080), in any phase;
    // never while typing in a text field, and only with the development tools on (REQ-081).
    if (DEV_TOOLS) window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !this.world || this.noteOpen) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return;
      if (this.replay && !this.overlay.visible && (e.code === 'Space' || e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
        e.preventDefault();
        const bar = this.watchBar!.root;
        (bar.querySelector(`[data-testid="${e.code === 'Space' ? 'watch-play' : e.code === 'ArrowLeft' ? 'watch-prev' : 'watch-next'}"]`) as HTMLButtonElement).click();
      }
      else if (e.code === 'KeyS') { e.preventDefault(); void this.saveSnapshot(); }
      else if (e.code === 'KeyN') { e.preventDefault(); this.openNote(); }
    });

    attachAimInput(this.canvas, {
      canAim: () => !!this.world && !this.replay && !this.overlay.visible && !this.stepper.paused &&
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
    const snapParam = DEV_TOOLS ? params.get('snapshot') : null;
    if (snapParam) void this.loadSnapshot(snapParam);
    else if (lvlParam && EXTRA_LEVELS[lvlParam]) {
      const L = EXTRA_LEVELS[lvlParam];
      this.startLevel(0, { ...L, ...(madOverride ? { madness: madOverride } : {}) });
    }
    else if (lvlParam && this.levels.some((_, i) => this.num(i + 1) === Number(lvlParam))) this.startLevel(this.levels.findIndex((_, i) => this.num(i + 1) === Number(lvlParam)) + 1);
    else this.showTitle();
    requestAnimationFrame((t) => this.frame(t));
  }

  /** The number shown for the set's nth level (REQ-064). */
  private num(n: number): number { return this.set?.numbers?.[n - 1] ?? n; }

  /** Send the timed shot's numbers, if it lasted long enough to say anything (REQ-150). */
  private reportShot(ended: boolean): void {
    const m = this.meter, about = this.timed;
    this.timed = null;
    if (!m || !about) return;
    const numbers = m.take();
    if (numbers.frames < 30) return;
    const created = new Date().toISOString(), dev = device(this.canvas);
    void codeVersion().then((code) => sendReport({ format: 'block-madness-perf', version: 1, created, code, device: dev, ...about, ended, ...numbers }));
  }

  private showTitle(): void {
    this.reportShot(false);
    this.endReplay();
    this.world = null;
    titleScreen(this.overlay, this.nav, this.store.muted, this.set?.title, this.store.money());
  }
  private showLevels(): void {
    this.reportShot(false);
    this.endReplay();
    this.stepper.paused = false;
    levelSelect(this.overlay, this.nav, this.levels, (n) => !!this.set?.allUnlocked || unlockedAt(this.store, this.levels.map((L) => L.id), n), (n) => this.store.best(this.levels[n - 1].id), this.set?.title, this.set?.chapters,
      this.set?.gems ? {
        has: (n) => hasGem(this.levels[n - 1]), got: (n) => this.store.gem(this.levels[n - 1].id),
        collected: this.store.gemCount(this.levels.map((L) => L.id)), needed: GEMS_NEEDED,
        roguelike: () => comingSoon(this.overlay, this.nav),
      } : undefined, this.store.money(), (n) => this.num(n));
  }

  startLevel(n: number, custom?: Level): void {
    const base0 = custom ?? this.levels[n - 1];
    if (!base0) return;
    // A gem collected before shows as a coin (REQ-074); a snapshot brings its own level.
    const base = !custom && n > 0 && this.store.gem(base0.id) ? { ...base0, coin: true } : base0;
    const L = this.midnightOverride === null ? base : { ...base, midnight: this.midnightOverride };
    this.reportShot(false);
    this.endReplay();
    this.levelNo = n;
    this.level = L;
    this.world = createWorld(L);
    this.inputs = [];
    this.renderer.setLevel(this.world);
    this.stepper.reset();
    this.stepper.paused = false;
    this.setSpeed(1);
    this.resultTimer = 0;
    this.earned = 0;
    this.paidMadBreaks = 0;
    this.paidClear = false;
    this.hud.stars.setBest(n > 0 ? this.store.best(L.id) ?? 0 : 0);
    this.overlay.hide();
    this.showToast(L.hint ?? '');
  }

  /** `top` keeps the message above the pause screen (snapshot messages, REQ-078). */
  private showToast(s: string, top = false): void {
    this.toast.textContent = s;
    this.toast.hidden = !s;
    this.toast.classList.toggle('top', top);
    this.toast.dataset.testid = 'toast';
  }

  private release(a: Aim): void {
    const w = this.world;
    if (!w || !a.dir) return;
    let ev: GameEvent[] = [];
    const dir = { x: a.dir.x, y: a.dir.y };
    if (this.meter && w.phase === 'aiming') {
      const L = this.levelNo > 0 ? this.levels[this.levelNo - 1] : null;
      this.timed = { set: this.set?.title ?? 'Campaign', levelNo: this.num(this.levelNo), levelId: L?.id ?? null, levelName: w.level.name, shot: w.shot, scene: sceneOf(w) };
    }
    if (w.phase === 'aiming') { this.inputs.push({ t: w.time, kind: 'fire', dir }); ev = fire(w, a.dir); }
    else if (canFireMutual(w)) { this.inputs.push({ t: w.time, kind: 'mutual', dir }); ev = fireMutual(w, a.dir); }
    this.showToast('');
    this.handle(ev);
  }

  /** The exact game state now (REQ-078). */
  private capture(): Snapshot | null {
    const w = this.world;
    if (!w) return null;
    const L = this.levelNo > 0 ? this.levels[this.levelNo - 1] : null;
    return captureSnapshot(w, this.replay ? this.replay.played() : this.inputs, { set: this.set?.title ?? 'Campaign', levelNo: this.num(this.levelNo), levelId: L?.id ?? null });
  }

  /** Save the exact game state (REQ-078): to snapshots/ through the dev server, else as a download. */
  async saveSnapshot(): Promise<string | null> {
    const snap = this.capture();
    if (!snap) return null;
    const r = await this.sendSnapshot(snap);
    this.showToast(r.saved ? `Snapshot saved: snapshots/${r.name}` : `Snapshot downloaded: ${r.name}`, true);
    return r.name;
  }

  /** Post a snapshot to the dev server (which also writes a note's .txt), or download it. */
  private async sendSnapshot(snap: Snapshot): Promise<{ name: string; saved: boolean }> {
    const body = JSON.stringify(snap, null, 1);
    try {
      const r = await fetch('__snapshot', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      if (r.ok) return { name: ((await r.json()) as { name: string }).name, saved: true };
    } catch { /* no dev server: download instead */ }
    const name = `snapshot-${snap.created.replace(/[:.]/g, '-')}.json`;
    const a = el('a', { href: URL.createObjectURL(new Blob([body], { type: 'application/json' })), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    return { name, saved: false };
  }

  /**
   * The play-test note box (REQ-080, DES-042): the snapshot is taken now, the game pauses, and Done
   * saves the note with it. Afterwards the pause screen shows, or the results if the level had ended.
   */
  openNote(): void {
    const w = this.world;
    const snap = this.capture();
    if (!w || !snap || this.noteOpen) return;
    this.noteOpen = true;
    this.aim = null;
    this.stepper.paused = true;
    const back = () => {
      this.noteOpen = false;
      if (w.phase === 'cleared' || w.phase === 'failed') this.resume();
      else pauseScreen(this.overlay, this.nav, this.store.muted);
    };
    const about = `${this.levelNo > 0 ? `${this.num(this.levelNo)}. ` : ''}${w.level.name} · shot ${w.shot} · ${w.phase}`;
    noteScreen(this.overlay, about, (text) => {
      if (!text.trim()) { back(); return; }
      back();
      void this.sendSnapshot({ ...snap, note: text }).then((r) => this.showToast(r.saved
        ? `Note saved: snapshots/${r.name.replace(/\.json$/, '.txt')} (with its snapshot)`
        : `Note downloaded inside ${r.name}`, true));
    }, back);
  }

  /** The pause screen's snapshot browser (REQ-119): list what the dev server holds, and load the one picked. */
  private async browseSnapshots(): Promise<void> {
    const back = () => (this.world ? pauseScreen(this.overlay, this.nav, this.store.muted) : this.showTitle());
    const pick = (name: string, how: 'watch' | 'resume') => { this.overlay.hide(); void (how === 'watch' ? this.watch(name) : this.loadSnapshot(name)); };
    snapshotScreen(this.overlay, null, pick, back);
    let items: SnapshotItem[] | string;
    try {
      const r = await fetch('__snapshot');
      const j = r.ok ? ((await r.json()) as { items?: SnapshotItem[] }) : null;
      items = j?.items ?? 'Snapshots can be listed only through the dev server (./run.sh).';
    } catch {
      items = 'Snapshots can be listed only through the dev server (./run.sh).';
    }
    if (this.overlay.root.querySelector('[data-testid="snap-list"]')) snapshotScreen(this.overlay, items, pick, back); // still open
  }

  /** `?snapshot=<name>` (dev server): rebuild a saved state and open it paused (REQ-078). */
  private async loadSnapshot(name: string): Promise<void> {
    const snap = await this.fetchSnapshot(name);
    if (!snap) return;
    const n = this.levels.findIndex((L) => L.id === snap.levelId) + 1;
    this.startLevel(n, snap.level);
    try {
      const { world, exact } = restoreSnapshot(snap);
      this.world = world;
      this.paidMadBreaks = world.madBreaks ?? 0;
      this.paidClear = world.phase === 'cleared';
      this.inputs = snap.inputs.map((i) => ({ ...i }));
      this.renderer.setLevel(world);
      this.pause();
      this.showToast(exact ? `Snapshot ${name}: shot ${world.shot}, step ${world.time}` : `Snapshot ${name} replayed, but the state differs (the game changed since)`, true);
    } catch (e) {
      this.showToast(`Can't replay snapshot ${name}: ${(e as Error).message}`, true);
    }
  }

  /** A saved snapshot from the dev server, or null (with a message on the title screen). */
  private async fetchSnapshot(name: string): Promise<Snapshot | null> {
    try {
      const r = await fetch(`__snapshot/${encodeURIComponent(name)}`);
      const j: unknown = r.ok ? await r.json() : null;
      if (!isSnapshot(j)) throw new Error(r.ok ? 'not a snapshot file' : `HTTP ${r.status}`);
      return j;
    } catch (e) {
      this.showTitle();
      this.showToast(`Can't load snapshot ${name}: ${(e as Error).message}`, true);
      return null;
    }
  }

  /** Watch a snapshot from the level's start (REQ-121, DES-068). */
  private async watch(name: string): Promise<void> {
    const snap = await this.fetchSnapshot(name);
    if (!snap) return;
    const n = this.levels.findIndex((L) => L.id === snap.levelId) + 1;
    this.startLevel(n, snap.level);
    this.showToast('');
    this.replay = new Replay(snap);
    this.watchEnd = null;
    this.useWorld(this.replay.world);
    this.watchBar!.root.hidden = false;
    this.setWatchSpeed(this.watchSpeed);
    this.updateWatchBar();
  }

  private useWorld(w: World): void {
    this.world = w;
    this.renderer.setLevel(w);
    this.stepper.reset();
    this.resultTimer = 0;
    this.aim = null;
  }

  private endReplay(): void {
    this.replay = null;
    if (this.watchBar) this.watchBar.root.hidden = true;
  }

  private watchPlayPause(): void {
    const r = this.replay;
    if (!r) return;
    const rate = watchRate(this.watchSpeed);
    if (this.stepper.paused && rate > 0 && r.done) { this.watchSeek(1, false); return; }
    if (this.stepper.paused && rate < 0 && r.pos === 0) return;
    this.stepper.paused = !this.stepper.paused;
    this.overlay.hide();
    this.updateWatchBar();
  }

  /** Jump to just before shot `k`; it waits there, paused, unless `pause` is false. */
  private watchSeek(k: number, pause = true): void {
    const r = this.replay;
    if (!r) return;
    r.seek(k);
    this.watchEnd = null;
    this.useWorld(r.world);
    this.stepper.paused = pause;
    this.overlay.hide();
    this.updateWatchBar();
  }

  private setWatchSpeed(v: number): void {
    this.watchSpeed = Math.min(7, Math.max(-7, Math.round(v)));
    this.watchBar?.setSpeed(this.watchSpeed, watchRateLabel(watchRate(this.watchSpeed)));
  }

  /** Play on from the replay's moment (REQ-121): the inputs so far are kept, the later ones dropped. */
  private takeOver(): void {
    const r = this.replay, w = this.world;
    if (!r || !w) return;
    this.inputs = r.played();
    this.paidMadBreaks = w.madBreaks ?? 0;
    this.paidClear = w.phase === 'cleared';
    this.earned = 0;
    this.endReplay();
    this.stepper.paused = false;
    this.overlay.hide();
    this.showToast(w.phase === 'aiming' ? `Your shot: shot ${w.shot}` : '');
  }

  private updateWatchBar(): void {
    const r = this.replay;
    if (!r || !this.watchBar) return;
    if (!r.done) this.watchEnd = null;
    else if (this.watchEnd === null) {
      this.watchEnd = r.diverged ? `Replay stopped: ${r.diverged}`
        : `End of the snapshot (shot ${r.snap.shot}, ${r.snap.phase})${hashWorld(r.world) === r.snap.hash ? '' : ', but the state differs: the game changed since'}`;
    }
    const status = this.watchEnd ?? `Watching · shot ${r.shot} of ${r.shots.length} · step ${r.world.time}`;
    this.watchBar.set(status, !this.stepper.paused, r.snap.note ?? '');
  }

  /** Opens in any phase (REQ-078): on a finished level the results screen waits until Resume. */
  private pause(): void {
    if (!this.world) return;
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
      if (e.type === 'gem' && this.levelNo > 0 && !this.replay) {
        // A gem is collected at once (REQ-074); a gem or a coin pays mad money at once (REQ-082).
        if (!e.coin) this.store.collectGem(this.levels[this.levelNo - 1].id);
        this.earn(gemMoney(e.hp));
      }
      if (e.type === 'bonusCoin') this.earn(BONUS_COIN);
      if (e.type === 'spiderFall' && e.pays) this.earn(SPIDER_DOWN);
      if (e.type === 'break' && e.slag) this.earn(SLAG_BREAK);
      if (e.type === 'allClear') this.earn(finishBonus(e)?.money ?? 0);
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
    const meter = this.meter, t0 = meter ? performance.now() : 0;
    const dt = this.lastT ? (t - this.lastT) / 1000 : 0;
    meter?.seen(dt * 1000);
    this.lastT = t;
    if (this.fps !== null && dt > 0) {
      this.frames.push(dt);
      if (this.frames.length > 60) this.frames.shift();
      this.fps = this.frames.length / this.frames.reduce((a, b) => a + b, 0);
    }
    let w = this.world;
    if (w) {
      const wasFlying = w.phase === 'flying';
      const r = this.replay;
      // Watching a snapshot (REQ-121): the replay feeds the recorded inputs, at the chosen speed.
      const rate = r ? watchRate(this.watchSpeed) : 1;
      const sdt = dt * Math.abs(rate);
      const ev: GameEvent[] = [];
      if (r) {
        const n = this.stepper.steps(sdt);
        if (rate > 0) {
          for (let i = 0; i < n && !r.done; i++) ev.push(...r.tick());
          if (r.done) this.stepper.paused = true;
        } else if (rate < 0) {
          // Backward (REQ-121): earlier states, rebuilt from kept copies; no effects play.
          for (let i = 0; i < n; i++) if (!r.back()) { this.stepper.paused = true; break; }
          if (r.world !== w) w = this.world = r.world;
        }
        this.updateWatchBar();
      } else {
        const n = w.phase === 'flying' ? this.stepper.steps(dt) : 0;
        for (let i = 0; i < n && w.phase === 'flying'; i++) ev.push(...step(w));
      }
      const t1 = meter ? performance.now() : 0, speed = this.stepper.speed, timing = !!meter && !!this.timed && wasFlying && !r && !this.stepper.paused;
      this.handle(ev);
      if (wasFlying && w.phase !== 'flying') {
        // Blocks broken in madness volleys are paid at the end of each shot (REQ-082).
        this.earn(((w.madBreaks ?? 0) - this.paidMadBreaks) * MAD_BREAK);
        this.paidMadBreaks = w.madBreaks ?? 0;
        this.stepper.reset();
        this.setSpeed(1);
        this.aim = null;
      }
      if (!r && (w.phase === 'cleared' || w.phase === 'failed') && !this.overlay.visible) {
        this.resultTimer += dt;
        if (this.resultTimer > 0.7) this.finish(w);
      }
      this.hud.set(this.num(this.levelNo), this.level!.name, w.shot, availableBalls(w),
        w.meters.map((m) => ({ fill: m.value / m.cap, ready: m.ready, color: MADNESS_COLOR[m.type], label: MADNESS_NAME[m.type] })), w.mutual.held);
      const sn = starShot(w);
      this.hud.stars.set(starFill(sn, w.level.stars), stars(sn, w.level.stars));
      this.hud.recallBtn.hidden = !(w.phase === 'flying' && w.canRecall);
      const mutual = canFireMutual(w);
      const aimDir = r ? r.aim : this.aim?.dir;
      const preview = aimDir && (w.phase === 'aiming' || (mutual && !r))
        ? previewPath(mutual && !r ? { ...w, launcherX: mutualOrigin(w) } : w, aimDir)
        : null;
      this.lastPreviewLength = preview?.length ?? 0;
      // One faint line per twin volley (Mirror, Top Mirror, Side Mirror).
      const twins = preview && aimDir ? twinAims(w, aimDir) : [];
      const cw = w; // narrowed, for the closure
      const mirrorPreview = twins.length ? twins.map((t) => ({ pts: previewPath(t.behind ? { ...cw, flipped: !cw.flipped } : cw, t.dir, 2, 900, t.start), behind: t.behind })) : null;
      const t2 = meter ? performance.now() : 0;
      this.renderer.draw(w, {
        preview, mirrorPreview, aiming: r ? !!preview : this.aim !== null, cancel: !r && this.aim !== null && !this.aim.dir, aimingMutual: !r && mutual && this.aim !== null,
        mutualHeld: w.mutual.held, showFps: this.fps,
      }, sdt);
      if (timing) {
        const t3 = performance.now();
        meter!.flying(dt * 1000, t1 - t0, t3 - t2, t3 - t0, speed, w.time, w.balls.length);
        if (w.phase !== 'flying') this.reportShot(true);
      }
    }
    requestAnimationFrame((tt) => this.frame(tt));
  }

  /** Mad money is saved as it is earned, so a failed attempt keeps it (REQ-082); only set levels pay. */
  private earn(n: number): void {
    if (n <= 0 || this.levelNo <= 0 || this.replay) return;
    this.earned += n;
    this.store.addMoney(n);
  }

  private finish(w: World): void {
    const cleared = w.phase === 'cleared';
    const s = stars(w.shotsUsed, w.level.stars);
    if (cleared && this.levelNo > 0) this.store.record(this.levels[this.levelNo - 1].id, s);
    if (cleared && !this.paidClear) { this.paidClear = true; this.earn(clearMoney(s)); }
    resultScreen(this.overlay, this.nav, {
      cleared, levelNo: this.levelNo, shots: w.shotsUsed, stars: s, hasNext: this.levelNo > 0 && this.levelNo < this.levels.length,
      earned: this.earned, best: this.levelNo > 0 ? this.store.best(this.levels[this.levelNo - 1].id) : undefined,
      gem: gemResult(w),
    });
  }
}

/** What the end screen says about the gem (REQ-074): a replay's coin is named only if it was broken. */
export function gemResult(w: World): 'gem' | 'missed' | 'coin' | undefined {
  if (!hasGem(w.level)) return undefined;
  if (w.level.coin) return w.gemTaken ? 'coin' : undefined;
  return w.gemTaken ? 'gem' : 'missed';
}

/** The level holds a gem (REQ-074) on either plane. */
export function hasGem(L: Level): boolean {
  return [...L.rows, ...(L.back ?? [])].some((row) => row.some((t) => t.t === 'block' && t.kind === 'gem'));
}
