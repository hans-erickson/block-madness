// Effects viewer (REQ-053, DES-022, DEC-020): plays one effect at a time, with its sound, on a
// small staged board. Opened only from the dev server started with `./run.sh fx` (VITE_FX=1);
// the production build leaves this module out.
import { canFireMutual, fireMutual, step } from '../sim/sim';
import { DT, type GameEvent, type World } from '../sim/types';
import { AudioFx } from './audio';
import { playEffects } from './fx';
import { SPEED_MIN_LOG2, VIEWER, speedAt, speedLabel, type Staged } from './fx-scripts';
import { MADNESS_COLOR, Renderer } from './render/renderer';
import { Hud, el } from './ui/screens';

const ICON = {
  prev: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
  replay: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
  // A dotted curve ending in a ball.
  paths: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="2 3" stroke-linecap="round" d="M3 21C5 11 12 7 16 7"/><circle cx="19" cy="7" r="3" fill="currentColor"/></svg>',
};

const SPEED_KEY = 'block-madness.fx-speed';

function iconButton(icon: string, tip: string, testId: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { class: 'fx-btn', title: tip, 'aria-label': tip, 'data-testid': testId });
  b.innerHTML = icon;
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
}

export class FxViewer {
  private renderer: Renderer;
  private audio = new AudioFx();
  private hud = new Hud({ pause() {}, ff() {}, recall() {}, mute() {} });
  private label = el('div', { class: 'fx-label', 'data-testid': 'fx-label' });
  private toast = el('div', { class: 'toast' });
  private index = 0;
  private staged: Staged | null = null;
  private simLeft = 0;
  private simT = 0;
  private acc = 0;
  private lastT = 0;
  /** Playback speed: the simulation, and every animation, run at this fraction of real time. */
  private speed = 1;
  private speedInput = el('input', {
    type: 'range', min: String(SPEED_MIN_LOG2), max: '0', step: '0.5', value: '0', class: 'fx-speed',
    title: 'Playback speed', 'aria-label': 'Playback speed', 'data-testid': 'fx-speed',
  }) as HTMLInputElement;
  /** Ball paths (off by default): one polyline per ball segment, split where a ball jumps (portals). */
  private showPaths = false;
  private traces = new Map<number, { x: number; y: number }[][]>();
  private pathsBtn = iconButton(ICON.paths, 'Show ball paths', 'fx-paths', () => this.togglePaths());
  private speedText = el('span', { class: 'fx-speed-text', 'data-testid': 'fx-speed-text' });

  constructor(root: HTMLElement) {
    const canvas = el('canvas');
    const stageBox = el('div', { class: 'stage' }, canvas);
    const bar = el('div', { class: 'fx-bar' },
      iconButton(ICON.prev, 'Previous effect', 'fx-prev', () => this.go(-1)),
      iconButton(ICON.replay, 'Replay effect', 'fx-replay', () => this.go(0)),
      iconButton(ICON.next, 'Next effect', 'fx-next', () => this.go(1)),
      this.pathsBtn,
      el('label', { class: 'fx-speed-box' }, this.speedInput, this.speedText));
    this.pathsBtn.setAttribute('aria-pressed', 'false');
    this.speedInput.addEventListener('input', () => this.setSpeed(Number(this.speedInput.value)));
    this.speedInput.addEventListener('pointerdown', (e) => e.stopPropagation());
    let saved = 0;
    try { saved = Number(localStorage.getItem(SPEED_KEY) ?? '0') || 0; } catch { /* storage unavailable */ }
    this.setSpeed(saved);
    this.hud.root.classList.add('fx-hud');
    this.toast.hidden = true;
    root.append(el('div', { class: 'game fx' }, this.label, this.hud.root, stageBox, this.toast, bar));
    this.renderer = new Renderer(canvas);
    const onResize = () => this.renderer.resize();
    window.addEventListener('resize', onResize);
    new ResizeObserver(onResize).observe(stageBox);
    onResize();
    // Browsers start audio only after a gesture: the first click unlocks it and replays.
    root.addEventListener('pointerdown', () => this.audio.unlock(), { capture: true });
    window.addEventListener('keydown', (e) => {
      if (e.target === this.speedInput) return; // the focused slider steps itself with the arrow keys
      if (e.key === 'ArrowLeft') this.go(-1);
      else if (e.key === 'ArrowRight') this.go(1);
      else if (e.key === ' ') { e.preventDefault(); this.go(0); }
      else if (e.key === 'p' || e.key === 'P') this.togglePaths();
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        this.setSpeed(Number(this.speedInput.value) + (e.key === 'ArrowUp' ? 0.5 : -0.5));
      }
      else return;
      this.audio.unlock();
    });
    this.go(0);
    requestAnimationFrame((t) => this.frame(t));
  }

  /** Set the playback speed from a slider position (log2 of the speed); it is kept across entries and reloads. */
  setSpeed(log2: number): void {
    const v = Math.min(0, Math.max(SPEED_MIN_LOG2, Math.round(log2 * 2) / 2));
    this.speedInput.value = String(v);
    this.speed = speedAt(v);
    this.speedText.textContent = speedLabel(this.speed);
    try { localStorage.setItem(SPEED_KEY, String(v)); } catch { /* storage unavailable */ }
  }

  /** Turn the ball-path traces on or off; the button shows the state (aria-pressed) and its tooltip says what a click does. */
  togglePaths(): void {
    this.showPaths = !this.showPaths;
    this.pathsBtn.setAttribute('aria-pressed', String(this.showPaths));
    const tip = this.showPaths ? 'Hide ball paths' : 'Show ball paths';
    this.pathsBtn.title = tip;
    this.pathsBtn.setAttribute('aria-label', tip);
  }

  /** Add each moving ball's position to its trace (recorded even while hidden, so toggling on shows the whole path). */
  private record(w: World): void {
    for (const b of w.balls) {
      if (b.state !== 'flying' && b.state !== 'falling') continue;
      let segs = this.traces.get(b.id);
      if (!segs) { segs = [[]]; this.traces.set(b.id, segs); }
      let seg = segs[segs.length - 1];
      const last = seg[seg.length - 1];
      if (last) {
        const dx = b.x - last.x, dy = b.y - last.y, d2 = dx * dx + dy * dy;
        if (d2 < 9) continue; // under 3 units: nothing new to draw
        if (d2 > 80 * 80) { seg = []; segs.push(seg); } // a portal jump starts a new segment
      }
      if (this.traceCount < 60000) { seg.push({ x: b.x, y: b.y }); this.traceCount++; }
    }
  }
  private traceCount = 0;

  /** Move by `d` entries (0 replays the current one) and play it from the start. */
  go(d: number): void {
    this.index = (this.index + d + VIEWER.length) % VIEWER.length;
    const entry = VIEWER[this.index];
    this.label.textContent = `${this.index + 1} / ${VIEWER.length} · ${entry.name}`;
    const s = entry.stage();
    this.staged = s;
    this.simLeft = s.simulate;
    this.simT = 0;
    this.acc = 0;
    this.traces.clear();
    this.traceCount = 0;
    this.renderer.setLevel(s.world);
    for (const b of this.hud.root.querySelectorAll('.mad-burst')) b.remove(); // leftovers from the previous entry
    this.showHud(s.world);
    this.toast.hidden = !s.madness;
    this.toast.textContent = s.madness?.text ?? '';
    this.play(s.events);
    if (s.madness) s.madness.kinds.forEach((k, i) => this.hud.madnessBurst(MADNESS_COLOR[k], i));
  }

  private play(ev: GameEvent[]): void {
    if (ev.length) playEffects(this.renderer, this.audio, ev);
  }

  private showHud(w: World): void {
    this.hud.set(0, 'Effects viewer', w.shot, w.volley,
      w.meters.map((m) => ({ fill: m.ready ? 1 : m.value / m.cap, ready: m.ready, color: MADNESS_COLOR[m.type] })), w.mutual.held);
  }

  private frame(t: number): void {
    // Slow motion scales game time; sounds still play at their normal pitch and length.
    const dt = (this.lastT ? Math.min(0.05, (t - this.lastT) / 1000) : 0) * this.speed;
    this.lastT = t;
    const s = this.staged;
    if (s) {
      const w = s.world;
      if (this.simLeft > 0 && w.phase === 'flying') {
        this.acc += dt;
        const ev: GameEvent[] = [];
        while (this.acc >= DT && this.simLeft > 0 && w.phase === 'flying') {
          ev.push(...step(w));
          this.record(w);
          this.acc -= DT;
          this.simLeft -= DT;
          this.simT += DT;
          if (s.mutualAt !== undefined && this.simT >= s.mutualAt && canFireMutual(w)) ev.push(...fireMutual(w, { x: 0.5, y: -0.866 }));
        }
        this.play(ev);
      }
      this.showHud(w);
      // CSS animations (the HUD's "MADNESS!" burst) follow the playback speed too.
      for (const an of document.getAnimations()) if (an.playbackRate !== this.speed) an.playbackRate = this.speed;
      this.renderer.draw(w, { preview: null, aiming: false, cancel: false, aimingMutual: false, mutualHeld: w.mutual.held, showFps: null,
        traces: this.showPaths ? [...this.traces.values()].flat() : undefined }, dt);
    }
    requestAnimationFrame((tt) => this.frame(tt));
  }
}
