// Effects viewer (REQ-053, DES-022, DEC-020): plays one effect at a time, with its sound, on a
// small staged board. Opened only from the dev server started with `./run.sh fx` (VITE_FX=1);
// the production build leaves this module out.
import { canFireMutual, fireMutual, step } from '../sim/sim';
import { DT, type GameEvent, type World } from '../sim/types';
import { AudioFx } from './audio';
import { playEffects } from './fx';
import { VIEWER, type Staged } from './fx-scripts';
import { MADNESS_COLOR, Renderer } from './render/renderer';
import { Hud, el } from './ui/screens';

const ICON = {
  prev: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
  replay: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M16 5h2v14h-2zM4 5v14l11-7z"/></svg>',
};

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

  constructor(root: HTMLElement) {
    const canvas = el('canvas');
    const stageBox = el('div', { class: 'stage' }, canvas);
    const bar = el('div', { class: 'fx-bar' },
      iconButton(ICON.prev, 'Previous effect', 'fx-prev', () => this.go(-1)),
      iconButton(ICON.replay, 'Replay effect', 'fx-replay', () => this.go(0)),
      iconButton(ICON.next, 'Next effect', 'fx-next', () => this.go(1)));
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
      if (e.key === 'ArrowLeft') this.go(-1);
      else if (e.key === 'ArrowRight') this.go(1);
      else if (e.key === ' ') { e.preventDefault(); this.go(0); }
      else return;
      this.audio.unlock();
    });
    this.go(0);
    requestAnimationFrame((t) => this.frame(t));
  }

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
    const dt = this.lastT ? Math.min(0.05, (t - this.lastT) / 1000) : 0;
    this.lastT = t;
    const s = this.staged;
    if (s) {
      const w = s.world;
      if (this.simLeft > 0 && w.phase === 'flying') {
        this.acc += dt;
        const ev: GameEvent[] = [];
        while (this.acc >= DT && this.simLeft > 0 && w.phase === 'flying') {
          ev.push(...step(w));
          this.acc -= DT;
          this.simLeft -= DT;
          this.simT += DT;
          if (s.mutualAt !== undefined && this.simT >= s.mutualAt && canFireMutual(w)) ev.push(...fireMutual(w, { x: 0.5, y: -0.866 }));
        }
        this.play(ev);
      }
      this.showHud(w);
      this.renderer.draw(w, { preview: null, aiming: false, cancel: false, aimingMutual: false, mutualHeld: w.mutual.held, showFps: null }, dt);
    }
    requestAnimationFrame((tt) => this.frame(tt));
  }
}
