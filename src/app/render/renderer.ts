// Canvas 2D renderer (DES-013). Reads world state; never mutates it.
import { HEX_R, HEX_W, centerX, centerY, rowLength } from '../../sim/hex';
import {
  ACCEL_R, ACCEL_MAX, BACK_SCALE, BALL_R, BUMPER_R, CELL, GATE_HALF, GATE_VEC, isAngled, ROTOR_SIDE, CELL_INSET, COLS, LAUNCH_Y, PICKUP_R, PORTAL_R, SPIDER_R, SPINNER_R, TUNNEL_R, VISIBLE_ROWS, W,
  cellX, cellY, channelColor, PLANE_CH,
  MIRROR_KINDS, SPARK_STEPS, type BirdKind, type FlockKind, type Block, type Cell, type Channel, type Door, type FuseLine, type Emag, type GameEvent, type LaserDir, type MadnessKind, type Paddle, type PlaneState, type Pole, type Well, type SpiderType, type World,
} from '../../sim/types';
import { portalCharges } from '../../sim/rules';
import { TIMER_STEPS, switchReady } from '../../sim/rules';
import { OUT_STEPS, SETTLE_STEPS, tornadoScale } from '../../sim/tornado';
import { HUB_R, PADDLE_R, SWING_TIME, paddleAngle, paddleLen } from '../../sim/paddles';
import { frontPlane } from '../../sim/world';
import { LIGHT, Midnight } from './midnight';
import { COIN_DARK, COIN_GOLD, COIN_INK, COIN_LIGHT, COIN_RIM, COIN_SPIRAL } from '../coin';
import { moneyText } from '../money';

/** A Giga ball's bright inner color, between white and the Mega color (REQ-058). */
const GIGA_CORE = '#ffe9c4';

export const LOGICAL_W = W;
export const LOGICAL_H = LAUNCH_Y;
/** The field's height and center: the back plane shrinks toward the center (REQ-067). */
const FIELD_H = VISIBLE_ROWS * CELL;
const FCX = W / 2, FCY = FIELD_H / 2;
/** Where a point on the back plane is drawn. */
export const projectBack = (x: number, y: number, s = BACK_SCALE) => ({ x: FCX + (x - FCX) * s, y: FCY + (y - FCY) * s });
/** Back-plane cache resolution relative to logical units (it is blurred anyway). */
const BACK_RES = 0.5;
/** Back plane look (REQ-067): dimmed to this opacity and blurred by this many logical units. */
const BACK_ALPHA = 0.5;
const BACK_BLUR = 5;
/** Spiders are small: the full blur would leave only a smudge. */
const BACK_SPIDER_BLUR = 2.5;
/** Room around the field for creatures that come from beyond its edges, when they are blurred. */
const BACK_MARGIN = 3 * CELL;
/** How strongly the back plane's fail line shows. */
const BACK_FAIL_ALPHA = 0.55;

interface Particle { x: number; y: number; vx: number; vy: number; life: number; color: string; size?: number; spin?: number }
interface Crack { x: number; y: number; life: number; seed: number }
interface Flash { kind: LaserDir; r: number; c: number; life: number; /** Hex levels: the beam's two ends. */ line?: [number, number, number, number] }
/** A channel's streak along its way out (REQ-104). */
interface Streak { x: number; y: number; a: number; life: number }
interface Blast { x: number; y: number; t: number }
interface Floater { text: string; x: number; y: number; t: number; life: number; color: string; size: number; pop: boolean; coin: boolean; back?: boolean }
interface Faller { x: number; y: number; vy: number; life: number; type: SpiderType;
  /** It fell on the plane that was behind. */
  back?: boolean }
interface Ring { x: number; y: number; t: number; life: number; color: string; r0: number; r1: number; width: number }
interface Strand { x: number; y: number; vx: number; vy: number; a: number; va: number; len: number; life: number }

/** Spider looks by type (REQ-017): colors, body proportions, leg length and thickness, size. */
const SPIDER_LOOK: Record<SpiderType, { leg: string; body: string; head: string; glow: string; bw: number; bh: number; legLen: number; legW: number; scale: number; mark: string | null }> = {
  small: { leg: '#a6f0ab', body: '#3fae55', head: '#62cf74', glow: '#7dff8a', bw: 0.5, bh: 0.72, legLen: 1.3, legW: 2.4, scale: 0.85, mark: null },
  standard: { leg: '#cbb8ee', body: '#8a6fc2', head: '#a58ad8', glow: '#c9b2ff', bw: 0.7, bh: 0.8, legLen: 1, legW: 3.5, scale: 1, mark: null },
  large: { leg: '#9b6bd6', body: '#4b1f7a', head: '#6a3aa0', glow: '#b07cff', bw: 0.85, bh: 0.95, legLen: 1.05, legW: 5.5, scale: 1.3, mark: '#f3d6ff' },
};

export interface Overlay {
  preview: { x: number; y: number }[] | null;
  /** Faint mirrored paths when the next shot has Mirror madness (REQ-002); one `behind` is on the back plane (REQ-063). */
  mirrorPreview?: { pts: { x: number; y: number }[]; behind: boolean }[] | null;
  aiming: boolean;
  cancel: boolean;
  /** Aiming the mutual reserve during flight (DES-010). */
  aimingMutual: boolean;
  /** An mutual reserve is held. */
  mutualHeld: boolean;
  showFps: number | null;
  /** Effects viewer only: the paths the balls have taken, as polylines (REQ-053). */
  traces?: { x: number; y: number }[][];
}

const PAL = {
  bg: '#0f1222',
  grid: 'rgba(255,255,255,0.035)',
  danger: 'rgba(255,70,90,0.10)',
  dangerLine: 'rgba(255,70,90,0.55)',
  text: '#ffffff',
  steel: '#7d8597',
  ball: '#f8f8ff',
  failLine: '#ff3b55',
  web: 'rgba(235,235,255,0.85)',
};

function blockColor(b: Block, maxHp: number): string {
  if (b.slag) return '#4a3530'; // melted steel (REQ-068)
  if (b.pole) return b.pole === 1 ? '#8e2436' : '#1f4f9c';
  switch (b.kind) {
    case 'steel': return PAL.steel;
    case 'bomb': return '#ff7a2f';
    case 'push': return '#4f6fa8';
    case 'fire': return '#ff4b3a';
    case 'ice': return '#7fd8ff';
    case 'heavy': return '#9a7b5c';
    case 'web': return '#3a3158';
    case 'mega': return '#d9822b';
    case 'flare': return '#c99a1e';
    case 'jar': return '#2f5a4a';
    case 'moon': return '#39456e';
    case 'gem': return '#123a33';
    case 'rotor': return `hsl(165, 60%, ${52 - Math.min(1, b.hp / Math.max(1, maxHp)) * 12}%)`;
    default: {
      const t = Math.min(1, b.hp / Math.max(1, maxHp));
      const hue = 200 + t * 130; // blue → magenta as HP rises
      const light = 58 - t * 10;
      if (b.kind === 'spread') return `hsl(135, 48%, ${24 - t * 8}%)`; // deep shade behind the vines' leaves
      const base = b.kind === 'harden' ? 40 : b.kind === 'chain' ? 50 : hue;
      return `hsl(${base}, ${b.kind === 'std' ? 75 : 60}%, ${light}%)`;
    }
  }
}

/** Hot steel (REQ-068): dull red through orange to yellow-white as t goes from 0 to 1. */
function heatColor(t: number, a: number): string {
  const k = Math.max(0, Math.min(1, t));
  const hue = 4 + 46 * k * k, light = 28 + 52 * k * k * k, sat = 100 - 20 * k * k * k;
  return `hsla(${hue}, ${sat}%, ${light}%, ${a})`;
}
/** A fixed pseudo-random number in [0, 1) for a block and an index, so each block's hot spots differ. */
const hash01 = (id: number, i: number): number => { const v = Math.sin(id * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); };

/** Scale factor: drawing sizes below were designed for 100-unit cells. */
const K = CELL / 100;
const px = (n: number) => n * K;

/** Madness type colors (DES-011), shared with the HUD. */
export const MADNESS_COLOR: Record<MadnessKind, string> = {
  mitosis: '#ff5fa2', mirror: '#3fd8ff', mega: '#ffa53a', meteor: '#a98bff', magma: '#ff4030', mutual: '#ffd23a',
  mirrorTop: '#7ff0ff', mirrorSide: '#3fffc0', mirrorBack: '#8f9dff', magnet: '#c8d2ff', moonlight: '#e4ecff',
};
/** Polarity colors (REQ-093); the + or − sign is always drawn too, so color is never the only cue. */
const POLE_COLOR = { 1: '#ff5468', [-1]: '#3f8cff' } as Record<Pole, string>;
/** Mirror-image twins of a Mirror volley (DES-013). */
const TWIN_COLOR = '#4f6bff';
/** A Meteor ball after its first second, when it no longer passes through blocks: cooled rock (DES-013). */
const SPENT_METEOR = '#8c8178';
type BallT = World['balls'][number];
/** The color a ball shows for one of its madness types (twins and spent Meteor balls differ). */
const madColor = (b: BallT, k: MadnessKind): string =>
  MIRROR_KINDS.includes(k) && b.twin ? TWIN_COLOR : k === 'meteor' && b.meteor <= 0 ? SPENT_METEOR : MADNESS_COLOR[k];
/** A ball's fill: element, else its first madness, else the Mutual volley's gold, else white (DEC-022). */
const colorOf = (b: BallT): string =>
  b.mutation ? ELEMENT_COLOR[b.mutation] : b.mad.length ? madColor(b, b.mad[0]) : b.mutual ? MADNESS_COLOR.mutual : PAL.ball;
const hotMeteor = (b: BallT) => b.meteor > 0 && b.mad.includes('meteor');
const ELEMENT_COLOR = { fire: '#ff6a2b', ice: '#8fe3ff', heavy: '#b9a48c' } as const;
/** The icon colors of steel fire, ice, and heavy blocks (REQ-126, REQ-133): dark enough to read on steel. */
const STEEL_ICON = { fire: '#d8281c', ice: '#1e78c8', heavy: '#2b241d' } as const;

const portalColor = (pair: string) => `hsl(${(pair.charCodeAt(0) * 47) % 360}, 85%, 62%)`;

/** Fireflies per jar, and how long a spotlight sweeps (s). */
const FIREFLIES = 9, SPOT_S = 5;
/** How long a beacon's beam takes to turn once (s, REQ-134). */
const BEACON_S = 6;
/** Wing beats a second on a ball a bird has thrown, and the homing steps over which its wings fade out (REQ-103). */
const WING_HZ = 9, WING_FADE = 48;
/** Rays across a beam, and its half-width as an angle (REQ-134). */
const BEAM_RAYS = 19, BEAM_HALF = Math.atan(0.26);
/** Whether a point at (u, v) in a cell (0..1, v down) is inside an angled block's triangle, whose right angle is at corner `slope`. */
const inSlope = (slope: number, u: number, v: number): boolean => ((slope & 1) ? 1 - u : u) + (slope < 2 ? 1 - v : v) <= 1;
/** A straight piece of one beam ray, with its distance from the lamp at each end. */
interface BeamSeg { x0: number; y0: number; x1: number; y1: number; d0: number; d1: number }
/** A firefly's blink, 0..1: mostly bright, now and then dimming nearly out. */
const fireflyGlow = (ph: number): number => { const v = Math.sin(ph * 2.3) * 0.5 + Math.sin(ph * 0.9 + 1.3) * 0.5; return 0.15 + 0.85 * Math.max(0, Math.min(1, 0.6 + v)); };

/** Feathers for each kind of bird (REQ-110); plain birds are blue. */
/** What `drawBird` needs of a bird on the board, or in a rescue flock (REQ-143). */
type DrawnBird = Pick<NonNullable<World['birds']>[number], 'id' | 'x' | 'y' | 'dir' | 'ball' | 'trip' | 'hunt'> & { kind?: BirdKind | 'starling' | 'gull' | 'bat' };
const PLUMAGE: Record<BirdKind | 'blue' | 'starling' | 'gull', { body: string; head: string; belly: string; far: string; near: string; beak: string; eye: string; mask?: string }> = {
  blue: { body: '#4fa3d9', head: '#4fa3d9', belly: '#e9f5ff', far: '#2f6f9f', near: '#79c2ee', beak: '#ffb13d', eye: '#101522' },
  hawk: { body: '#c9402c', head: '#b03222', belly: '#ffdcb8', far: '#842417', near: '#ee7050', beak: '#ffd23a', eye: '#ffe98a' },
  crow: { body: '#4a4f6b', head: '#4a4f6b', belly: '#5d6384', far: '#31354c', near: '#747ba0', beak: '#b9bfd6', eye: '#ffffff' },
  dove: { body: '#e6eaf4', head: '#f6f8ff', belly: '#ffffff', far: '#b4bdd2', near: '#ffffff', beak: '#f4a6a0', eye: '#101522' },
  shrike: { body: '#a9aeba', head: '#c3c8d2', belly: '#f3e2d2', far: '#4c515e', near: '#6c7282', beak: '#30343e', eye: '#ffffff', mask: '#14161c' },
  starling: { body: '#3d4a78', head: '#4a3f78', belly: '#6f86b8', far: '#29325a', near: '#5f7cc0', beak: '#f2c94c', eye: '#ffffff' },
  gull: { body: '#f4f7fc', head: '#ffffff', belly: '#ffffff', far: '#8d99ad', near: '#b4bfd1', beak: '#ffc02e', eye: '#101522' },
  magpie: { body: '#2f5fc4', head: '#3a3f58', belly: '#ffffff', far: '#262b40', near: '#f1f4fb', beak: '#8a90a6', eye: '#ffffff' },
};

/** A channel tile's frames: this many squared, over the 0.6 s its chevrons take to repeat. */
const LANE_COLS = 6;
/** The sides a fuse line can run on to, in the order of `fuseArms`' bits: up, down, left, right on the screen. */
const FUSE_SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;
/** Which sides of a fuse line cell have another one, as bits. Row numbers grow upward and screen y downward: the cell drawn above is row r + 1. */
const fuseArms = (grid: (Cell | null)[][], r: number, c: number): number =>
  FUSE_SIDES.reduce((m, [dx, dy], k) => m | (grid[r - dy]?.[c + dx]?.t === 'fuseLine' ? 1 << k : 0), 0);

/** Cold steel's pictures: how many grains there are, and the frames of the sheen between two places on its way over a block. */
const STEEL_GRAINS = 8, SHEEN_COLS = 8, SHEEN_FRAMES = SHEEN_COLS * SHEEN_COLS, SHEEN_FROM = -0.3, SHEEN_TO = 1.3;
/** How far the sheen is over a steel block at (x, y); outside SHEEN_FROM..SHEEN_TO it isn't on it. */
const sheenAt = (t: number, x: number, y: number) => ((t * 0.22 + (x * 0.7 + y) / (W * 2.2)) % 1.8) - 0.4;
/** A slope's solid corner, then the two ends of its diagonal. */
function slopeCorners(x: number, y: number, s: number, slope: number): [number, number][] {
  const at: [number, number][] = [[x, y + s], [x + s, y + s], [x, y], [x + s, y]];
  return [at[slope], at[slope ^ 1], at[slope ^ 2]];
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private scale = 1;
  private particles: Particle[] = [];
  /** The level's gem was collected before, so it is drawn as a coin (REQ-074). */
  private coin = false;
  private cracks: Crack[] = [];
  private flashes: Flash[] = [];
  private streaks: Streak[] = [];
  private fallers: Faller[] = [];
  private blasts: Blast[] = [];
  private floaters: Floater[] = [];
  /** The notices already shown on this level (REQ-117). */
  private noticed = new Set<string>();
  private rings: Ring[] = [];
  private strands: Strand[] = [];
  private charges = new Map<string, number>();
  /** Shown angle of each rotating block, easing toward its 45° step. */
  private turns = new Map<number, number>();
  private frameDt = 0;
  /** Pushed stacks sliding up (REQ-050): k goes 1 → 0 over 0.15 s. */
  private slides: { c: number; r0: number; r1: number; k: number }[] = [];
  private shake = 0;
  /** The sim step being drawn, for things that move on their own after an event (rubble). */
  private simTime = Infinity;
  private advanceT = 0; // 0..1 tween for row advance
  private time = 0;
  private maxHp = 1;
  /** Switch channels glowing after a flip (REQ-065): 1 → 0 over 0.6 s. */
  private pulses = new Map<string, number>();
  /** Plane flip animation (REQ-067): 1 → 0 over 0.35 s. */
  private flipT = 0;
  /** When "Overheat!" last showed, so steel melting together shows it once. */
  private overheatAt = -Infinity;
  /** Hot steel drawn this frame, for its halo and shimmer (REQ-068). */
  private hot: { x: number; y: number; s: number; h: number; id: number }[] = [];
  /** Drawing the back plane: no HP numbers and no danger outline. */
  private onBack = false;
  /** The back plane, drawn sharp and then blurred, redrawn only when it changes. */
  private backSharp: HTMLCanvasElement | null = null;
  private backBlur: HTMLCanvasElement | null = null;
  private backLive: HTMLCanvasElement[] | null = null;
  private backFail: HTMLCanvasElement | null = null;
  private backKey = '';
  /** Things drawn once and then copied (DES-013), by look: see `picture`. All are for the present scale. */
  private pics = new Map<string, HTMLCanvasElement>();
  /** For the benchmark only (REQ-151): draw everything that has a picture afresh in every frame; leave out the red line's glow; leave out the darkness. */
  fresh = false;
  noGlow = false;
  noDark = false;
  /** Midnight darkness and lights (REQ-070). */
  private midnight = new Midnight();

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not available');
    this.ctx = ctx;
  }

  /** Fit the canvas into its parent with a fixed aspect ratio and DPR-sharp backing store. */
  resize(): void {
    const parent = this.canvas.parentElement!;
    const pw = parent.clientWidth, ph = parent.clientHeight;
    const s = Math.min(pw / LOGICAL_W, ph / LOGICAL_H);
    const cssW = Math.floor(LOGICAL_W * s), cssH = Math.floor(LOGICAL_H * s);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = Math.floor(cssW * dpr);
    this.canvas.height = Math.floor(cssH * dpr);
    const scale = (cssW * dpr) / LOGICAL_W;
    if (scale !== this.scale) this.pics.clear();
    this.scale = scale;
  }

  /** The current frame as an image (the effects viewer's thumbnails). */
  canvasDataUrl(): string {
    return this.canvas.toDataURL('image/png');
  }

  /** CSS pixels per logical unit. */
  cssScale(): number {
    return this.canvas.clientWidth / LOGICAL_W;
  }

  setLevel(w: World): void {
    let m = 1;
    for (const row of w.grid) for (const c of row) if (c && c.t === 'block' && c.kind !== 'steel' && !c.steel) m = Math.max(m, c.hp, c.other?.hp ?? 0);
    this.maxHp = m;
    this.particles = [];
    this.flashes = [];
    this.streaks = [];
    this.fallers = [];
    this.blasts = [];
    this.floaters = [];
    this.noticed.clear();
    this.rings = [];
    this.strands = [];
    this.slides = [];
    this.shake = 0;
    this.advanceT = 0;
    this.midnight.reset(!this.noDark && (w.level.midnight ?? false));
    this.fireflies = [];
    this.spots.clear();
    this.coin = !!w.level.coin;
    this.prepare(w);
  }

  /** Make the pictures a level needs before its first shot, so that none is made while balls fly (REQ-038). */
  private prepare(w: World): void {
    if (this.fresh) return;
    const s = CELL - 2 * CELL_INSET;
    this.failGlow();
    for (const grid of [w.grid, ...(w.back ? [w.back.grid] : [])]) grid.forEach((row, r) => row.forEach((c, k) => {
      if (c?.t === 'channel') this.channelSheet(c.dir);
      else if (c?.t === 'fuseLine') this.fusePicture(fuseArms(grid, r, k));
      else if (c?.t === 'block') for (const b of [c, c.other]) if (b && (b.kind === 'steel' || b.steel)) { this.steelPicture(b.id % STEEL_GRAINS, b.slope, s); this.sheenSheet(b.slope, s); }
    }));
    for (const m of [...w.walls, ...(w.back?.walls ?? [])]) this.beamPicture(m.len * CELL - 2 * CELL_INSET, s);
    // A browser may put off drawing a picture until it is used. The next frame paints over this.
    this.ctx.save();
    for (const cv of this.pics.values()) this.ctx.drawImage(cv, 0, 0, 1, 1);
    this.ctx.restore();
  }

  /** The picture kept under `key`, or a new one, w × h logical units at `over` times the screen's sharpness, painted by `paint`. */
  private picture(key: string, w: number, h: number, over: number, paint: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
    const known = this.pics.get(key);
    if (known) return known;
    const cv = document.createElement('canvas'), k = this.scale * over;
    cv.width = Math.max(1, Math.ceil(w * k)); cv.height = Math.max(1, Math.ceil(h * k));
    this.into(cv, k, paint);
    this.pics.set(key, cv);
    return cv;
  }
  /** Copy a picture made by `picture` with its top left corner at (x, y). */
  private stamp(cv: HTMLCanvasElement, x: number, y: number, over: number): void {
    const k = this.scale * over;
    this.ctx.drawImage(cv, x, y, cv.width / k, cv.height / k);
  }

  /** The fail line with its glow, on the screen's own pixels: blurring it in every frame costs a graphics chip dearly. */
  private failGlow(): HTMLCanvasElement {
    const top = this.failTop();
    return this.picture('fail', W, 2 * CELL, 1, (g) => { g.translate(0, -top); this.drawFailLine(true); });
  }
  /** The top of that picture: a cell above the line, on a whole pixel. */
  private failTop(): number { return Math.floor((cellY(0) - CELL) * this.scale) / this.scale; }
  private drawFailLine(glow: boolean): void {
    const g = this.ctx;
    g.save();
    if (glow) { g.shadowColor = PAL.failLine; g.shadowBlur = px(24); }
    g.strokeStyle = PAL.failLine;
    g.lineWidth = px(7);
    g.beginPath(); g.moveTo(0, cellY(0)); g.lineTo(W, cellY(0)); g.stroke();
    g.restore();
  }

  // Effect primitives, called from the effect registry (DES-022, src/app/fx.ts).

  /** Particles bursting out of a point. */
  burst(x: number, y: number, color: string, n: number, seed: number, speed = 200): void {
    for (let i = 0; i < n && this.particles.length < 300; i++) {
      const a = (i / n) * Math.PI * 2 + (seed % 7);
      const sp = px(speed + ((seed * (i + 3)) % 200));
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5, color });
    }
  }
  /** The shape of the level being drawn: hex levels shift every other row (block-madness/hex-madness DES-005). */
  private shape: Pick<World, 'hexOdd'> = {};
  /** The center of cell (r, c). */
  /** The middle of a cell, or of the half of it whose solid corner is `slope` (REQ-141). */
  mid(r: number, c: number, slope?: number): { x: number; y: number } {
    const d = slope === undefined ? 0 : CELL * 0.19;
    return { x: centerX(this.shape, r, c) + (slope! & 1 ? d : -d), y: centerY(r) + (slope! < 2 ? d : -d) };
  }
  flashLine(kind: LaserDir, r: number, c: number): void {
    if (this.shape.hexOdd !== undefined) {
      // Across, or along a slanted line of hexagons.
      const { x, y } = this.mid(r, c), dx = kind === 'h' ? 1 : kind === 'ne' ? HEX_W / 2 : -HEX_W / 2, dy = kind === 'h' ? 0 : -CELL;
      const n = kind === 'h' ? W : 40; // far enough to cross the board
      this.flashes.push({ kind, r, c, life: 0.18, line: [x - n * dx, y - n * dy, x + n * dx, y + n * dy] });
      return;
    }
    this.flashes.push({ kind, r, c, life: 0.18 });
    // Midnight: the laser lights the line it cuts (REQ-070).
    for (let i = 0; i < (kind === 'h' ? COLS : VISIBLE_ROWS); i++) {
      const rr = kind === 'h' ? r : i, cc = kind === 'h' ? i : c;
      this.midnight.light(cellX(cc) + CELL / 2, cellY(rr) + CELL / 2, LIGHT.laser, 0.5, 0.9);
    }
  }
  /** A block was hit: in a midnight level it glows for a moment (REQ-070). */
  blockHit(id: number): void { this.midnight.blockHit(id); }
  moonHit(id: number): void { this.midnight.moonHit(id); }
  /** A ball takes moonlight from a moon block (REQ-106): a silver ring. */
  moonTouch(r: number, c: number): void {
    const { x, y } = this.mid(r, c);
    this.ring(x, y, 'rgba(214,226,255,0.85)', CELL * 0.3, CELL * 1.3, 0.5, px(6));
  }
  /** A flare block was hit (REQ-070): a golden ring, and in a midnight level a wide light, widest when it breaks. */
  flare(r: number, c: number, broke: boolean): void {
    const { x, y } = this.mid(r, c);
    this.ring(x, y, 'rgba(255,236,170,0.9)', CELL * 0.2, CELL * (broke ? 2.4 : 1.6), 0.45, px(8));
    if (broke) this.burst(x, y, '#ffe9a0', 16, r * 31 + c, 380);
    this.midnight.light(x, y, broke ? LIGHT.flareBreak : LIGHT.flare, broke ? 2.6 : 2.0, 1, 0.45);
  }
  /**
   * The gem breaks (REQ-074): a bright ring, green shards, "Gem!", and the mad money it pays (REQ-082).
   * A coin (a gem collected before) bursts gold and shows only the money.
   */
  gem(r: number, c: number, money = 0, coin = false): void {
    const { x, y } = this.mid(r, c);
    const [main, light] = coin ? [COIN_GOLD, '#fff0a8'] : ['#3ad19a', '#7dffcb'];
    this.ring(x, y, 'rgba(255,255,255,0.95)', 0, CELL * 0.9, 0.15, px(26));
    this.ring(x, y, main, CELL * 0.3, CELL * 2.6, 0.6, px(10));
    this.burst(x, y, light, 20, r * 29 + c, 400);
    this.burst(x, y, '#ffffff', 8, r * 13 + c, 260);
    this.midnight.light(x, y, LIGHT.flare, 1.6, 1, 0.3);
    const ty = Math.max(CELL * 1.5, Math.min(LOGICAL_H * 0.7, y - CELL * 1.2));
    const tx = Math.max(CELL * 3, Math.min(W - CELL * 3, x));
    const cash = money > 0 ? moneyText(money) : '';
    if (coin) this.floater(cash, tx, ty, COIN_GOLD, CELL * 1.5, true, 1.8, true);
    else {
      this.floater('Gem!', tx, ty, light, CELL * 1.5, true, 1.8);
      if (cash) this.floater(cash, tx, ty + CELL * 1.2, COIN_GOLD, CELL * 0.9, true, 1.8, true);
    }
  }
  /** A portal that rode off the bottom comes back in the top row (REQ-028). */
  portalArrive(c: number): void {
    const x = cellX(c) + CELL / 2, y = cellY(VISIBLE_ROWS - 1) + CELL / 2;
    this.ring(x, y, 'rgba(200,230,255,0.9)', CELL * 1.1, CELL * 0.3, 0.45, px(6));
  }
  /** A switch that takes its place in the bottom row (REQ-065), or a beacon that arrives at the top (REQ-134): an amber ring closing on it. */
  switchArrive(c: number, r = VISIBLE_ROWS - 1): void {
    const x = cellX(c) + CELL / 2, y = cellY(r) + CELL / 2;
    this.ring(x, y, 'rgba(255,205,110,0.9)', CELL * 1.1, CELL * 0.3, 0.45, px(6));
  }
  /** Rubble drops into a gate (REQ-091): dust and stones. */
  rubble(r: number, c: number): void {
    const { x, y } = this.mid(r, c);
    this.burst(x, y, '#8d8578', 16, r * 31 + c, 220);
    this.burst(x, y, '#5d564c', 8, r * 17 + c, 140);
    this.ring(x, y, 'rgba(170,160,145,0.6)', CELL * 0.3, CELL * 1.1, 0.4, px(14));
  }
  polarized(x: number, y: number, pole: Pole): void { this.ring(x, y, POLE_COLOR[pole], CELL * 0.1, CELL * 0.6, 0.3, px(8)); }
  /** Opposite poles meet (REQ-093): a small white-blue crackle. */
  spark(x: number, y: number): void {
    this.burst(x, y, '#ffffff', 8, Math.round(x + y), 340);
    this.burst(x, y, '#8fd0ff', 8, Math.round(x * 3 + y), 220);
    this.ring(x, y, 'rgba(220,240,255,0.95)', 0, CELL * 0.4, 0.14, px(12));
  }
  /** A + or − sign (REQ-093), drawn with bars so it stays sharp at any size. */
  private sign(x: number, y: number, pole: Pole, size: number, color: string): void {
    const g = this.ctx, t = size * 0.3;
    g.fillStyle = color;
    g.fillRect(x - size / 2, y - t / 2, size, t);
    if (pole === 1) g.fillRect(x - t / 2, y - size / 2, t, size);
  }
  /** A magnet (REQ-094): a colored disc with its sign and slow field rings. A swapping one is ringed in the other color too. */
  private drawMagnet(m: Well, cx: number, cy: number): void {
    const g = this.ctx, pole = m.pole!, col = POLE_COLOR[pole];
    if (m.off) g.globalAlpha = 0.3;
    for (let i = 0; i < (m.off ? 0 : 3); i++) {
      const f = (this.time * 0.35 + i / 3) % 1;
      g.strokeStyle = col; g.globalAlpha = 0.4 * Math.sin(f * Math.PI); g.lineWidth = px(4);
      g.setLineDash([px(14), px(10)]);
      g.beginPath(); g.arc(cx, cy, CELL * (0.5 + 0.2 * i), this.time * (i % 2 ? -0.5 : 0.5), this.time * (i % 2 ? -0.5 : 0.5) + Math.PI * 2); g.stroke();
    }
    g.setLineDash([]);
    g.globalAlpha = m.off ? 0.3 : 1;
    if (m.swap) { g.strokeStyle = POLE_COLOR[pole === 1 ? -1 : 1]; g.lineWidth = px(7); g.beginPath(); g.arc(cx, cy, CELL * 0.39, 0, Math.PI * 2); g.stroke(); }
    const grad = g.createRadialGradient(cx - CELL * 0.1, cy - CELL * 0.12, CELL * 0.03, cx, cy, CELL * 0.33);
    grad.addColorStop(0, '#ffffff'); grad.addColorStop(0.25, col); grad.addColorStop(1, pole === 1 ? '#7a1626' : '#143c86');
    g.fillStyle = grad;
    g.beginPath(); g.arc(cx, cy, CELL * 0.33, 0, Math.PI * 2); g.fill();
    this.sign(cx, cy, pole, CELL * 0.34, '#ffffff');
    g.globalAlpha = 1;
    if (m.ch) this.badge(cx, cy, m.ch);
  }
  /** An electromagnet (REQ-095): a steel horseshoe with copper coils, humming while it is on. */
  private drawEmag(m: Emag, x0: number, y0: number): void {
    const g = this.ctx, cx = x0 + CELL / 2, cy = y0 + CELL / 2, on = !m.off;
    g.fillStyle = '#262a3a';
    g.beginPath(); g.roundRect(x0 + CELL_INSET, y0 + CELL_INSET, CELL - 2 * CELL_INSET, CELL - 2 * CELL_INSET, px(8)); g.fill();
    g.lineCap = 'butt';
    g.strokeStyle = '#aab4c6'; g.lineWidth = px(17);
    g.beginPath(); g.moveTo(cx - px(22), cy + px(32)); g.lineTo(cx - px(22), cy - px(4)); g.arc(cx, cy - px(4), px(22), Math.PI, 0); g.lineTo(cx + px(22), cy + px(32)); g.stroke();
    g.strokeStyle = on ? '#ff9d3c' : '#7a5230'; g.lineWidth = px(5);
    g.beginPath();
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const y = cy - px(2) + i * px(8); g.moveTo(cx + s * px(22) - px(12), y); g.lineTo(cx + s * px(22) + px(12), y + px(3)); }
    g.stroke();
    if (on) {
      g.strokeStyle = `rgba(150,220,255,${0.45 + 0.35 * Math.sin(this.time * 18 + m.id)})`; g.lineWidth = px(4);
      g.beginPath();
      for (let i = 0; i <= 6; i++) g.lineTo(cx - px(20) + i * px(6.7), cy + px(36) + (i % 2 ? 1 : -1) * px(4) * Math.sin(this.time * 31 + i * 2));
      g.stroke();
    }
    if (m.ch) this.badge(cx, cy, m.ch);
  }
  /** Where each paddle is drawn: it eases to a swing that the sim finished at once, at the end of a shot. */
  private swings = new Map<number, number>();
  /** A paddle or trap door (REQ-097): a hinge, a tapered bar, and a faint arc to where it swings. */
  private drawPaddle(p: Paddle, dt: number, keys = 0): void {
    const g = this.ctx, x = cellX(p.col) + CELL / 2, y = cellY(p.row) + CELL / 2, L = paddleLen(p), col = channelColor(p.ch);
    const was = this.swings.get(p.id) ?? p.k, most = (dt / SWING_TIME) * 1.5;
    const k = was + Math.max(-most, Math.min(most, p.k - was));
    this.swings.set(p.id, k);
    const a = paddleAngle(p, k), rest = paddleAngle(p, 0), end = paddleAngle(p, 1), pulse = this.onBack ? 0 : this.pulses.get(p.ch) ?? 0; // the back plane's picture is kept, so nothing in it may fade
    g.save();
    g.translate(x, y);
    // The path of the tip, and a dashed outline at the other position.
    g.strokeStyle = col; g.lineCap = 'round'; g.lineWidth = px(4); g.globalAlpha = 0.28; g.setLineDash([px(4), px(14)]);
    g.beginPath(); g.arc(0, 0, L, Math.min(rest, end), Math.max(rest, end)); g.stroke();
    g.rotate(k < 0.5 ? end : rest); g.globalAlpha = 0.16; g.setLineDash([]);
    g.lineWidth = PADDLE_R * 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(L, 0); g.stroke();
    g.rotate(a - (k < 0.5 ? end : rest)); g.globalAlpha = 1;
    // The bar, exactly as wide as it collides: dark rim, steel, and a stripe in its switch's color.
    for (const [c, lw] of [['#1c2233', 2 * PADDLE_R], ['#b9c3d6', 2 * PADDLE_R - px(6)], ['#8a95ab', 2 * PADDLE_R - px(18)]] as const) {
      g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); g.moveTo(0, 0); g.lineTo(L, 0); g.stroke();
    }
    g.strokeStyle = col; g.lineWidth = px(8); g.beginPath(); g.moveTo(CELL * 0.55, 0); g.lineTo(L, 0); g.stroke();
    if (pulse > 0) { g.globalAlpha = pulse; g.strokeStyle = '#ffffff'; g.lineWidth = px(8); g.beginPath(); g.moveTo(CELL * 0.55, 0); g.lineTo(L, 0); g.stroke(); g.globalAlpha = 1; }
    g.restore();
    g.fillStyle = '#1c2233'; g.beginPath(); g.arc(x, y, HUB_R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#b9c3d6'; g.lineWidth = px(5); g.beginPath(); g.arc(x, y, HUB_R - px(3), 0, Math.PI * 2); g.stroke();
    this.chip(x, y, p.ch);
    if (keys > 0) {
      // The key blocks still locking it (REQ-088), counted on the bar.
      const d = L * 0.55, kx = x + Math.cos(a) * d, ky = y + Math.sin(a) * d;
      g.fillStyle = '#1c2233'; g.beginPath(); g.roundRect(kx - px(26), ky - px(18), px(52), px(36), px(18)); g.fill();
      g.strokeStyle = col; g.lineWidth = px(4); g.stroke();
      this.text(String(keys), kx, ky + px(1), px(24), '#ffffff');
    }
  }
  /** A bird (REQ-086), flapping, with the ball it carries in its feet. */
  /**
   * A bird and the legs holding its ball (the ball itself is drawn with the others). Caught in the tornado's
   * funnel, it tumbles round and round, and rights itself once the funnel has passed (drawing only).
   */
  /** Free fireflies (REQ-100), and how long each spotlight channel has been sweeping (REQ-101), in seconds. */
  private fireflies: { x: number; y: number; vx: number; vy: number; ph: number; plane: 0 | 1 }[] = [];
  private spots = new Map<string, number>();
  /** How brightly each spinner glows, 0..1 (REQ-108); it fades in half a second if the shot ends while it spins. */
  private spinGlow = new Map<number, number>();
  private stepSpinGlow(w: World, dt: number): void {
    const next = new Map<number, number>();
    for (const grid of [w.grid, w.back?.grid ?? []]) for (const row of grid) for (const cell of row) {
      if (cell?.t !== 'spinner') continue;
      const v = Math.max(cell.spin > 0 ? 0.25 + 0.75 * cell.spin : 0, (this.spinGlow.get(cell.id) ?? 0) - dt / 0.5);
      if (v > 0) next.set(cell.id, v);
    }
    this.spinGlow = next;
    this.midnight.spins = next;
  }
  /** Switch channels that are on, for the bulbs. */
  private lit = new Set<string>();
  private beams: { rays: BeamSeg[][]; k: number; max: number }[] = [];
  /** A spotlight under a steel block: a housing, and a lens in its channel's color, bright while it sweeps. */
  /** A light bulb under a steel block (REQ-105), glowing while its channel is on. */
  private drawBulb(ch: string, on: boolean, cx: number, y: number, s: number, q: (n: number) => number): void {
    const g = this.ctx, by = y + s * 0.58;
    g.fillStyle = '#2a2f3e';
    g.beginPath(); g.roundRect(cx - q(11), y + q(14), q(22), q(22), q(4)); g.fill();
    if (on) { g.fillStyle = 'rgba(255,226,140,0.45)'; g.beginPath(); g.arc(cx, by, q(40), 0, Math.PI * 2); g.fill(); }
    g.fillStyle = on ? '#fff3c4' : '#59627a';
    g.beginPath(); g.arc(cx, by, q(25), 0, Math.PI * 2); g.fill();
    g.strokeStyle = channelColor(ch); g.lineWidth = q(6); g.stroke();
  }
  /** A beacon (REQ-134): a round lamp on the steel, with a bright lens facing the way its beam points. */
  private drawBeacon(id: number, cx: number, cy: number, q: (n: number) => number): void {
    const g = this.ctx, a = this.beaconAngle(id);
    g.fillStyle = '#2a2f3e';
    g.beginPath(); g.arc(cx, cy, q(30), 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffe9a8';
    g.beginPath(); g.arc(cx, cy, q(14), 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff8e0';
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, q(28), a - 0.45, a + 0.45); g.closePath(); g.fill();
  }
  private drawLamp(ch: string, cx: number, y: number, s: number, q: (n: number) => number): void {
    const g = this.ctx, on = this.spots.has(ch);
    g.fillStyle = '#2a2f3e';
    g.beginPath(); g.roundRect(cx - q(16), y + s - q(26), q(32), q(20), q(6)); g.fill();
    g.fillStyle = on ? '#fff6d8' : channelColor(ch);
    g.beginPath(); g.ellipse(cx, y + s - q(8), q(12), q(5), 0, 0, Math.PI * 2); g.fill();
  }
  /** Each bird's tumble in the tornado: angle and turning speed (radians, radians a second). */
  private birdSpin = new Map<number, { a: number; v: number }>();
  /** How high each bird flies over the board, 0..1 (REQ-107): up while it carries a ball to a tunnel, so it clearly passes over steel. */
  private birdLift = new Map<number, number>();
  private drawBird(d: DrawnBird, owl: boolean, tw: World['tornado'], dt: number): void {
    const g = this.ctx, u = CELL / 48, t = this.time * (d.ball ? 16 : 11) * (owl ? 0.65 : 1) + d.id * 1.7, flap = Math.sin(t);
    const sp = this.birdSpin.get(d.id) ?? { a: 0, v: 0 };
    const dy = tw ? tw.y - d.y : 0, inFunnel = !!tw && tw.phase !== 'dive' && dy > -CELL * 1.7 && dy < CELL * 4.4 && Math.abs(tw.x - d.x) < CELL * (0.6 + 0.4 * Math.max(0, dy / CELL));
    if (inFunnel) sp.v = Math.min(22, sp.v + 60 * dt);
    else sp.v = Math.max(0, sp.v - 9 * dt);
    sp.a += sp.v * dt * (d.dir > 0 ? 1 : -1);
    if (!sp.v) { sp.a = ((sp.a % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; sp.a *= Math.exp(-8 * dt); } // settle upright
    this.birdSpin.set(d.id, sp);
    const up = d.trip === 'out' || d.hunt ? 1 : 0, was = this.birdLift.get(d.id) ?? 0;
    const lift = was + Math.max(-dt * 4, Math.min(dt * 4, up - was)), z = 1 + 0.3 * lift;
    this.birdLift.set(d.id, lift);
    if (lift > 0) {
      g.save(); g.fillStyle = `rgba(0,0,0,${0.45 * lift})`;
      g.beginPath(); g.ellipse(d.x + 12 * u * lift, d.y + 26 * u * lift, 17 * u, 8 * u, 0, 0, Math.PI * 2); g.fill(); g.restore();
    }
    g.save();
    g.translate(d.x, d.y + Math.sin(t * 0.5) * u * 1.5);
    if (d.ball) {
      const b = d.ball, by = d.ball.y - d.y;
      g.strokeStyle = d.kind === 'bat' ? '#b592dc' : '#e8a23a'; g.lineWidth = 2 * u;
      g.beginPath(); g.moveTo(-4 * u, 8 * u); g.lineTo(-3 * u, by - b.r * 0.5); g.moveTo(4 * u, 8 * u); g.lineTo(3 * u, by - b.r * 0.5); g.stroke();
    }
    if (sp.a) g.rotate(sp.a);
    g.scale(d.dir * z, z);
    if (owl && !d.kind) { this.drawOwl(flap, u); g.restore(); return; }
    if (d.kind === 'bat') { this.drawBat(flap, u); g.restore(); return; }
    const p = PLUMAGE[d.kind ?? 'blue'];
    const wing = (lift: number, color: string, x: number) => {
      g.fillStyle = color;
      g.beginPath(); g.moveTo(x - 7 * u, -1 * u); g.quadraticCurveTo(x - 8 * u, -lift * 16 * u, x - 15 * u, -lift * 24 * u);
      g.quadraticCurveTo(x + 4 * u, -lift * 18 * u, x + 8 * u, -1 * u); g.closePath(); g.fill();
    };
    wing(flap * 0.9 + 0.15, p.far, 3 * u); // the far wing
    g.fillStyle = p.body;
    g.beginPath(); g.moveTo(-12 * u, -1 * u); g.lineTo(-23 * u, -5 * u); g.lineTo(-21 * u, 4 * u); g.closePath(); g.fill(); // tail
    g.beginPath(); g.ellipse(0, 0, 14 * u, 8.5 * u, -0.08, 0, Math.PI * 2); g.fill();
    g.fillStyle = p.belly;
    g.beginPath(); g.ellipse(2 * u, 3.5 * u, 9 * u, 4.5 * u, -0.08, 0, Math.PI * 2); g.fill();
    g.fillStyle = p.head;
    g.beginPath(); g.arc(12 * u, -5 * u, 6.5 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = p.beak;
    g.beginPath(); g.moveTo(17.5 * u, -7 * u); g.lineTo(25 * u, -4 * u); g.lineTo(17.5 * u, -2 * u); g.closePath(); g.fill();
    if (p.mask) { g.fillStyle = p.mask; g.beginPath(); g.ellipse(13.5 * u, -6.2 * u, 5 * u, 2.3 * u, 0.1, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = p.eye;
    g.beginPath(); g.arc(14 * u, -6.5 * u, 1.6 * u, 0, Math.PI * 2); g.fill();
    wing(flap, p.near, 0);
    if (d.kind === 'gull') this.drawHair(d.id % 3, u);
    g.restore();
  }
  /** Seagulls wear their hair like an 80s band (REQ-143): swept up with a fringe over the face, spiked, or teased with a headband. */
  private drawHair(style: number, u: number): void {
    const g = this.ctx;
    /** Shapes from a start point and quadratic curves: control x, y, end x, y. */
    const lock = (color: string, x: number, y: number, ...q: [number, number, number, number][]) => {
      g.fillStyle = color; g.beginPath(); g.moveTo(x * u, y * u);
      for (const [a, b, c, e] of q) g.quadraticCurveTo(a * u, b * u, c * u, e * u);
      g.closePath(); g.fill();
    };
    if (style === 0) {
      lock('#d99a2b', 9, -3, [-4, -10, -10, -25], [2, -22, 13, -11]); // the wing at the back
      lock('#ffd35c', 5, -8, [0, -26, 10, -33], [11, -20, 19, -9]); // the one on top
      lock('#ffe9a0', 8, -11, [20, -19, 16.5, 4], [12, -3, 8, -9]); // and the long fringe
    } else if (style === 1) {
      const n = 7;
      for (let i = 0; i < n; i++) {
        const a = -2.75 + (i * 1.75) / (n - 1), c = Math.cos(a), s = Math.sin(a), len = i % 2 ? 19 : 24;
        g.fillStyle = i % 2 ? '#ff9be4' : '#ff3fb4';
        g.beginPath(); g.moveTo((12 + c * 4 - s * 3.4) * u, (-5 + s * 4 + c * 3.4) * u); g.lineTo((12 + c * len) * u, (-5 + s * len) * u); g.lineTo((12 + c * 4 + s * 3.4) * u, (-5 + s * 4 - c * 3.4) * u); g.closePath(); g.fill();
      }
    } else {
      for (const [x, y, r, color] of [[2, 2, 6, '#7a3f1d'], [0, -5, 7, '#7a3f1d'], [3, -13, 7.5, '#9c5526'], [11, -17, 7.5, '#9c5526'], [18, -13, 5, '#b96a33'], [7, -12, 6, '#b96a33']] as const) {
        g.fillStyle = color; g.beginPath(); g.arc(x * u, y * u, r * u, 0, Math.PI * 2); g.fill();
      }
      g.strokeStyle = '#27e0e6'; g.lineWidth = 2.6 * u;
      g.beginPath(); g.moveTo(5 * u, -8.5 * u); g.quadraticCurveTo(12 * u, -13 * u, 19 * u, -9 * u); g.stroke();
    }
  }
  /** Where a caged bird looks (REQ-111): a magpie at the switch it wants, a shrike at the nearest spider, others this way and that. */
  private gaze(w: World, d: NonNullable<World['birds']>[number]): { dir: 1 | -1; keen: boolean } {
    let x: number | null = null, best = Infinity;
    const see = (sx: number, sy: number) => { const q = (sx - d.x) ** 2 + (sy - d.y) ** 2; if (q < best) { best = q; x = sx; } };
    if (d.kind === 'shrike') for (const s of w.spiders) see(s.x, s.y);
    if (d.kind === 'magpie') w.grid.forEach((row, r) => row.forEach((c, i) => { if (c?.t === 'switch' && c.ch !== PLANE_CH && r < VISIBLE_ROWS) see(cellX(i) + CELL / 2, cellY(r) + CELL / 2); }));
    if (x !== null) return { dir: x >= d.x ? 1 : -1, keen: true };
    return { dir: Math.sin(this.time * 0.9 + d.id) > 0 ? 1 : -1, keen: false };
  }
  /** A bird on the floor of its cage, wings folded, hopping; a magpie or shrike hops harder at the sight of what it is after. */
  private drawPerched(d: NonNullable<World['birds']>[number], w: World, x: number, floor: number): void {
    const g = this.ctx, u = (CELL / 48) * 0.82, p = PLUMAGE[d.kind ?? 'blue'], { dir, keen } = this.gaze(w, d);
    const beat = this.time * (keen ? 7 : 3.5) + d.id * 1.3, hop = Math.max(0, Math.sin(beat)) * (keen ? 5 : 2) * u;
    g.save();
    g.translate(x, floor - 13 * u - hop);
    g.scale(dir, 1);
    g.strokeStyle = '#e8a23a'; g.lineWidth = 2 * u;
    g.beginPath(); g.moveTo(-3 * u, 7 * u); g.lineTo(-3 * u, 13 * u); g.moveTo(3 * u, 7 * u); g.lineTo(3 * u, 13 * u); g.stroke();
    g.fillStyle = p.far;
    g.beginPath(); g.moveTo(-8 * u, 0); g.lineTo(-20 * u, 7 * u); g.lineTo(-16 * u, 10 * u); g.lineTo(-5 * u, 6 * u); g.closePath(); g.fill(); // tail
    g.fillStyle = p.body;
    g.beginPath(); g.ellipse(0, 0, 12 * u, 9 * u, -0.35, 0, Math.PI * 2); g.fill();
    g.fillStyle = p.belly;
    g.beginPath(); g.ellipse(4 * u, 2.5 * u, 6.5 * u, 6 * u, -0.35, 0, Math.PI * 2); g.fill();
    g.fillStyle = p.near;
    g.beginPath(); g.ellipse(-4 * u, 0.5 * u - hop * 0.3, 9 * u, 4.6 * u, -0.5, 0, Math.PI * 2); g.fill(); // folded wing
    g.fillStyle = p.head;
    g.beginPath(); g.arc(8 * u, -9 * u, 6.5 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = p.beak;
    g.beginPath(); g.moveTo(13.5 * u, -11 * u); g.lineTo(20 * u, -8.2 * u); g.lineTo(13.5 * u, -6 * u); g.closePath(); g.fill();
    if (p.mask) { g.fillStyle = p.mask; g.beginPath(); g.ellipse(9.5 * u, -10.2 * u, 5 * u, 2.3 * u, 0.1, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = p.eye;
    g.beginPath(); g.arc(10 * u, -10.5 * u, 1.7 * u, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  /** A cage (REQ-111): bars in front of the bird, joined with a cage of the same channel beside it; once open, its door hangs aside. */
  private drawCage(w: World, r: number, c: number, cell: Door, x0: number, y0: number): void {
    const g = this.ctx, col = channelColor(cell.ch), a = CELL_INSET;
    const joined = (cc: number) => { const o = w.grid[r][cc]; return o?.t === 'door' && !!o.cage && o.ch === cell.ch; };
    const L = joined(c - 1), R = joined(c + 1);
    const l = x0 + (L ? 0 : a), rt = x0 + CELL - (R ? 0 : a), top = y0 + a, bot = y0 + CELL - a, h = px(10);
    g.save();
    g.fillStyle = cell.open ? 'rgba(20,24,38,0.25)' : 'rgba(20,24,38,0.75)';
    g.fillRect(l, top, rt - l, bot - top);
    for (const d of w.birds ?? []) if (d.cage === cell.id) this.drawPerched(d, w, x0 + CELL / 2, bot - h);
    g.globalAlpha = cell.open ? 0.35 : 1;
    g.lineCap = 'round';
    g.strokeStyle = '#c9d2e4'; g.lineWidth = px(4);
    g.beginPath();
    const n = 5;
    for (let i = L ? 1 : 0; i <= n; i++) {
      if (cell.open && i > 1 && i < n) continue; // the way out
      const x = L || R ? x0 + (CELL * i) / n : l + px(3) + ((rt - l - px(6)) * i) / n;
      const bx = Math.max(L ? -Infinity : l + px(2), Math.min(R ? Infinity : rt - px(2), x));
      g.moveTo(bx, top + h); g.lineTo(bx, bot - h);
    }
    g.stroke();
    g.fillStyle = '#5c667f'; g.fillRect(l, top, rt - l, h); g.fillRect(l, bot - h, rt - l, h);
    g.fillStyle = col; g.fillRect(l, top + px(2), rt - l, px(5)); g.fillRect(l, bot - px(7), rt - l, px(5));
    g.restore();
    if (!cell.open && !R) this.badge(x0 + CELL / 2, y0 + CELL / 2, cell.ch);
  }
  /** A bat (REQ-143): scalloped skin wings on long fingers, a small furry body, big ears, and bright eyes. */
  private drawBat(flap: number, u: number): void {
    const g = this.ctx, tip = -flap * 15 - 3;
    for (const s of [-1, 1]) {
      const X = (x: number) => s * x * u;
      g.fillStyle = '#6d4f8f'; g.strokeStyle = '#b592dc'; g.lineWidth = 1.4 * u; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(X(3), -4 * u);
      g.quadraticCurveTo(X(12), (tip * 0.6 - 9) * u, X(28), tip * u); // the leading edge
      g.quadraticCurveTo(X(23), (tip * 0.7 + 4) * u, X(20), (tip * 0.55 + 11) * u); // three scallops back to the body
      g.quadraticCurveTo(X(16), (tip * 0.45 + 4) * u, X(12), (tip * 0.25 + 11) * u);
      g.quadraticCurveTo(X(8), 4 * u, X(3), 7 * u);
      g.closePath(); g.fill(); g.stroke();
      g.lineWidth = u;
      g.beginPath(); g.moveTo(X(9), (tip * 0.4 - 6) * u); g.lineTo(X(20), (tip * 0.55 + 11) * u); g.moveTo(X(9), (tip * 0.4 - 6) * u); g.lineTo(X(12), (tip * 0.25 + 11) * u); g.stroke(); // fingers
      g.fillStyle = '#59407a'; // ears
      g.beginPath(); g.moveTo(X(1), -9 * u); g.lineTo(X(6), -18 * u); g.lineTo(X(7), -7 * u); g.closePath(); g.fill();
    }
    g.fillStyle = '#59407a';
    g.beginPath(); g.ellipse(0, 1 * u, 5 * u, 8.5 * u, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(0, -6.5 * u, 6.2 * u, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffe27a';
    for (const s of [-1, 1]) { g.beginPath(); g.arc(s * 2.6 * u, -7.2 * u, 1.6 * u, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#ffffff';
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 2.2 * u, -3.6 * u); g.lineTo(s * 0.8 * u, -3.6 * u); g.lineTo(s * 1.5 * u, -1.2 * u); g.closePath(); g.fill(); }
  }
  /** An owl: broad barred wings, ear tufts, and a round face turned to the player with big yellow eyes. */
  private drawOwl(flap: number, u: number): void {
    const g = this.ctx;
    const oval = (x: number, y: number, rx: number, ry: number, color: string) => { g.fillStyle = color; g.beginPath(); g.ellipse(x * u, y * u, rx * u, ry * u, 0, 0, Math.PI * 2); g.fill(); };
    for (const s of [-1, 1]) {
      const tip = -flap * 13 - 2;
      g.fillStyle = '#8a6238';
      g.beginPath(); g.moveTo(s * 5 * u, -4 * u);
      g.quadraticCurveTo(s * 17 * u, (tip - 7) * u, s * 29 * u, tip * u);
      g.quadraticCurveTo(s * 25 * u, (tip + 11) * u, s * 6 * u, 7 * u);
      g.closePath(); g.fill();
      g.strokeStyle = '#54381d'; g.lineWidth = 1.8 * u;
      for (const k of [0.45, 0.65, 0.85]) { // bars across the feathers
        g.beginPath(); g.moveTo(s * (5 + 24 * k) * u, (tip * k - 5 * (1 - k)) * u); g.lineTo(s * (4 + 22 * k) * u, (tip * k + 8 * (1 - k * 0.4)) * u); g.stroke();
      }
    }
    oval(0, 3, 9.5, 11, '#9c7144');
    oval(0, 6, 6.5, 7, '#e3c798');
    g.fillStyle = '#7a5530'; // ear tufts
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 3 * u, -14 * u); g.lineTo(s * 10.5 * u, -20 * u); g.lineTo(s * 10 * u, -9 * u); g.closePath(); g.fill(); }
    oval(0, -8, 11, 8.5, '#9c7144');
    for (const s of [-1, 1]) { oval(s * 4.6 + 0.8, -8, 5.2, 5.4, '#ecd6ad'); oval(s * 4.6 + 0.8, -8.4, 3.9, 3.9, '#ffd23a'); oval(s * 4.6 + 1.6, -8.4, 1.9, 2.1, '#14100a'); }
    g.fillStyle = '#e8923a';
    g.beginPath(); g.moveTo(-1.2 * u, -6.5 * u); g.lineTo(2.8 * u, -6.5 * u); g.lineTo(0.8 * u, -2 * u); g.closePath(); g.fill();
  }
  /** A firefly jar breaks (REQ-100): a glassy burst, and its fireflies fly off to wander the board for the rest of the level. */
  jarBreak(r: number, c: number, plane = this.midnight.plane): void {
    const { x, y } = this.mid(r, c);
    if (plane === this.midnight.plane) this.burst(x, y, 'rgba(200,240,225,0.9)', 12, r * 37 + c, 240);
    this.midnight.light(x, y, 2.5, 0.6, 0.9, 0.2, plane);
    for (let i = 0; i < FIREFLIES && this.fireflies.length < 60; i++) {
      const a = (i / FIREFLIES) * Math.PI * 2 + Math.random();
      this.fireflies.push({ x, y, vx: Math.cos(a) * CELL * 2.2, vy: Math.sin(a) * CELL * 2.2, ph: Math.random() * 7, plane });
    }
  }
  /** What happens on the board behind also lights it, if it is dark (REQ-105). */
  backLight(e: GameEvent): void {
    const p = this.midnight.plane ? 0 : 1;
    if (e.type === 'hit') this.midnight.blockHit(e.id);
    else if (e.type === 'moonlit') this.midnight.moonHit(e.id);
    else if (e.type === 'jar') this.jarBreak(e.r, e.c, p);
    else if (e.type === 'portalFlare') this.midnight.light(cellX(e.c) + CELL / 2, cellY(e.r) + CELL / 2, LIGHT.flareBreak, 4, 1, 0.45, p);
    else if (e.type === 'flare') this.midnight.light(cellX(e.c) + CELL / 2, cellY(e.r) + CELL / 2, e.broke ? LIGHT.flareBreak : LIGHT.flare, e.broke ? 2.6 : 2.0, 1, 0.45, p);
    else if (e.type === 'bomb') this.midnight.light(cellX(e.c) + CELL / 2, cellY(e.r) + CELL / 2, LIGHT.bomb, 0.9, 1, 0.6, p);
  }

  /** Fireflies wander, blink, and light the dark around them (REQ-100); spotlights sweep while their time lasts (REQ-101). */
  private stepLights(w: World, dt: number): void {
    const top = cellY(VISIBLE_ROWS - 1) + CELL * 0.3, bottom = cellY(0) + CELL * 0.7;
    for (const f of this.fireflies) {
      f.vx += (Math.random() - 0.5) * CELL * 9 * dt;
      f.vy += (Math.random() - 0.5) * CELL * 9 * dt;
      const v = Math.hypot(f.vx, f.vy), lim = Math.max(CELL * 0.7, Math.min(CELL * 1.6, v));
      if (v > 0) { f.vx *= lim / v; f.vy *= lim / v; }
      f.x += f.vx * dt; f.y += f.vy * dt;
      if (f.x < CELL * 0.3 || f.x > W - CELL * 0.3) { f.vx = -f.vx; f.x = Math.max(CELL * 0.3, Math.min(W - CELL * 0.3, f.x)); }
      if (f.y < top || f.y > bottom) { f.vy = -f.vy; f.y = Math.max(top, Math.min(bottom, f.y)); }
      f.ph += dt;
      this.midnight.glowAt(f.x, f.y, 1.4, 0.8 * fireflyGlow(f.ph), 0.2, f.plane);
    }
    this.beams = [];
    for (const [ch, t] of this.spots) {
      const n = t + dt;
      if (n >= SPOT_S) { this.spots.delete(ch); continue; }
      this.spots.set(ch, n);
      const k = Math.min(1, n / 0.3, (SPOT_S - n) / 0.8);
      for (const [grid, plane] of [[w.grid, 0], [w.back?.grid ?? [], 1]] as const) grid.forEach((row, r) => row.forEach((cell, c) => {
        if (cell?.t !== 'block' || cell.lamp !== ch || cell.bulb) return;
        // Straight down, sweeping 55° each way, until the beam meets something.
        this.castBeam(grid, plane, r, c, cellX(c) + CELL / 2, cellY(r) + CELL * 0.85, Math.PI / 2 + 0.96 * Math.sin((n / 2.6) * Math.PI * 2), k, 13);
      }));
    }
    // A beacon's beam turns all the time, once every BEACON_S seconds (REQ-134).
    for (const [grid, plane] of [[w.grid, 0], [w.back?.grid ?? [], 1]] as const) grid.forEach((row, r) => row.forEach((cell, c) => {
      if (cell?.t !== 'block' || !cell.beacon) return;
      this.castBeam(grid, plane, r, c, cellX(c) + CELL / 2, cellY(r) + CELL / 2, this.beaconAngle(cell.id), 1, 22);
    }));
  }

  /** A beacon's beam direction now: clockwise on screen, each beacon starting at its own angle (REQ-134). */
  private beaconAngle(id: number): number {
    return ((this.time / BEACON_S) * Math.PI * 2 + id * 2.4) % (Math.PI * 2);
  }

  /**
   * A beam from (x0, y0) at angle a, at most max cells long, lighting the dark along it. It is a fan of rays across its width, each ending
   * at the first thing it meets, so a block in part of the beam shades only that part (REQ-134).
   */
  private castBeam(grid: World['grid'], plane: 0 | 1, r: number, c: number, x0: number, y0: number, a: number, k: number, max: number): void {
    const bottom = cellY(0) + CELL, step = CELL / 8, base = CELL * 0.12;
    const rays: BeamSeg[][] = [];
    for (let i = 0; i < BEAM_RAYS; i++) {
      const t = (i / (BEAM_RAYS - 1)) * 2 - 1, ra = a + t * BEAM_HALF, dx = Math.cos(ra), dy = Math.sin(ra);
      // Each ray starts across the lamp's lens, so the beam has a little width where it leaves.
      const sx = x0 - Math.sin(a) * base * t, sy = y0 + Math.cos(a) * base * t;
      let d = 0, x = sx, y = sy;
      for (; d < CELL * max; d += step) {
        const nx = x + dx * step, ny = y + dy * step;
        const rr = Math.floor((bottom - ny) / CELL), cc = Math.floor(nx / CELL);
        if (nx < 0 || nx >= W || rr < 0 || rr >= grid.length) break;
        const hit = grid[rr][cc];
        if (hit && !(rr === r && cc === c) && !(hit.t === 'block' && hit.slope !== undefined && !hit.other && !inSlope(hit.slope, nx / CELL - cc, (ny - cellY(rr)) / CELL))) break;
        x = nx; y = ny;
      }
      rays.push([{ x0: sx, y0: sy, x1: x, y1: y, d0: 0, d1: d }]);
    }
    if (plane === this.midnight.plane) this.beams.push({ rays, k, max: CELL * max });
    // The dark is cut along the lit area, slice by slice, with soft glows where the rays land.
    for (let i = 0; i + 1 < rays.length; i++) for (let s = 0; s < Math.min(rays[i].length, rays[i + 1].length); s++) {
      const p = rays[i][s], q = rays[i + 1][s];
      this.midnight.glowPoly([p.x0, p.y0, p.x1, p.y1, q.x1, q.y1, q.x0, q.y0], 0.7 * k, plane);
    }
    for (let i = 0; i < rays.length; i += 3) for (const sg of rays[i]) {
      if (sg.d1 - sg.d0 < CELL * 0.5) continue;
      this.midnight.glowAt(sg.x1, sg.y1, 0.7, 0.8 * k, 0.12 * k, plane);
    }
  }

  /** The beams and the fireflies themselves, over the darkness. */
  private drawLights(): void {
    const g = this.ctx;
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const b of this.beams) {
      // Slice by slice between neighboring rays, fading with distance from the lamp.
      for (let i = 0; i + 1 < b.rays.length; i++) for (let s = 0; s < Math.min(b.rays[i].length, b.rays[i + 1].length); s++) {
        const p = b.rays[i][s], q = b.rays[i + 1][s];
        const mx0 = (p.x0 + q.x0) / 2, my0 = (p.y0 + q.y0) / 2, mx1 = (p.x1 + q.x1) / 2, my1 = (p.y1 + q.y1) / 2;
        if (Math.hypot(mx1 - mx0, my1 - my0) < 1) continue;
        const alpha = (d: number) => b.k * (0.5 - 0.38 * Math.min(1, d / b.max));
        const grad = g.createLinearGradient(mx0, my0, mx1, my1);
        grad.addColorStop(0, `rgba(255,250,225,${alpha(Math.min(p.d0, q.d0))})`); grad.addColorStop(1, `rgba(255,240,200,${alpha(Math.max(p.d1, q.d1))})`);
        g.fillStyle = grad;
        g.beginPath(); g.moveTo(p.x0, p.y0); g.lineTo(p.x1, p.y1); g.lineTo(q.x1, q.y1); g.lineTo(q.x0, q.y0); g.closePath(); g.fill();
      }
      // A soft spot where each third ray lands.
      for (let i = 0; i < b.rays.length; i += 3) for (const sg of b.rays[i]) {
        if (sg.d1 - sg.d0 < CELL * 0.5) continue;
        const rad = CELL * (0.35 + 0.5 * Math.min(1, sg.d1 / b.max));
        const spot = g.createRadialGradient(sg.x1, sg.y1, 0, sg.x1, sg.y1, rad);
        spot.addColorStop(0, `rgba(255,248,220,${0.22 * b.k})`); spot.addColorStop(1, 'rgba(255,248,220,0)');
        g.fillStyle = spot; g.beginPath(); g.arc(sg.x1, sg.y1, rad, 0, Math.PI * 2); g.fill();
      }
    }
    for (const f of this.fireflies) {
      if (f.plane !== this.midnight.plane) continue;
      const b = fireflyGlow(f.ph), r = px(16);
      const halo = g.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      halo.addColorStop(0, `rgba(225,255,120,${0.9 * b})`); halo.addColorStop(0.3, `rgba(190,255,90,${0.45 * b})`); halo.addColorStop(1, 'rgba(160,255,60,0)');
      g.fillStyle = halo; g.beginPath(); g.arc(f.x, f.y, r, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  /** A bonus coin is picked up (REQ-085): a small gold burst and the money it pays. */
  bonusCoin(r: number, c: number, money: number): void {
    const { x, y } = this.mid(r, c);
    this.ring(x, y, COIN_GOLD, CELL * 0.2, CELL * 1.2, 0.4, px(6));
    this.burst(x, y, '#fff0a8', 10, r * 29 + c, 260);
    this.floater(moneyText(money), Math.max(CELL * 1.5, Math.min(W - CELL * 1.5, x)), y - CELL * 0.8, COIN_GOLD, CELL * 0.9, true, 1.4, true);
  }
  /** A small amount of mad money (REQ-116), where it was earned. */
  smallCash(x: number, y: number, money: number): void {
    this.floater(moneyText(money), Math.max(CELL * 1.2, Math.min(W - CELL * 1.2, x)), y - CELL * 0.4, COIN_GOLD, CELL * 0.6, true, 1.2, true);
  }
  /** A clear in one shot, or with the Mutual volley (REQ-082): its bonus, under "Success!". */
  finishBonus(name: string, x: number, y: number, money: number): void {
    this.floater(name, x, y, '#cfe6ff', CELL * 0.62, true, 1.8);
    this.floater(moneyText(money), x, y + CELL * 0.95, COIN_GOLD, CELL * 0.9, true, 1.8, true);
  }
  /** A few words about something easy to miss (REQ-117): like Success!, but small, and once per level. */
  notice(text: string): void {
    if (this.noticed.has(text)) return;
    this.noticed.add(text);
    const busy = this.floaters.filter((f) => this.noticed.has(f.text)).length; // two at once go one under the other
    this.floater(text, W / 2, LOGICAL_H * 0.5 + busy * CELL * 0.8, '#cfe6ff', CELL * 0.62, true, 2);
  }
  /** One board of two is clear (REQ-067): smaller than Success!, and blurred on the board behind. */
  boardClear(board: 'A' | 'B', front: boolean): void {
    this.floater(`Board ${board} Cleared`, W / 2, LOGICAL_H * 0.42, '#a8ecc4', CELL * 0.85, true, 1.8);
    if (!front) this.floaters[this.floaters.length - 1].back = true;
  }

  floater(text: string, x: number, y: number, color: string, size: number, pop: boolean, life: number, coin = false): void {
    if (this.floaters.length < 80) this.floaters.push({ text, x, y, t: 0, life, color, size, pop, coin });
  }
  fall(x: number, y: number, type: SpiderType): void { this.fallers.push({ x, y, vy: 0, life: 1.2, type }); }
  advance(): void { this.advanceT = 1; }
  /** A spider falls on the back plane (REQ-144); what a ball earned shows sharp. */
  backFall(e: Extract<GameEvent, { type: 'spiderFall' }>, money: number): void {
    this.fallers.push({ x: e.x, y: e.y, vy: 0, life: 1.2, type: e.spider, back: true });
    if (e.pays) { const p = projectBack(e.x, e.y); this.smallCash(p.x, p.y, money); }
  }
  slide(c: number, r0: number, r1: number): void { this.slides.push({ c, r0, r1, k: 1 }); }
  ring(x: number, y: number, color: string, r0: number, r1: number, life: number, width: number): void {
    this.rings.push({ x, y, t: 0, life, color, r0, r1, width });
  }
  shakeFor(s: number): void { this.shake = Math.max(this.shake, s); }
  /** A switch flipped: its channel's targets glow (REQ-065). */
  switchPulse(ch: string): void { this.pulses.set(ch, 1); this.spots.set(ch, 0); }
  /** The planes trade places (REQ-067). */
  planeFlip(): void { this.flipT = 1; this.backKey = ''; }
  /** Steel melts (REQ-068): a hot flash, a ring, sparks flying up, molten drops falling, and "Overheat!". */
  melt(r: number, c: number): void {
    const { x, y } = this.mid(r, c);
    this.ring(x, y, 'rgba(255,240,200,0.95)', 0, CELL * 0.8, 0.15, px(24));
    this.ring(x, y, heatColor(0.7, 0.9), CELL * 0.3, CELL * 1.4, 0.45, px(8));
    this.burst(x, y, heatColor(1, 1), 14, r * 31 + c, 300);
    for (let i = 0; i < 10 && this.particles.length < 300; i++) {
      this.particles.push({ x: x + (i - 4.5) * px(8), y: y + CELL * 0.35, vx: (i - 4.5) * px(12), vy: px(60 + (i % 3) * 40), life: 0.7, color: heatColor(0.55 + (i % 4) * 0.1, 1) });
    }
    this.shakeFor(0.12);
    this.midnight.light(x, y, LIGHT.melt, 1.0, 1, 0.5);
    if (this.time - this.overheatAt < 1) return;
    this.overheatAt = this.time;
    const ty = Math.max(CELL * 1.5, Math.min(LOGICAL_H * 0.7, y - CELL * 1.2));
    this.floater('Overheat!', Math.max(CELL * 4, Math.min(W - CELL * 4, x)), ty, heatColor(0.8, 1), CELL * 1.5, true, 1.6);
  }
  /**
   * The tornado (REQ-079, DES-041): a dirty, smoky funnel of soft puffs in many grays (darker and browner
   * near the ground, paler at the top) swirling at different speeds, a few faint wind streaks, and
   * whirling debris; its held balls orbit at its waist, between the puffs behind and those in front.
   * Fades in as it arrives and out as it dissipates; on the plane behind it is paler and stays behind the
   * pieces in front. Passing through a tunnel, it shrinks to nothing and grows again (REQ-099).
   */
  private puffs: HTMLCanvasElement[] | null = null;
  private drawTornado(t: NonNullable<World['tornado']>, inFront: boolean): void {
    const g = this.ctx;
    const fade = t.phase === 'out' ? Math.max(0, 1 - t.t / OUT_STEPS) : t.phase === 'in' ? Math.min(1, t.t / 60) : 1;
    const a0 = fade * (inFront ? 1 : 0.6);
    const size = tornadoScale(t);
    if (a0 <= 0 || size < 0.02) return;
    if (!this.puffs) {
      // Soft round sprites: grays from soot to pale smoke, and two dust browns.
      this.puffs = ['52,52,56', '74,73,76', '98,97,98', '122,120,118', '148,146,142', '176,174,170', '204,202,198', '112,94,74', '138,118,92'].map((rgb) => {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const pg = c.getContext('2d')!;
        const grad = pg.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, `rgba(${rgb},0.9)`); grad.addColorStop(0.45, `rgba(${rgb},0.55)`); grad.addColorStop(1, `rgba(${rgb},0)`);
        pg.fillStyle = grad;
        pg.fillRect(0, 0, 64, 64);
        return c;
      });
    }
    const puffs = this.puffs;
    const rnd = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
    // The funnel: height f (0 = the tip at the bottom, 1 = the wide top); the tip sways.
    const H = CELL * 4.4, BOT = CELL * 1.7;
    const sway = (f: number) => Math.sin(t.spin * 0.35 + f * 2.6) * CELL * 0.35 * (1 - f) + Math.sin(t.spin * 0.13) * CELL * 0.1;
    const ring = (f: number) => {
      const rx = CELL * (0.18 + 1.45 * f * f + 0.3 * f);
      return { cx: t.x + sway(f), cy: t.y + BOT - f * H, rx, ry: rx * 0.3 };
    };
    g.save();
    if (size < 1) { g.translate(t.x, t.y); g.scale(size, size); g.translate(-t.x, -t.y); }
    // A dim, dirty core: darker at the bottom.
    const left: [number, number][] = [], right: [number, number][] = [];
    for (let k = 0; k <= 24; k++) { const r = ring(k / 24); left.push([r.cx - r.rx * 0.6, r.cy]); right.push([r.cx + r.rx * 0.6, r.cy]); }
    // Fades out toward the top, so the smoke, not a hard edge, shapes the funnel.
    const body = g.createLinearGradient(0, t.y + BOT, 0, t.y + BOT - H);
    body.addColorStop(0, `rgba(70,66,62,${0.3 * a0})`);
    body.addColorStop(0.55, `rgba(105,103,100,${0.13 * a0})`);
    body.addColorStop(0.9, 'rgba(140,140,142,0)');
    g.fillStyle = body;
    g.beginPath();
    for (const p of left) g.lineTo(...p);
    for (const p of [...right].reverse()) g.lineTo(...p);
    g.closePath();
    g.fill();
    // Smoke puffs: each one circles the funnel at its own height, speed, and distance.
    const N = 90;
    const puff = (k: number, front: boolean) => {
      const f = Math.min(1, (k * 0.618034) % 1 + (rnd(k) - 0.5) * 0.06);
      const ang = t.spin * (1.7 - 0.9 * f) * (0.8 + 0.4 * rnd(k + 1)) + rnd(k + 2) * 2 * Math.PI;
      if ((Math.sin(ang) > 0) !== front) return;
      const r = ring(Math.max(0, f)), out = 0.55 + 0.55 * rnd(k + 3);
      const x = r.cx + Math.cos(ang) * r.rx * out, y = r.cy + Math.sin(ang) * r.ry * out + (rnd(k + 4) - 0.5) * CELL * 0.25;
      const size = CELL * (0.45 + 1.0 * f) * (0.6 + 0.8 * rnd(k + 5));
      // Dirtier low down: the darkest grays and the browns near the ground, pale smoke up top.
      const dirt = rnd(k + 6) < 0.22 * (1 - f) ? 7 + (k % 2) : Math.min(6, Math.max(0, Math.round(f * 5 + (rnd(k + 7) - 0.5) * 3)));
      g.globalAlpha = (front ? 0.34 : 0.2) * a0 * (0.6 + 0.4 * rnd(k + 8));
      g.drawImage(puffs[dirt], x - size / 2, y - size * 0.4, size, size * 0.8);
    };
    for (let k = 0; k < N; k++) puff(k, false);
    // Held balls orbit at the waist, between the smoke behind and in front.
    g.globalAlpha = a0;
    for (const h of t.held) {
      // The balls' places already allow for the funnel's size.
      const x = t.x + (h.ball.x - t.x) / size, y = t.y + (h.ball.y - t.y) / size;
      g.fillStyle = colorOf(h.ball);
      g.beginPath(); g.arc(x, y, h.ball.r, 0, Math.PI * 2); g.fill();
    }
    for (let k = 0; k < N; k++) puff(k, true);
    // A few faint, uneven wind streaks sweeping around the front.
    g.lineCap = 'round';
    for (let k = 0; k < 7; k++) {
      const f = 0.1 + 0.85 * ((k * 0.618034) % 1), r = ring(f);
      const st = t.spin * (1.6 - 0.7 * f) + k * 1.7;
      const shade = 150 + Math.round(70 * rnd(k + 20));
      g.globalAlpha = 0.28 * a0;
      g.strokeStyle = `rgb(${shade},${shade - 2},${shade - 6})`;
      g.lineWidth = px(2 + 3 * rnd(k + 21)) * (0.6 + f);
      g.beginPath();
      g.ellipse(r.cx, r.cy, r.rx * 0.95, r.ry * 0.95, 0, st % (2 * Math.PI) * 0.2 + 0.2, st % (2 * Math.PI) * 0.2 + 0.2 + Math.PI * (0.35 + 0.3 * rnd(k + 22)));
      g.stroke();
    }
    // Debris: grit, bits of dirt and rubble whirling around it, brighter in front.
    for (let i = 0; i < 56; i++) {
      const f = (i * 0.618034 + 0.31) % 1, r = ring(f);
      const ang = t.spin * (2.1 - f) * (0.85 + 0.3 * rnd(i + 40)) + i * 2.4;
      const x = r.cx + Math.cos(ang) * r.rx * (0.9 + 0.35 * rnd(i + 41)), y = r.cy + Math.sin(ang) * r.ry * 1.1;
      const sz = px(2 + 7 * rnd(i + 42) * rnd(i + 43));
      const c = rnd(i + 44) < 0.35 ? `${120 + (i % 3) * 15},${100 + (i % 3) * 12},${78 + (i % 3) * 10}` : `${80 + (i % 6) * 25},${80 + (i % 6) * 25},${84 + (i % 6) * 24}`;
      g.globalAlpha = (Math.sin(ang) > 0 ? 0.9 : 0.35) * a0;
      g.fillStyle = `rgb(${c})`;
      g.save(); g.translate(x, y); g.rotate(ang * 1.7 + i); g.fillRect(-sz / 2, -sz / 2, sz, sz * (0.5 + rnd(i + 45))); g.restore();
    }
    g.restore();
  }
  /** The tornado arrives (REQ-079): its name floats in from the side it comes from. */
  tornadoIn(x: number, y: number): void {
    // Announced at the top center, out of the funnel's way; a flash of light where it comes in.
    this.floater('Tornado!', W / 2, CELL * 1.6, '#cfe0f5', CELL * 1.3, true, 1.6);
    this.midnight.light(Math.max(0, Math.min(W, x)), y, 3, 1.2, 0.8);
  }
  /** A rescue flock arrives (REQ-143). */
  rescueIn(kind: FlockKind): void {
    this.floater({ starlings: 'Starlings!', gulls: 'Seagulls!', bats: 'Bats!' }[kind], W / 2, CELL * 1.6, kind === 'gulls' ? '#ff7ad9' : '#cfe0f5', CELL * 1.1, true, 1.6);
  }
  /** The tornado flings its balls out (REQ-079): a burst of dust and a gust of light. */
  tornadoRelease(x: number, y: number): void {
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2, sp = px(180 + (i % 5) * 70);
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6, life: 0.6, color: i % 3 ? '#c8d4e6' : '#8c7d6e' });
    }
    this.midnight.light(x, y, 3.5, 0.8, 1);
    this.shakeFor(0.08);
  }
  /** A trapped ball gave up and drops home (REQ-079): a quiet word where it was. */
  freed(x: number, y: number): void {
    this.floater('Stuck', Math.max(CELL * 2, Math.min(W - CELL * 2, x)), Math.max(CELL, y - CELL * 0.6), '#9fb4d0', CELL * 0.7, false, 1.2);
  }
  /** A ball changed plane through a tunnel at (x, y) (REQ-067). */
  tunnelRing(x: number, y: number, to: 0 | 1): void {
    const p = projectBack(x, y);
    this.ring(x, y, '#e8f4ff', 4, CELL * 0.6, 0.35, px(4));
    this.ring(p.x, p.y, to ? '#e8f4ff' : 'rgba(232,244,255,0.5)', 4, CELL * 0.5, 0.35, px(3));
  }
  /** A block broke on the back plane (split planes, REQ-067). */
  backBurst(r: number, c: number): void {
    const p = projectBack(cellX(c) + CELL / 2, cellY(r) + CELL / 2);
    this.burst(p.x, p.y, 'rgba(190,170,255,0.8)', 6, r * 31 + c, 140);
  }

  /** Web break (REQ-019): flash, ring, strands flying apart, sparks. */
  webBurst(r: number, c: number, type: SpiderType): void {
    const { x, y } = this.mid(r, c);
    const big = type === 'large' ? 1.35 : 1;
    this.midnight.light(x, y, LIGHT.web * big, 0.5, 0.8);
    this.ring(x, y, 'rgba(255,255,255,0.95)', 0, CELL * 0.7 * big, 0.12, px(30));
    this.ring(x, y, SPIDER_LOOK[type].glow, CELL * 0.3, CELL * 1.6 * big, 0.5, px(8));
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + i * 0.37;
      const sp = px(260 + ((i * 53) % 220));
      this.strands.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, a, va: (i % 2 ? 1 : -1) * (4 + (i % 3)), len: px(26 + (i % 4) * 8) * big, life: 0.6 });
    }
    this.burst(x, y, '#ffffff', 12, r * 31 + c, 320);
  }

  /** A shrike tears a web (REQ-112): a few strands fly off. */
  webTear(r: number, c: number): void {
    const { x, y } = this.mid(r, c);
    this.ring(x, y, 'rgba(255,255,255,0.9)', CELL * 0.15, CELL * 0.8, 0.22, px(8));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + r + c * 0.7, sp = px(190 + ((i * 53) % 120));
      this.strands.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, a, va: i % 2 ? 5 : -5, len: px(22 + (i % 3) * 8), life: 0.45 });
    }
  }
  /** A cage opens (REQ-111): a ring in its channel's color, and feathers. */
  uncage(x: number, y: number, ch: string): void {
    this.ring(x, y, channelColor(ch), CELL * 0.4, CELL * 1.5, 0.45, px(9));
    this.burst(x, y, '#ffffff', 12, Math.round(x + y), 240);
    this.midnight.light(x, y, LIGHT.web, 0.5, 0.8);
  }

  /** Overload (REQ-052): white flash, shock ring, "Overload!" in the MADNESS! style. */
  overloadBurst(r: number, c: number, pair: string): void {
    const { x, y } = this.mid(r, c);
    this.ring(x, y, 'rgba(255,255,255,0.95)', 0, CELL * 1.4, 0.15, px(50));
    this.ring(x, y, portalColor(pair), CELL * 0.4, CELL * 4, 0.6, px(16));
    this.ring(x, y, '#fff27a', CELL * 0.2, CELL * 3, 0.45, px(8));
    this.shakeFor(0.3);
    this.midnight.light(x, y, LIGHT.overload, 1.0, 1, 0.3);
    this.burst(x, y, portalColor(pair), 24, r * 17 + c, 420);
    const ty = Math.max(CELL * 1.5, Math.min(LOGICAL_H * 0.7, y - CELL * 1.2));
    this.floater('Overload!', Math.max(CELL * 4, Math.min(W - CELL * 4, x)), ty, '#fff27a', CELL * 1.5, true, 1.6);
  }

  /** A channel sends a ball its way (REQ-104): a short streak along the way out. */
  channelKick(r: number, c: number, dir: number): void {
    this.streaks.push({ x: cellX(c) + CELL / 2, y: cellY(r) + CELL / 2, a: (dir * Math.PI) / 4, life: 0.3 });
  }

  /** An accelerator bumper kicks a ball: a hot ring, brighter for a faster ball (REQ-056). */
  accelKick(x: number, y: number, speed: number): void {
    const t = (speed - 1) / (ACCEL_MAX - 1);
    this.ring(x, y, `hsl(${30 - 20 * t}, 100%, ${60 + 25 * t}%)`, ACCEL_R, ACCEL_R + CELL * (0.5 + 0.6 * t), 0.3, px(8));
    this.burst(x, y, '#ffb347', 5 + Math.round(5 * t), Math.round(x + y), 260);
  }

  /** A spider takes a hit and curls up (REQ-017): a white flash ring and a few sparks. */
  spiderHit(x: number, y: number): void {
    this.ring(x, y, 'rgba(255,255,255,0.95)', SPIDER_R * 0.6, SPIDER_R * 2.6, 0.25, px(7));
    this.burst(x, y, '#e6dcff', 6, Math.round(x * 3 + y), 220);
  }

  /** A ball grows into a Mega ball at a mega block, or a Mega ball into a Giga ball (REQ-058). */
  growRing(x: number, y: number, giga = false): void {
    this.ring(x, y, MADNESS_COLOR.mega, BALL_R, BALL_R * (giga ? 7 : 4), giga ? 0.5 : 0.35, px(giga ? 12 : 8));
    if (giga) {
      this.ring(x, y, 'rgba(255,255,255,0.9)', BALL_R * 2, BALL_R * 5, 0.3, px(6));
      this.burst(x, y, '#ffd08a', 12, Math.round(x + y), 320);
      this.shake = Math.max(this.shake, 0.08);
    }
  }

  /** A frozen block breaks and shatters (REQ-030): a cold flash and a spray of ice shards. */
  shatter(r: number, c: number): void {
    const { x, y } = this.mid(r, c);
    this.ring(x, y, 'rgba(220,245,255,0.95)', CELL * 0.2, CELL * 1.1, 0.22, px(6));
    const colors = ['#ffffff', '#dff6ff', '#9be3ff', '#bfeeff'];
    for (let i = 0; i < 16 && this.particles.length < 300; i++) {
      const a = (i / 16) * Math.PI * 2 + ((r * 7 + c) % 5) * 0.3;
      const sp = px(320 + ((i * 131 + r * 17 + c) % 380));
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - px(120), life: 0.45 + (i % 3) * 0.08, color: colors[i % 4], size: 4 + (i % 3) * 2, spin: (i % 2 ? 1 : -1) * (6 + (i % 4)) });
    }
  }

  /** Steam (REQ-030): fire meets an ice block, or ice a fire block; a soft white puff rises, nothing cracks. */
  steam(r: number, c: number): void {
    const { x, y } = this.mid(r, c);
    const seed = r * 31 + c * 7;
    const colors = ['#f4f8ff', '#e6edf5', '#d3dde8', '#ffffff'];
    for (let i = 0; i < 12 && this.particles.length < 300; i++) {
      const ox = (((seed + i * 37) % 9) - 4) * px(4);
      this.particles.push({ x: x + ox, y: y - CELL * 0.2, vx: ox * 0.8, vy: -px(70 + ((seed * (i + 5)) % 110)), life: 0.7 + (i % 4) * 0.12, color: colors[i % 4], size: 9 + (i % 3) * 4, spin: (i % 2 ? 1 : -1) * 1.5 });
    }
  }

  /** Thermal shock (REQ-030): fire meets ice; the block cracks in a hot flash and lets off a puff of steam. */
  thermalShock(r: number, c: number): void {
    const { x, y } = this.mid(r, c);
    const seed = r * 29 + c * 11;
    this.cracks.push({ x, y, life: 0.7, seed });
    this.ring(x, y, 'rgba(255,190,120,0.9)', CELL * 0.15, CELL * 0.9, 0.18, px(7));
    this.ring(x, y, 'rgba(235,245,255,0.8)', CELL * 0.3, CELL * 1.3, 0.35, px(4));
    const colors = ['#f4f8ff', '#dfe8f2', '#c9d6e4', '#ffffff'];
    for (let i = 0; i < 14 && this.particles.length < 300; i++) {
      const ox = (((seed + i * 41) % 11) - 5) * px(5);
      this.particles.push({ x: x + ox, y, vx: ox * 1.5, vy: -px(140 + ((seed * (i + 3)) % 180)), life: 0.6 + (i % 4) * 0.1, color: colors[i % 4], size: 10 + (i % 3) * 4, spin: (i % 2 ? 1 : -1) * 2 });
    }
    this.shake = Math.max(this.shake, 0.06);
  }

  /** A heavy ball smashes through a block (REQ-030): cracks, and chunks of rubble falling away. */
  crumble(r: number, c: number, broke: boolean): void {
    const { x, y } = this.mid(r, c);
    const seed = r * 31 + c * 7;
    if (!broke) this.cracks.push({ x, y, life: 0.6, seed });
    const colors = ['#8a7b6a', '#6b5f53', '#a89886', '#4f463e'];
    const n = broke ? 12 : 7;
    for (let i = 0; i < n && this.particles.length < 300; i++) {
      const ox = (((seed + i * 37) % 9) - 4) * px(4);
      this.particles.push({ x: x + ox, y: y + px(6), vx: ox * 4, vy: -px(60 + ((seed * (i + 1)) % 160)), life: 0.55 + (i % 3) * 0.1, color: colors[i % 4], size: 8 + ((seed + i) % 3) * 3, spin: (i % 2 ? 1 : -1) * 3 });
    }
    this.shake = Math.max(this.shake, broke ? 0.1 : 0.05);
  }

  /** An overloaded portal implodes and is gone (REQ-052). */
  portalVanish(r: number, c: number, pair: string): void {
    const { x, y } = this.mid(r, c);
    this.ring(x, y, portalColor(pair), CELL * 1.3, 0, 0.35, px(10));
    this.ring(x, y, 'rgba(255,255,255,0.9)', CELL * 0.8, 0, 0.25, px(6));
  }

  /** Bomb explosion: flash, two shock-wave rings, debris and sparks, screen shake (DES-013). */
  explode(x: number, y: number): void {
    this.blasts.push({ x, y, t: 0 });
    this.midnight.light(x, y, LIGHT.bomb, 0.9, 1, 0.6);
    this.shake = Math.max(this.shake, 0.25);
    const colors = ['#ffdd57', '#ff9a3c', '#ff5a2b', '#9aa0aa', '#ffffff'];
    for (let i = 0; i < 30 && this.particles.length < 300; i++) {
      const a = (i / 30) * Math.PI * 2 + (i % 3) * 0.4;
      const sp = px(300 + ((i * 97) % 700));
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - px(200), life: 0.5 + (i % 5) * 0.1, color: colors[i % colors.length] });
    }
  }

  draw(w: World, ov: Overlay, dt: number): void {
    this.time += dt;
    const g = this.ctx;
    // Clear the whole backing store: its height is rounded on its own, so it can be a pixel or two taller
    // than LOGICAL_H × scale, and the launcher's tip would otherwise leave marks in that strip.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = PAL.bg;
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    // Screen shake after explosions.
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const m = px(14) * (this.shake / 0.25);
      g.translate(Math.sin(this.time * 91) * m, Math.cos(this.time * 77) * m);
    }

    // Grid.
    g.strokeStyle = PAL.grid;
    g.lineWidth = 1;
    g.beginPath();
    this.shape = w;
    if (w.hexOdd === undefined) {
      for (let c = 1; c < COLS; c++) { g.moveTo(c * CELL, 0); g.lineTo(c * CELL, cellY(0)); }
      for (let r = 0; r < VISIBLE_ROWS; r++) { g.moveTo(0, r * CELL); g.lineTo(W, r * CELL); }
    } else {
      // A faint honeycomb that comes down with the rows: each cell draws its three upper sides.
      const h = HEX_W / 2, dy = -CELL * this.advanceT * this.advanceT;
      for (let r = 1; r < VISIBLE_ROWS + 1; r++) for (let c = 0; c < rowLength(w, r); c++) {
        const x = centerX(w, r, c), y = centerY(r) + dy;
        g.moveTo(x - h, y + HEX_R / 2); g.lineTo(x - h, y - HEX_R / 2); g.lineTo(x, y - HEX_R); g.lineTo(x + h, y - HEX_R / 2);
      }
    }
    g.stroke();
    // The bottom row is out of bounds; the fail line is its top edge (REQ-009): the only limit drawn.
    g.fillStyle = PAL.danger;
    g.fillRect(0, cellY(0), W, CELL);
    if (this.fresh || this.noGlow) this.drawFailLine(!this.noGlow);
    else this.stamp(this.failGlow(), 0, this.failTop(), 1);

    // Row-advance tween: draw the grid shifted up and ease down.
    this.advanceT = Math.max(0, this.advanceT - dt / 0.2);
    const off = -CELL * this.advanceT * this.advanceT;
    for (const [ch, v] of this.pulses) { const n = v - dt / 0.6; if (n <= 0) this.pulses.delete(ch); else this.pulses.set(ch, n); }
    // Two planes (REQ-067): the back one first, smaller, dimmed, and blurred; during a flip both ease
    // between their sizes.
    this.flipT = Math.max(0, this.flipT - dt / 0.35);
    const k = this.flipT * this.flipT;
    // The plane in front is drawn sharp (REQ-067): plane 1 while the plane switch has flipped them.
    const front = frontPlane(w);
    const owls = w.level.owls === true || !!w.level.midnight; // dark levels have owls (REQ-086)
    const back: PlaneState | undefined = w.back && (w.flipped ? { grid: w.grid, walls: w.walls, spiders: w.spiders, webs: w.webs, paddles: w.paddles } : w.back);
    const wv: World = w.back && w.flipped ? { ...w, grid: w.back.grid, walls: w.back.walls, spiders: w.back.spiders, webs: w.back.webs, paddles: w.back.paddles } : w;
    this.midnight.plane = front;
    this.lit = new Set(Object.keys(w.channels ?? {}).filter((ch) => w.channels![ch]));
    this.stepLights(w, dt);
    this.stepSpinGlow(w, dt);
    // Only one board of two dark (REQ-105): is it the one behind?
    const darkBehind = this.midnight.on && this.midnight.only !== null && this.midnight.only !== front;
    // A rescue flock flies over the steel, so high up (REQ-143); on two boards each bird is on one.
    const flockOn = (p: 0 | 1): DrawnBird[] => (w.flock?.birds ?? []).filter((d) => !w.back || (d.plane ?? 0) === p)
      .map((d) => ({ ...d, hunt: 1, kind: ({ starlings: 'starling', gulls: 'gull', bats: 'bat' } as const)[w.flock!.kind] }));
    if (back) {
      g.save();
      g.translate(0, off);
      this.drawBack(wv, back, BACK_SCALE + (1 - BACK_SCALE) * k, BACK_ALPHA + (1 - BACK_ALPHA) * k);
      // Spiders and birds move all the time, so they aren't in the cached picture; they are blurred each frame (REQ-144).
      if (back.spiders.length) this.withBackBlur(BACK_SCALE + (1 - BACK_SCALE) * k, BACK_ALPHA, BACK_SPIDER_BLUR, back.spiders.flatMap((q) => (q.state === 'webbing' || q.state === 'crawling' || q.state === 'settling' ? [q] : [q, { x: q.x, y: 0 }])), () => this.drawSpiders({ ...w, ...back }, 0, true));
      g.restore();
      if (darkBehind) this.withBack(BACK_SCALE + (1 - BACK_SCALE) * k, 1, () => this.midnight.draw(g, { ...w, ...back }, w.balls.filter((b) => (b.plane ?? 0) !== front), [], off, dt, Math.min(1, 3 * (1 - k))));
      // The back plane's own fail line, faint and blurred, so it is clear when its blocks cross it (REQ-067).
      const line = this.backFailLine();
      this.withBack(BACK_SCALE + (1 - BACK_SCALE) * k, BACK_FAIL_ALPHA * (1 - k), () => g.drawImage(line, -CELL, cellY(0) - CELL, W + 2 * CELL, 3 * CELL));
      const behind = (w.birds ?? []).filter((d) => d.cage === undefined && (d.plane ?? 0) !== front), flockBehind = flockOn(front ? 0 : 1);
      this.withBack(BACK_SCALE, 1, () => this.drawBackBalls([...w.balls.filter((b) => (b.plane ?? 0) !== front), ...[...behind, ...flockBehind].flatMap((d) => (d.ball ? [d.ball] : []))]));
      if (behind.length || flockBehind.length) this.withBackBlur(BACK_SCALE, BACK_ALPHA, BACK_BLUR, [...behind, ...flockBehind], () => {
        for (const d of behind) this.drawBird(d, owls, w.tornado?.plane === front ? undefined : w.tornado, dt);
        for (const d of flockBehind) this.drawBird(d, false, undefined, dt);
      });
      const t = w.tornado;
      if (t && t.plane !== front) this.withBack(BACK_SCALE, 1, () => this.drawTornado(t, false));
    }
    g.save();
    g.translate(0, off);
    this.frameDt = dt;
    if (k > 0) {
      const s = 1 - (1 - BACK_SCALE) * k;
      g.translate(FCX, FCY); g.scale(s, s); g.translate(-FCX, -FCY);
      g.globalAlpha = 1 - (1 - BACK_ALPHA) * k;
    }
    if (w.back) this.drawTunnelTubes(w);
    this.drawCells(wv, dt);
    this.drawHeat(dt);
    this.drawWalls(wv);
    for (const p of wv.paddles ?? []) this.drawPaddle(p, dt, [...w.grid, ...(w.back?.grid ?? [])].reduce((n, row) => n + row.filter((c) => c?.t === 'block' && c.key === p.ch).length, 0));
    this.drawWebs(wv);
    g.globalAlpha = 1;
    g.restore();
    if (w.back) {
      const label = w.flipped ? 'Board B' : 'Board A';
      g.save(); g.globalAlpha = 0.6; g.textAlign = 'left'; g.fillStyle = '#e8f4ff'; g.font = `600 ${px(40)}px system-ui, sans-serif`;
      g.fillText(label, px(14), LAUNCH_Y - px(44)); g.restore(); // below the red line, where no block can be
    }
    this.drawSpiders(wv, off);
    // Midnight (REQ-070): darkness over the field, lit by balls, glows, and effects; drawn below the
    // effects, balls, text, launcher, and aim line so those stay visible.
    // Balls in a bird's claws look and light as they do in flight.
    const birds = (w.birds ?? []).filter((d) => d.cage === undefined && (!w.back || (d.plane ?? 0) === front)); // a caged one is drawn in its cage
    const flock = flockOn(front);
    const carried = [...birds, ...flock].flatMap((d) => (d.ball ? [d.ball] : []));
    if (this.midnight.on && !darkBehind) {
      const inFront = (b: World['balls'][number]) => !w.back || (b.plane ?? 0) === front;
      this.midnight.draw(g, wv, [...w.balls.filter(inFront), ...carried], w.balls.filter((b) => !inFront(b)), off, dt, this.midnight.only === null ? 1 : Math.min(1, 3 * (1 - k))); // closes in fast, so a flip doesn't show the dark board
    }
    this.drawLights();
    this.drawFlashes(dt);
    this.drawBlasts(dt);
    this.drawRings(dt);
    this.drawStrands(dt);
    if (ov.traces) this.drawTraces(ov.traces);
    this.drawBalls(w.back ? { ...w, balls: [...w.balls.filter((b) => (b.plane ?? 0) === front), ...carried] } : carried.length ? { ...w, balls: [...w.balls, ...carried] } : w, new Set(carried));
    for (const d of birds) this.drawBird(d, owls, w.back && w.tornado?.plane !== front ? undefined : w.tornado, dt);
    for (const d of flock) this.drawBird(d, false, undefined, dt);
    if (w.tornado && (!w.back || w.tornado.plane === front)) this.drawTornado(w.tornado, true);
    this.drawCracks(dt);
    this.drawParticles(dt);
    this.drawFloaters(dt);
    this.drawLauncher(w, ov);
    if (ov.preview && ov.mirrorPreview) for (const p of ov.mirrorPreview) {
      // A path on the board behind is drawn where that board's balls are, not at the front board's size.
      if (p.behind) this.withBack(BACK_SCALE, 1, () => this.drawPreview(p.pts, false, true));
      else this.drawPreview(p.pts, false, true);
    }
    if (ov.preview) this.drawPreview(ov.preview, ov.aimingMutual);
    if (ov.showFps !== null) {
      g.fillStyle = '#8f8';
      g.font = `${px(24) * 2}px monospace`;
      g.textAlign = 'left';
      g.fillText(`${ov.showFps.toFixed(0)} fps  balls ${w.balls.length}`, 8, px(30) * 2);
    }
  }

  /** The back plane's fail line with a cell of margin around it, drawn and blurred once: blurring it in every frame made two-board levels slow (REQ-038). */
  private backFailLine(): HTMLCanvasElement {
    if (this.backFail) return this.backFail;
    const cv = this.backFail = document.createElement('canvas'), g = cv.getContext('2d')!;
    cv.width = Math.ceil((W + 2 * CELL) * BACK_RES); cv.height = Math.ceil(3 * CELL * BACK_RES);
    g.setTransform(BACK_RES, 0, 0, BACK_RES, CELL * BACK_RES, CELL * BACK_RES);
    g.filter = `blur(${px(3) * BACK_RES}px)`;
    g.fillStyle = PAL.danger;
    g.fillRect(0, 0, W, CELL);
    g.shadowColor = PAL.failLine;
    g.shadowBlur = px(24) * BACK_RES;
    g.strokeStyle = PAL.failLine;
    g.lineWidth = px(7);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0); g.stroke();
    return cv;
  }

  /** Draw fn under the back plane's projection and opacity. */
  private withBack(s: number, alpha: number, fn: () => void): void {
    const g = this.ctx;
    g.save();
    g.globalAlpha = alpha;
    g.translate(FCX, FCY); g.scale(s, s); g.translate(-FCX, -FCY);
    fn();
    g.restore();
  }

  /**
   * Like `withBack`, but blurred by `soft` units, like the back plane's blocks: for creatures, which move every frame (REQ-144). `at` are their
   * places: only a box around them is blurred, at the cache's low resolution, since blurring the whole screen is slow.
   */
  private withBackBlur(s: number, alpha: number, soft: number, at: { x: number; y: number }[], fn: () => void): void {
    const m = BACK_MARGIN, w = W + 2 * m, h = FIELD_H + 2 * m;
    if (!this.backLive) {
      this.backLive = [0, 1].map(() => {
        const cv = document.createElement('canvas');
        cv.width = Math.ceil(w * BACK_RES); cv.height = Math.ceil(h * BACK_RES);
        return cv;
      });
    }
    const [sharp, blur] = this.backLive, g = sharp.getContext('2d')!, b = blur.getContext('2d')!, main = this.ctx;
    // The box around them all, with room for wings, carried balls, and the blur.
    const x0 = Math.max(-m, Math.min(...at.map((p) => p.x)) - m), x1 = Math.min(W + m, Math.max(...at.map((p) => p.x)) + m);
    const y0 = Math.max(-m, Math.min(...at.map((p) => p.y)) - m), y1 = Math.min(FIELD_H + m, Math.max(...at.map((p) => p.y)) + m);
    if (x1 <= x0 || y1 <= y0) return;
    const px0 = Math.floor((x0 + m) * BACK_RES), py0 = Math.floor((y0 + m) * BACK_RES);
    const pw = Math.min(sharp.width - px0, Math.ceil((x1 - x0) * BACK_RES)), ph = Math.min(sharp.height - py0, Math.ceil((y1 - y0) * BACK_RES));
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, sharp.width, sharp.height);
    g.setTransform(BACK_RES, 0, 0, BACK_RES, m * BACK_RES, m * BACK_RES);
    this.ctx = g;
    fn();
    this.ctx = main;
    b.clearRect(px0, py0, pw, ph);
    b.save();
    b.beginPath(); b.rect(px0, py0, pw, ph); b.clip();
    b.filter = `blur(${soft * BACK_RES}px)`;
    b.drawImage(sharp, px0, py0, pw, ph, px0, py0, pw, ph);
    b.restore();
    this.withBack(s, alpha, () => main.drawImage(blur, px0, py0, pw, ph, px0 / BACK_RES - m, py0 / BACK_RES - m, pw / BACK_RES, ph / BACK_RES));
  }

  /** What the back plane looks like right now, so its cached image is redrawn only when it changes. */
  private backSignature(b: PlaneState, w: World): string {
    const parts: string[] = [];
    b.grid.forEach((row, r) => row.forEach((cell, c) => {
      if (!cell) return;
      const x = cell as unknown as Record<string, unknown>;
      parts.push(`${r},${c},${cell.id},${x.hp ?? ''},${x.turn ?? ''},${x.open ?? ''},${x.dir ?? ''},${x.off ?? ''},${x.pole ?? ''},${x.frozen ?? ''},${(x.burn as number) > 0},${cell.t === 'spinner' ? `${cell.angle.toFixed(1)},${(this.spinGlow.get(cell.id) ?? 0).toFixed(2)}` : ''},${Math.round(((x.heat as number) ?? 0) * 8)}`);
      if (cell.t === 'block' && cell.other) parts.push(`${cell.other.id},${cell.other.hp},${cell.other.frozen},${cell.other.burn > 0},${Math.round((cell.other.heat ?? 0) * 8)}`);
    }));
    for (const m of b.walls) parts.push(`w${m.x},${m.y}`);
    for (const p of b.paddles ?? []) parts.push(`p${p.row},${p.k}`);
    return parts.join(';') + `|${JSON.stringify(w.channels ?? {})}`;
  }

  /** The back plane (REQ-067): drawn once into a sharp image, blurred into a second, then scaled and dimmed. */
  private drawBack(w: World, b: PlaneState, s: number, alpha: number): void {
    const key = this.backSignature(b, w);
    if (!this.backSharp || !this.backBlur) {
      this.backSharp = document.createElement('canvas');
      this.backBlur = document.createElement('canvas');
      for (const cv of [this.backSharp, this.backBlur]) { cv.width = Math.ceil(W * BACK_RES); cv.height = Math.ceil(FIELD_H * BACK_RES); }
    }
    if (key !== this.backKey) {
      this.backKey = key;
      const sharp = this.backSharp.getContext('2d')!, blur = this.backBlur.getContext('2d')!;
      sharp.setTransform(1, 0, 0, 1, 0, 0);
      sharp.clearRect(0, 0, this.backSharp.width, this.backSharp.height);
      sharp.setTransform(BACK_RES, 0, 0, BACK_RES, 0, 0);
      const main = this.ctx, slides = this.slides;
      this.ctx = sharp; this.slides = []; this.onBack = true;
      const bw = { ...w, grid: b.grid, walls: b.walls, webs: b.webs, spiders: b.spiders, paddles: b.paddles, balls: [] };
      this.drawCells(bw, 0);
      this.drawHeat(0);
      this.drawWalls(bw);
      for (const p of b.paddles ?? []) this.drawPaddle(p, 1);
      this.drawWebs(bw);
      this.ctx = main; this.slides = slides; this.onBack = false;
      blur.clearRect(0, 0, this.backBlur.width, this.backBlur.height);
      blur.filter = `blur(${BACK_BLUR * BACK_RES}px)`;
      blur.drawImage(this.backSharp, 0, 0);
      blur.filter = 'none';
    }
    this.withBack(s, alpha, () => this.ctx.drawImage(this.backBlur!, 0, 0, W, FIELD_H));
  }

  /** Each tunnel: a faint tube from its front opening to its opening on the back plane (REQ-067). */
  private drawTunnelTubes(w: World): void {
    const g = this.ctx;
    for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++) for (let c = 0; c < COLS; c++) {
      if (w.grid[r][c]?.t !== 'tunnel') continue;
      const cx = cellX(c) + CELL / 2, cy = cellY(r) + CELL / 2, p = projectBack(cx, cy);
      const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
      const r1 = TUNNEL_R + px(6), r2 = (TUNNEL_R + px(6)) * BACK_SCALE;
      const grad = g.createLinearGradient(cx, cy, p.x, p.y);
      grad.addColorStop(0, 'rgba(232,244,255,0.22)'); grad.addColorStop(1, 'rgba(232,244,255,0.05)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(cx + nx * r1, cy + ny * r1); g.lineTo(p.x + nx * r2, p.y + ny * r2);
      g.lineTo(p.x - nx * r2, p.y - ny * r2); g.lineTo(cx - nx * r1, cy - ny * r1); g.closePath(); g.fill();
    }
  }

  /** A small badge in a cell's corner with its switch channel's color and number (REQ-065). */
  private badge(cx: number, cy: number, ch: string, label = ch): void {
    const g = this.ctx, bx = cx + CELL * 0.33, by = cy - CELL * 0.33, pulse = this.pulses.get(ch) ?? 0;
    if (pulse > 0) {
      g.strokeStyle = channelColor(ch);
      g.globalAlpha = pulse;
      g.lineWidth = px(6);
      g.beginPath(); g.roundRect(cx - CELL / 2 + px(2), cy - CELL / 2 + px(2), CELL - px(4), CELL - px(4), px(10)); g.stroke();
      g.globalAlpha = 1;
    }
    this.chip(bx, by, ch, label);
  }
  /** The badge itself: a dot in the channel's color with its number. */
  private chip(x: number, y: number, ch: string, label = ch): void {
    this.ctx.fillStyle = channelColor(ch);
    this.ctx.beginPath(); this.ctx.arc(x, y, px(10), 0, Math.PI * 2); this.ctx.fill();
    this.text(label, x, y + px(1), px(16), '#1a1530');
  }

  private drawCells(w: World, dt = 0): void {
    const g = this.ctx;
    this.simTime = w.phase === 'flying' ? w.time : Infinity; // between shots, rubble has settled
    this.charges = portalCharges(w);
    for (const s of this.slides) s.k = Math.max(0, s.k - dt / 0.15);
    this.slides = this.slides.filter((s) => s.k > 0);
    const slide = (r: number, c: number) => {
      for (const s of this.slides) if (s.c === c && r >= s.r0 && r <= s.r1) return CELL * s.k * s.k;
      return 0;
    };
    for (let r = 0; r < Math.min(VISIBLE_ROWS + 1, w.grid.length); r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = w.grid[r][c];
        if (!cell) continue;
        const cx = centerX(w, r, c), x0 = cx - CELL / 2, y0 = cellY(r) + (this.slides.length ? slide(r, c) : 0) + (cell.t === 'switch' && cell.parked && this.advanceT > 0 ? CELL * this.advanceT * this.advanceT : 0), cy = y0 + CELL / 2;
        switch (cell.t) {
          case 'block': if (w.hexOdd === undefined) this.drawBlock(cell, x0, y0, r, w.grid, c); else this.drawHexBlock(cell, cx, cy, r); break;
          case 'pickup': {
            if (cell.money) {
              // A bonus coin (REQ-085) spins slowly, so it doesn't read as a block.
              this.spiralCoin(cx, cy, PICKUP_R * 1.15, 0.55 + 0.45 * Math.abs(Math.cos(this.time * 1.6 + cell.id)));
              break;
            }
            if (cell.pole) {
              // A polarity gate (REQ-093): an open hoop balls fly through.
              g.strokeStyle = POLE_COLOR[cell.pole]; g.lineWidth = px(7);
              g.beginPath(); g.arc(cx, cy, CELL * 0.4, 0, Math.PI * 2); g.stroke();
              g.globalAlpha = 0.18 + 0.08 * Math.sin(this.time * 4 + cell.id); g.fillStyle = POLE_COLOR[cell.pole]; g.fill(); g.globalAlpha = 1;
              this.sign(cx, cy, cell.pole, CELL * 0.3, POLE_COLOR[cell.pole]);
              break;
            }
            const pr = PICKUP_R * (1 + 0.08 * Math.sin(this.time * 6));
            g.strokeStyle = '#7CFFB2';
            g.lineWidth = px(5);
            g.beginPath(); g.arc(cx, cy, pr, 0, Math.PI * 2); g.stroke();
            this.text('+1', cx, cy, px(24), '#7CFFB2');
            break;
          }
          case 'laser': {
            g.strokeStyle = cell.touched ? '#ffef6b' : '#ffd23f';
            g.lineWidth = px(4);
            g.beginPath(); g.arc(cx, cy, PICKUP_R, 0, Math.PI * 2); g.stroke();
            g.lineWidth = px(6);
            g.beginPath();
            if (cell.dir === 'h') { g.moveTo(cx - px(18), cy); g.lineTo(cx + px(18), cy); }
            else if (cell.dir === 'v') { g.moveTo(cx, cy - px(18)); g.lineTo(cx, cy + px(18)); }
            else { const sx = cell.dir === 'ne' ? px(9) : -px(9), sy = px(15.6); g.moveTo(cx - sx, cy + sy); g.lineTo(cx + sx, cy - sy); }
            g.stroke();
            break;
          }
          case 'spinner': {
            const glow = this.spinGlow.get(cell.id) ?? 0;
            g.save();
            g.translate(cx, cy);
            if (glow > 0) {
              // It glows while it spins, and fades as it slows (REQ-108).
              const halo = g.createRadialGradient(0, 0, SPINNER_R * 0.3, 0, 0, SPINNER_R * 2.4);
              halo.addColorStop(0, `rgba(255,214,110,${0.75 * glow})`); halo.addColorStop(0.5, `rgba(255,180,70,${0.28 * glow})`); halo.addColorStop(1, 'rgba(255,160,50,0)');
              g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = halo;
              g.beginPath(); g.arc(0, 0, SPINNER_R * 2.4, 0, Math.PI * 2); g.fill(); g.restore();
            }
            g.rotate(cell.angle);
            g.fillStyle = glow > 0.02 ? '#ffd166' : '#c9a65a';
            for (let i = 0; i < 3; i++) {
              g.rotate((Math.PI * 2) / 3);
              g.beginPath();
              g.ellipse(0, -SPINNER_R / 2, px(9), SPINNER_R / 2, 0, 0, Math.PI * 2);
              g.fill();
            }
            g.fillStyle = '#333';
            g.beginPath(); g.arc(0, 0, px(8), 0, Math.PI * 2); g.fill();
            g.restore();
            break;
          }
          case 'accel': {
            // Accelerator bumper (REQ-056): a hot ring around forward chevrons.
            g.strokeStyle = '#ff8a3d';
            g.lineWidth = px(8);
            g.beginPath(); g.arc(cx, cy, ACCEL_R - px(4), 0, Math.PI * 2); g.stroke();
            g.fillStyle = 'rgba(255,138,61,0.25)';
            g.beginPath(); g.arc(cx, cy, ACCEL_R - px(8), 0, Math.PI * 2); g.fill();
            g.save();
            g.translate(cx, cy);
            g.rotate(this.time * 3);
            g.strokeStyle = '#ffe08a';
            g.lineWidth = px(5);
            g.lineCap = 'round';
            g.beginPath();
            for (const o of [-px(7), px(5)]) { g.moveTo(o - px(5), -px(9)); g.lineTo(o + px(4), 0); g.lineTo(o - px(5), px(9)); }
            g.stroke();
            g.restore();
            break;
          }
          case 'emag': this.drawEmag(cell, x0, y0); break;
          case 'well': {
            if (cell.pole) { this.drawMagnet(cell, cx, cy); break; }
            // Gravity well (REQ-057): a dark core and rings drifting inward. Its range isn't drawn: the pull is
            // weak at the edge, so a circle there looked like where the bending starts. A switched-off well is dim and still.
            if (cell.off) g.globalAlpha = 0.3;
            for (let i = 0; i < (cell.off ? 0 : 3); i++) {
              const f = 1 - ((this.time * 0.6 + i / 3) % 1);
              g.strokeStyle = `rgba(176,140,255,${0.55 * (1 - f)})`;
              g.lineWidth = px(4);
              g.beginPath(); g.arc(cx, cy, CELL * 0.15 + f * CELL * 0.75, 0, Math.PI * 2); g.stroke();
            }
            const grad = g.createRadialGradient(cx, cy, 0, cx, cy, CELL * 0.4);
            grad.addColorStop(0, '#05030c');
            grad.addColorStop(0.55, '#2a1a55');
            grad.addColorStop(1, 'rgba(120,80,220,0)');
            g.fillStyle = grad;
            g.beginPath(); g.arc(cx, cy, CELL * 0.4, 0, Math.PI * 2); g.fill();
            g.globalAlpha = 1;
            if (cell.ch) this.badge(cx, cy, cell.ch);
            break;
          }
          case 'channel': this.drawChannel(cell, x0, y0); break;
          case 'fuseLine': this.drawFuseLine(cell, w.grid, r, c, x0, y0); break;
          case 'gate': {
            // One-way gate (REQ-060): a bar with chevrons pointing the way balls may cross.
            const v = cell.dir === 'up' || cell.dir === 'down', slant = isAngled(cell.dir);
            const e = CELL / 2 - CELL_INSET;
            g.fillStyle = '#5fe0c8';
            if (slant) { // corner to corner (REQ-142)
              const k = e - GATE_HALF * 0.7, f = cell.dir === 'ne' || cell.dir === 'sw' ? 1 : -1;
              g.strokeStyle = '#5fe0c8'; g.lineWidth = 2 * GATE_HALF; g.lineCap = 'butt';
              g.beginPath(); g.moveTo(cx - k, cy - k * f); g.lineTo(cx + k, cy + k * f); g.stroke();
            } else if (v) g.fillRect(cx - e, cy - GATE_HALF, 2 * e, 2 * GATE_HALF);
            else g.fillRect(cx - GATE_HALF, cy - e, 2 * GATE_HALF, 2 * e);
            const [ux, uy] = GATE_VEC[cell.dir];
            // One large chevron per cell on the side balls exit toward, drifting that way.
            const drift = ((this.time * 1.2) % 1) * px(10);
            g.strokeStyle = 'rgba(95,224,200,0.85)';
            g.lineWidth = px(6);
            g.lineCap = 'round';
            g.lineJoin = 'round';
            g.beginPath();
            const far = px(slant ? 33 : 22) + drift, bx = cx + ux * far, by = cy + uy * far, a = px(slant ? 19 : 16);
            g.moveTo(bx - ux * a - uy * a, by - uy * a + ux * a);
            g.lineTo(bx, by);
            g.lineTo(bx - ux * a + uy * a, by - uy * a - ux * a);
            g.stroke();
            g.lineJoin = 'miter';
            if (cell.ch) this.badge(cx, cy, cell.ch);
            break;
          }
          case 'switch': {
            // Switch (REQ-065): a plate with a lever, tilted left when off and right when on; dim once used by the newest volley.
            // The plane switch (REQ-067) is white, on while plane B is in front, and its badge names that plane.
            const planeSw = cell.ch === PLANE_CH;
            const on = planeSw ? !!w.flipped : !!w.channels?.[cell.ch], col = channelColor(cell.ch);
            const used = w.phase === 'flying' && !switchReady(w, cell, w.mutual.fired ?? 0);
            const x = x0 + CELL_INSET + px(4), y = y0 + CELL_INSET + px(4), sz = CELL - 2 * CELL_INSET - px(8);
            g.fillStyle = '#262a3a';
            g.beginPath(); g.roundRect(x, y, sz, sz, px(8)); g.fill();
            g.strokeStyle = col;
            g.globalAlpha = used ? 0.45 : 1;
            g.lineWidth = px(4);
            g.beginPath(); g.roundRect(x, y, sz, sz, px(8)); g.stroke();
            g.lineCap = 'round';
            g.lineWidth = px(7);
            g.strokeStyle = on ? col : '#9aa0b4';
            const tilt = on ? 1 : -1;
            g.beginPath(); g.moveTo(cx, cy + px(12)); g.lineTo(cx + tilt * px(12), cy - px(10)); g.stroke();
            g.fillStyle = on ? col : '#9aa0b4';
            g.beginPath(); g.arc(cx + tilt * px(12), cy - px(10), px(6), 0, Math.PI * 2); g.fill();
            g.globalAlpha = 1;
            if (cell.timer) {
              // Timer switch (REQ-089): a ring that runs down until it flips back.
              const left = cell.backAt === undefined ? 1 : Math.max(0, (cell.backAt - w.time) / TIMER_STEPS);
              g.strokeStyle = '#ffffff'; g.lineWidth = px(5);
              g.beginPath(); g.arc(cx, cy, CELL * 0.33, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); g.stroke();
            }
            if (cell.fuse) {
              // Fuse (REQ-089): a burning cord.
              const f = 0.6 + 0.4 * Math.sin(this.time * 14 + cell.id);
              g.strokeStyle = '#c9a36a'; g.lineWidth = px(5);
              g.beginPath(); g.moveTo(x, y + sz); g.quadraticCurveTo(x + sz * 0.1, y + sz * 0.5, x + sz * 0.22, y + sz * 0.25); g.stroke();
              g.fillStyle = `rgba(255,190,80,${f})`;
              g.beginPath(); g.arc(x + sz * 0.22, y + sz * 0.22, px(9), 0, Math.PI * 2); g.fill();
            }
            this.badge(cx, cy, cell.ch, planeSw ? (w.flipped ? 'B' : 'A') : undefined);
            break;
          }
          case 'door': {
            if (cell.cage) { this.drawCage(w, r, c, cell, x0, y0); break; }
            if (cell.pole) {
              // A filter (REQ-093): a see-through barrier in its pole's color, with the sign.
              const x = x0 + CELL_INSET, y = y0 + CELL_INSET, sz = CELL - 2 * CELL_INSET, pc = POLE_COLOR[cell.pole];
              g.fillStyle = pc; g.globalAlpha = 0.22;
              g.fillRect(x, y, sz, sz);
              g.globalAlpha = 0.5; g.strokeStyle = pc; g.lineWidth = px(5);
              g.beginPath();
              for (let i = 0; i < 4; i++) { const yy = y + sz * (((i + this.time * 0.5) % 4) / 4); g.moveTo(x, yy); g.lineTo(x + sz, yy); }
              g.stroke();
              g.globalAlpha = 1;
              g.strokeRect(x + px(2), y + px(2), sz - px(4), sz - px(4));
              this.sign(cx, cy, cell.pole, CELL * 0.36, '#ffffff');
              break;
            }
            // Door (REQ-065): a striped plate in its channel's color when closed, a dashed outline when open.
            const col = channelColor(cell.ch);
            const x = x0 + CELL_INSET, y = y0 + CELL_INSET, sz = CELL - 2 * CELL_INSET;
            if (cell.open) {
              g.strokeStyle = col;
              g.globalAlpha = 0.5;
              g.lineWidth = px(3);
              g.setLineDash([px(8), px(6)]);
              g.beginPath(); g.roundRect(x + px(3), y + px(3), sz - px(6), sz - px(6), px(8)); g.stroke();
              g.setLineDash([]);
              g.globalAlpha = 1;
            } else {
              g.fillStyle = '#3a3f52';
              g.beginPath(); g.roundRect(x, y, sz, sz, px(6)); g.fill();
              g.save();
              g.beginPath(); g.roundRect(x, y, sz, sz, px(6)); g.clip();
              g.strokeStyle = col;
              g.globalAlpha = 0.55;
              g.lineWidth = px(6);
              g.beginPath();
              for (let d = -sz; d < sz; d += px(cell.and ? 32 : 16)) { g.moveTo(x + d, y + sz); g.lineTo(x + d + sz, y); }
              g.stroke();
              if (cell.and) { // the second key's color in every other stripe
                g.strokeStyle = channelColor(cell.and);
                g.beginPath();
                for (let d = -sz + px(16); d < sz; d += px(32)) { g.moveTo(x + d, y + sz); g.lineTo(x + d + sz, y); }
                g.stroke();
              }
              g.restore();
              g.strokeStyle = cell.and ? '#b9c3d6' : col;
              g.lineWidth = px(3);
              g.beginPath(); g.roundRect(x, y, sz, sz, px(6)); g.stroke();
            }
            if (cell.and) {
              // One light per key (REQ-098): a ring while it waits, filled once its channel is on.
              [cell.ch, cell.and].forEach((ch, i) => {
                const lx = cx + (i ? 1 : -1) * CELL * 0.2;
                g.fillStyle = w.channels?.[ch] ? channelColor(ch) : '#14161f'; g.strokeStyle = channelColor(ch); g.lineWidth = px(4);
                g.beginPath(); g.arc(lx, cy, CELL * 0.14, 0, Math.PI * 2); g.fill(); g.stroke();
              });
            } else this.badge(cx, cy, cell.ch);
            break;
          }
          case 'tunnel': {
            // Tunnel (REQ-067): rings shrinking into the depth.
            const spent = false;
            for (let i = 0; i < 4; i++) {
              const f = (this.time * 0.8 + i / 4) % 1;
              g.strokeStyle = `rgba(232,244,255,${(spent ? 0.25 : 0.8) * (1 - f)})`;
              g.lineWidth = px(3);
              g.beginPath(); g.arc(cx, cy, TUNNEL_R + px(8) - f * (TUNNEL_R), 0, Math.PI * 2); g.stroke();
            }
            g.fillStyle = spent ? 'rgba(20,24,40,0.6)' : '#05070f';
            g.beginPath(); g.arc(cx, cy, TUNNEL_R * 0.55, 0, Math.PI * 2); g.fill();
            break;
          }
          case 'bumper': {
            g.strokeStyle = '#a0e7ff';
            g.lineWidth = px(8);
            g.beginPath(); g.arc(cx, cy, BUMPER_R - px(4), 0, Math.PI * 2); g.stroke();
            g.fillStyle = 'rgba(160,231,255,0.25)';
            g.beginPath(); g.arc(cx, cy, BUMPER_R - px(8), 0, Math.PI * 2); g.fill();
            break;
          }
          case 'portal': {
            // Switched trio (REQ-065): the hub shows a dashed line to the end it leads to; the other end is
            // dark gray and still.
            const active = cell.ch ? (w.channels?.[cell.ch] ? 1 : 0) : null;
            const dim = cell.end !== undefined && cell.end !== active;
            const col = dim ? '#4a4e5c' : portalColor(cell.pair);
            if (cell.hub) {
              for (let rr = 0; rr < Math.min(VISIBLE_ROWS, w.grid.length); rr++) for (let cc = 0; cc < COLS; cc++) {
                const o = w.grid[rr][cc];
                if (o?.t !== 'portal' || o.pair !== cell.pair || o.end !== active) continue;
                g.strokeStyle = col; g.globalAlpha = 0.35; g.lineWidth = px(3); g.setLineDash([px(6), px(8)]);
                g.beginPath(); g.moveTo(cx, cy); g.lineTo(cellX(cc) + CELL / 2, cellY(rr) + CELL / 2); g.stroke();
                g.setLineDash([]); g.globalAlpha = 1;
              }
            }
            const lv = dim ? 0 : this.charges.get(cell.pair) ?? 0;
            if (lv > 0) {
              // Charging (REQ-052): the glow grows, brightens, and pulses faster with each pass.
              const pulse = 0.85 + 0.15 * Math.sin(this.time * (5 + lv * 1.5));
              const gr = PORTAL_R * (1.4 + 0.32 * lv) * pulse;
              const grad = g.createRadialGradient(cx, cy, 0, cx, cy, gr);
              grad.addColorStop(0, `rgba(255,255,255,${Math.min(0.9, 0.3 + 0.07 * lv)})`);
              grad.addColorStop(0.35, col);
              grad.addColorStop(1, 'rgba(0,0,0,0)');
              g.globalAlpha = Math.min(1, 0.35 + 0.07 * lv);
              g.fillStyle = grad;
              g.beginPath(); g.arc(cx, cy, gr, 0, Math.PI * 2); g.fill();
              g.globalAlpha = 1;
            }
            for (let i = 0; i < 3; i++) {
              g.strokeStyle = col;
              g.globalAlpha = 1 - i * 0.3;
              g.lineWidth = px(4);
              g.beginPath();
              const a0 = dim ? i : this.time * (2 + i);
              g.arc(cx, cy, PORTAL_R - i * px(8), a0, a0 + Math.PI * 1.4);
              g.stroke();
            }
            g.globalAlpha = 1;
            if (cell.hub) this.badge(cx, cy, cell.ch!);
            break;
          }
        }
      }
    }
  }

  /**
   * Steel (REQ-068): brushed metal with a bright bevel, a slow moving sheen, and rivets. Hot steel glows
   * unevenly from a few drifting hot spots, its edge glows, and it joins the list for the halo and shimmer.
   */
  /** The push block's up arrow (REQ-050). */
  private pushArrow(x: number, y: number, s: number, color: string): void {
    const g = this.ctx, q = (n: number) => px(n), cx = x + s / 2;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(cx, y + q(12)); g.lineTo(cx + q(22), y + q(38)); g.lineTo(cx + q(9), y + q(38));
    g.lineTo(cx + q(9), y + s - q(12)); g.lineTo(cx - q(9), y + s - q(12)); g.lineTo(cx - q(9), y + q(38));
    g.lineTo(cx - q(22), y + q(38)); g.closePath(); g.fill();
  }

  /** Steel: cold steel is a picture drawn once plus a picture of its sheen, since a frame can hold 60 of them (REQ-038); hot steel is drawn afresh. */
  private drawSteel(b: Block, x: number, y: number, s: number): void {
    if ((b.heat ?? 0) > 0 || this.fresh) { this.drawSteelLive(b, x, y, s); return; }
    const g = this.ctx;
    g.drawImage(this.steelPicture(b.id % STEEL_GRAINS, b.slope, s), x, y, s, s);
    // A sheen sweeping across now and then, offset by position so neighbors don't flash together.
    const f = Math.floor(((sheenAt(this.time, x, y) - SHEEN_FROM) / (SHEEN_TO - SHEEN_FROM)) * SHEEN_FRAMES);
    if (f < 0 || f >= SHEEN_FRAMES) return;
    this.stampFrame(this.sheenSheet(b.slope, s), SHEEN_COLS, f, x, y, s);
  }
  private drawSteelLive(b: Pick<Block, 'id' | 'heat' | 'slope'>, x: number, y: number, s: number, sheen = true): void {
    if (b.slope !== undefined) this.drawAngledSteel(b, x, y, s, b.slope, sheen);
    else this.drawSteelSquare(b, x, y, s, sheen);
  }

  /** Run `fn` with the drawing going to `cv`, where one logical unit is `k` pixels. */
  private into(cv: HTMLCanvasElement, k: number, fn: (g: CanvasRenderingContext2D) => void): void {
    const was = this.ctx, g = cv.getContext('2d')!;
    g.setTransform(k, 0, 0, k, 0, 0);
    this.ctx = g;
    try { fn(g); } finally { this.ctx = was; }
  }

  /** A cold steel block without its sheen, at twice the screen's size so that it stays sharp between pixels. */
  private steelPicture(grain: number, slope: Block['slope'], s: number): HTMLCanvasElement {
    return this.picture(`steel ${grain} ${slope ?? '-'} ${s}`, s, s, 2, () => this.drawSteelLive({ id: grain, heat: 0, slope }, 0, 0, s, false));
  }

  /** `frames` frames of something moving, in one square picture of `cols` by `cols` (a long strip could be wider than a tablet's graphics chip takes). Each is on whole pixels. */
  private sheet(key: string, s: number, cols: number, paint: (g: CanvasRenderingContext2D, f: number) => void): HTMLCanvasElement {
    const known = this.pics.get(key);
    if (known) return known;
    const cv = document.createElement('canvas'), n = Math.max(1, Math.ceil(s * this.scale));
    cv.width = cv.height = n * cols;
    this.into(cv, n / s, (g) => {
      for (let f = 0; f < cols * cols; f++) {
        g.save();
        g.translate((f % cols) * s, Math.floor(f / cols) * s);
        paint(g, f);
        g.restore();
      }
    });
    this.pics.set(key, cv);
    return cv;
  }
  private stampFrame(sheet: HTMLCanvasElement, cols: number, f: number, x: number, y: number, s: number): void {
    const n = sheet.width / cols;
    this.ctx.drawImage(sheet, (f % cols) * n, Math.floor(f / cols) * n, n, n, x, y, s, s);
  }

  /** Every frame of the sheen, cut to the block's shape. */
  private sheenSheet(slope: number | undefined, s: number): HTMLCanvasElement {
    return this.sheet(`sheen ${slope ?? '-'} ${s}`, s, SHEEN_COLS, (g, f) => {
      if (slope !== undefined) { const [r, a, c] = slopeCorners(0, 0, s, slope); g.beginPath(); g.moveTo(r[0], r[1]); g.lineTo(a[0], a[1]); g.lineTo(c[0], c[1]); g.closePath(); g.clip(); }
      g.beginPath(); g.roundRect(0, 0, s, s, px(10)); g.clip();
      this.sheen(SHEEN_FROM + ((f + 0.5) / SHEEN_FRAMES) * (SHEEN_TO - SHEEN_FROM), 0, 0, s);
    });
  }

  /** The sheen's band across a block, `u` of the way over it. */
  private sheen(u: number, x: number, y: number, s: number): void {
    if (u <= SHEEN_FROM || u >= SHEEN_TO) return;
    const g = this.ctx, bx = x + u * s * 1.4 - s * 0.2, bw = s * 0.22;
    const sg = g.createLinearGradient(bx, 0, bx + bw, 0);
    sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,255,0.38)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sg;
    g.beginPath(); g.moveTo(bx + s * 0.3, y); g.lineTo(bx + s * 0.3 + bw, y); g.lineTo(bx + bw - s * 0.3, y + s); g.lineTo(bx - s * 0.3, y + s); g.fill();
  }

  /** Angled steel (REQ-084): the steel look clipped to a right triangle, with a bevel along the diagonal. */
  private drawAngledSteel(b: Pick<Block, 'id' | 'heat'>, x: number, y: number, s: number, slope: number, sheen = true): void {
    const g = this.ctx;
    const [r, a, c] = slopeCorners(x, y, s, slope);
    g.save();
    g.beginPath(); g.moveTo(r[0], r[1]); g.lineTo(a[0], a[1]); g.lineTo(c[0], c[1]); g.closePath(); g.clip();
    this.drawSteelSquare(b, x, y, s, sheen);
    g.restore();
    // The diagonal face: a bright edge on top of a dark one, so it reads as a polished slope.
    const inset = px(2);
    const ux = (r[0] - (a[0] + c[0]) / 2), uy = (r[1] - (a[1] + c[1]) / 2);
    const ul = Math.hypot(ux, uy);
    const ox = (ux / ul) * inset, oy = (uy / ul) * inset; // toward the solid corner
    g.lineCap = 'round';
    g.lineWidth = px(5);
    g.strokeStyle = 'rgba(10,14,24,0.6)';
    g.beginPath(); g.moveTo(a[0] + ox * 2, a[1] + oy * 2); g.lineTo(c[0] + ox * 2, c[1] + oy * 2); g.stroke();
    g.lineWidth = px(3);
    g.strokeStyle = (b.heat ?? 0) > 0 ? heatColor(Math.min(1, (b.heat ?? 0) ** 2 + 0.15), 0.8) : 'rgba(255,255,255,0.75)';
    g.beginPath(); g.moveTo(a[0] + ox, a[1] + oy); g.lineTo(c[0] + ox, c[1] + oy); g.stroke();
  }

  /** A breakable half block (REQ-141): a triangle in the block's color, a little short of the diagonal so that two in a cell read as two, with its HP. */
  private drawHalf(b: Block, x: number, y: number, s: number, row: number): void {
    const g = this.ctx, slope = b.slope!, sx = slope & 1 ? -1 : 1, sy = slope < 2 ? -1 : 1; // from the solid corner into the cell
    const rx = slope & 1 ? x + s : x, ry = slope < 2 ? y + s : y;
    const path = (inset: number) => { // inset from all three sides
      const leg = s - px(5) - inset * (2 + Math.SQRT2), ox = rx + sx * inset, oy = ry + sy * inset, k = px(9);
      g.beginPath();
      g.moveTo(ox + sx * leg / 2, oy);
      g.arcTo(ox, oy, ox, oy + sy * leg / 2, k);
      g.arcTo(ox, oy + sy * leg, ox + sx * leg / 2, oy + sy * leg / 2, k * 0.4);
      g.arcTo(ox + sx * leg, oy, ox + sx * leg / 2, oy, k * 0.4);
      g.closePath();
    };
    g.fillStyle = blockColor(b, this.maxHp);
    path(0); g.fill();
    if (b.kind !== 'std') { g.save(); path(0); g.clip(); this.halfSymbol(b, rx + sx * s * 0.31, ry + sy * s * 0.31, rx, ry, sx, sy); g.restore(); }
    // A light edge on the slope, so that the way balls leave it can be read at a glance.
    const e = s - px(7);
    g.lineCap = 'round'; g.lineWidth = px(3); g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.beginPath(); g.moveTo(rx + sx * (e - px(9)), ry + sy * px(7)); g.lineTo(rx + sx * px(7), ry + sy * (e - px(9))); g.stroke();
    const cx = rx + sx * s * 0.31, cy = ry + sy * s * 0.31;
    if (b.frozen > 0) {
      g.fillStyle = `rgba(190,235,255,${b.frozen === 1 ? 0.28 : 0.55})`; path(0); g.fill();
      g.strokeStyle = `rgba(255,255,255,${b.frozen === 1 ? 0.45 : 0.9})`; g.lineWidth = px(3); path(px(3)); g.stroke();
    }
    if (b.burn > 0) this.flames(cx - s * 0.3, cy - s * 0.3, s * 0.6, b.id);
    if (row === 1 && !this.onBack) { g.strokeStyle = `rgba(255,59,85,${0.55 + 0.45 * Math.sin(this.time * 8)})`; g.lineWidth = px(6); path(px(3)); g.stroke(); }
    if (!this.onBack) this.text(String(b.hp), cx, cy + px(2), px(b.hp >= 100 ? 25 : b.hp >= 10 ? 32 : 37), PAL.text);
  }

  /** A half block's symbol (REQ-141): the full block's, smaller, behind the HP at (cx, cy); (rx, ry) is its solid corner. */
  private halfSymbol(b: Block, cx: number, cy: number, rx: number, ry: number, sx: number, sy: number): void {
    const g = this.ctx, q = px;
    switch (b.kind) {
      case 'fire': case 'ice': case 'heavy': this.elementIcon(b.kind, cx, cy, q(27), b.kind === 'ice' ? 'rgba(255,255,255,0.38)' : undefined); break; // a fainter flake: the number sits on it
      case 'bomb': // the fuse, along the upright side
        g.strokeStyle = '#3b1d00'; g.lineWidth = q(4); g.lineCap = 'round';
        g.beginPath(); g.moveTo(rx + sx * q(7), ry + sy * q(46)); g.quadraticCurveTo(rx + sx * q(20), ry + sy * q(50), rx + sx * q(9), ry + sy * q(66)); g.stroke();
        break;
      case 'push':
        this.smallArrow(cx, cy, 'rgba(255,255,255,0.32)');
        break;
      case 'chain': // a link near each tip
        g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = q(4);
        g.beginPath(); g.ellipse(rx + sx * q(58), ry + sy * q(11), q(7), q(4.5), 0, 0, Math.PI * 2); g.stroke();
        g.beginPath(); g.ellipse(rx + sx * q(11), ry + sy * q(58), q(4.5), q(7), 0, 0, Math.PI * 2); g.stroke();
        break;
      case 'mega':
        g.fillStyle = 'rgba(255,240,210,0.4)';
        g.beginPath(); g.arc(cx, cy, q(20), 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(rx + sx * q(60), ry + sy * q(11), q(6), 0, Math.PI * 2); g.fill();
        break;
      case 'flare': {
        const c = g.createRadialGradient(cx, cy, 0, cx, cy, q(34)), p = 0.75 + 0.25 * Math.sin(this.time * 3 + b.id);
        c.addColorStop(0, `rgba(255,250,215,${0.95 * p})`); c.addColorStop(0.45, `rgba(255,214,110,${0.6 * p})`); c.addColorStop(1, 'rgba(255,190,60,0)');
        g.fillStyle = c; g.fillRect(cx - q(40), cy - q(40), q(80), q(80));
        break;
      }
    }
  }

  /** The effect of a steel half (REQ-141), where a half block has its HP. */
  private steelHalfSymbol(b: Block, x: number, y: number, s: number): void {
    const slope = b.slope!, at = 0.31, cx = x + s * (slope & 1 ? 1 - at : at), cy = y + s * (slope < 2 ? 1 - at : at);
    if (b.kind === 'fire' || b.kind === 'ice' || b.kind === 'heavy') this.elementIcon(b.kind, cx, cy, s * 0.21, STEEL_ICON[b.kind]);
    else if (b.kind === 'flare') this.steelFlare(b, cx, cy, s * 0.8);
    else this.smallArrow(cx, cy, 'rgba(30,36,48,0.6)');
  }
  private smallArrow(cx: number, cy: number, color: string): void {
    const g = this.ctx, q = px;
    g.fillStyle = color;
    g.beginPath(); g.moveTo(cx, cy - q(26)); g.lineTo(cx + q(17), cy - q(6)); g.lineTo(cx + q(7), cy - q(6)); g.lineTo(cx + q(7), cy + q(25)); g.lineTo(cx - q(7), cy + q(25)); g.lineTo(cx - q(7), cy - q(6)); g.lineTo(cx - q(17), cy - q(6)); g.closePath(); g.fill();
  }

  private drawSteelSquare(b: Pick<Block, 'id' | 'heat'>, x: number, y: number, s: number, sheen = true): void {
    const g = this.ctx, q = px, t = this.time;
    const grad = g.createLinearGradient(x, y, x + s, y + s);
    grad.addColorStop(0, '#d5dce6'); grad.addColorStop(0.45, '#8c95a6'); grad.addColorStop(0.55, '#a3acbb'); grad.addColorStop(1, '#4b5262');
    g.fillStyle = grad;
    g.beginPath(); g.roundRect(x, y, s, s, q(10)); g.fill();
    g.save();
    g.beginPath(); g.roundRect(x, y, s, s, q(10)); g.clip();
    // Brushed grain.
    g.lineWidth = q(1.5);
    for (let i = 1; i < 9; i++) {
      g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)';
      const yy = y + (s * i) / 9 + (hash01(b.id, i) - 0.5) * q(4);
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x + s, yy); g.stroke();
    }
    if (sheen) this.sheen(sheenAt(t, x, y), x, y, s); // a picture leaves it out
    // Drawn heat rises with the square of the real heat, so steel starts with only a faint warmth.
    const h = (b.heat ?? 0) ** 2;
    if (h > 0) {
      // An uneven glow: a base tint plus three drifting hot spots that spread and brighten.
      g.fillStyle = heatColor(h * 0.4, 0.2 + 0.5 * h);
      g.fillRect(x, y, s, s);
      for (let i = 0; i < 3; i++) {
        const sx = x + s * (0.2 + 0.6 * hash01(b.id, i + 10)) + Math.sin(t * 0.9 + i * 2.1) * q(6);
        const sy = y + s * (0.2 + 0.6 * hash01(b.id, i + 20)) + Math.cos(t * 0.7 + i * 1.7) * q(6);
        const rr = s * (0.22 + 0.55 * h) * (0.8 + 0.4 * hash01(b.id, i + 30));
        const hg = g.createRadialGradient(sx, sy, 0, sx, sy, rr);
        const flick = 0.9 + 0.1 * Math.sin(t * 13 + i * 5);
        hg.addColorStop(0, heatColor(Math.min(1, h * 1.3 + 0.1), Math.min(1, (0.45 + 0.55 * h) * flick)));
        hg.addColorStop(0.55, heatColor(h * 0.8, 0.45 * h));
        hg.addColorStop(1, heatColor(h * 0.6, 0));
        g.fillStyle = hg;
        g.fillRect(x, y, s, s);
      }
    }
    g.restore();
    // Bevel: a bright upper-left edge and a dark lower-right one.
    g.lineWidth = q(3);
    g.strokeStyle = h > 0 ? heatColor(Math.min(1, h + 0.15), 0.6 + 0.4 * h) : 'rgba(255,255,255,0.6)';
    g.beginPath(); g.moveTo(x + q(3), y + s - q(10)); g.lineTo(x + q(3), y + q(10)); g.arcTo(x + q(3), y + q(3), x + q(10), y + q(3), q(7)); g.lineTo(x + s - q(10), y + q(3)); g.stroke();
    g.strokeStyle = h > 0 ? heatColor(h * 0.6, 0.5) : 'rgba(10,14,24,0.55)';
    g.beginPath(); g.moveTo(x + s - q(3), y + q(10)); g.lineTo(x + s - q(3), y + s - q(10)); g.arcTo(x + s - q(3), y + s - q(3), x + s - q(10), y + s - q(3), q(7)); g.lineTo(x + q(10), y + s - q(3)); g.stroke();
    // Rivets with a highlight.
    for (const [dx, dy] of [[q(14), q(14)], [s - q(14), q(14)], [q(14), s - q(14)], [s - q(14), s - q(14)]]) {
      g.fillStyle = h > 0.3 ? heatColor(h * 0.9, 1) : '#3e4452';
      g.beginPath(); g.arc(x + dx, y + dy, q(5), 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.beginPath(); g.arc(x + dx - q(1.5), y + dy - q(1.5), q(1.8), 0, Math.PI * 2); g.fill();
    }
    if (h > 0) this.hot.push({ x, y, s, h, id: b.id });
  }

  /** Hot steel's halo, the heat shimmer rising from it, drips, and stray sparks (REQ-068). */
  private drawHeat(dt: number): void {
    const g = this.ctx, t = this.time, q = px;
    for (const { x, y, s, h, id } of this.hot) {
      const cx = x + s / 2, cy = y + s / 2;
      const hr = s * (0.7 + 0.5 * h);
      const halo = g.createRadialGradient(cx, cy, s * 0.35, cx, cy, hr);
      halo.addColorStop(0, heatColor(h, 0.45 * h)); halo.addColorStop(1, heatColor(h * 0.5, 0));
      g.fillStyle = halo;
      g.fillRect(cx - hr, cy - hr, hr * 2, hr * 2);
      // Shimmer: faint wavy columns of rising air, taller and brighter as it heats.
      const rise = s * (0.5 + 0.9 * h);
      for (let j = 0; j < 3; j++) {
        const bx = x + s * (0.25 + 0.25 * j);
        const lg = g.createLinearGradient(0, y, 0, y - rise);
        lg.addColorStop(0, `rgba(255,236,210,${0.32 * h})`); lg.addColorStop(1, 'rgba(255,236,210,0)');
        g.strokeStyle = lg; g.lineWidth = q(2.5);
        g.beginPath();
        for (let k = 0; k <= 12; k++) {
          const yy = y - (rise * k) / 12;
          const xx = bx + Math.sin(yy * 0.09 + t * 7 + j * 2.3) * q(2 + 5 * (k / 12));
          if (k) g.lineTo(xx, yy); else g.moveTo(xx, yy);
        }
        g.stroke();
      }
      // Near melting it sags: glowing drips swell along the bottom edge.
      if (h > 0.75) {
        const d = (h - 0.75) / 0.25;
        g.fillStyle = heatColor(1, 0.9);
        for (let i = 0; i < 3; i++) {
          const dx = x + s * (0.2 + 0.3 * i + 0.1 * hash01(id, i + 40));
          const len = q(4 + 16 * d) * (0.6 + 0.6 * hash01(id, i + 50)) * (0.85 + 0.15 * Math.sin(t * 3 + i));
          g.beginPath(); g.ellipse(dx, y + s + len * 0.4, q(4 + 2 * d), len * 0.6, 0, 0, Math.PI * 2); g.fill();
        }
      }
      if (h > 0.5 && !this.onBack && this.particles.length < 300 && Math.random() < dt * 14 * (h - 0.5)) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2;
        this.particles.push({ x: x + Math.random() * s, y: y + Math.random() * s * 0.3, vx: Math.cos(a) * q(160), vy: Math.sin(a) * q(260), life: 0.35, color: heatColor(1, 1) });
      }
    }
    this.hot = [];
  }

  /** A rounded hexagon, points up: `a` from the center to a side. */
  private hexPath(cx: number, cy: number, a: number, round = px(7)): void {
    const g = this.ctx, R = (a * 2) / Math.sqrt(3);
    const p = [[0, -R], [a, -R / 2], [a, R / 2], [0, R], [-a, R / 2], [-a, -R / 2]];
    g.beginPath();
    g.moveTo(cx - a / 2, cy - R * 0.75);
    for (let i = 0; i < 6; i++) { const q = p[(i + 1) % 6]; g.arcTo(cx + p[i][0], cy + p[i][1], cx + q[0], cy + q[1], round); }
    g.closePath();
  }

  /** A block of a hex level (block-madness/hex-madness DES-005): plain, steel, bomb, chain, or armored. */
  private drawHexBlock(b: Block, cx: number, cy: number, row: number): void {
    const g = this.ctx, a = HEX_W / 2 - CELL_INSET;
    if (b.kind === 'steel') {
      // The usual steel, cut to a hexagon, with a bright bevel up and to the left and a dark one opposite.
      const R = HEX_R, h = a - px(3), k = (h * 2) / Math.sqrt(3);
      g.save();
      this.hexPath(cx, cy, a); g.clip();
      this.drawSteelSquare(b, cx - R - px(16), cy - R - px(16), 2 * R + px(32));
      g.restore();
      g.lineWidth = px(3); g.lineJoin = 'round';
      g.strokeStyle = 'rgba(255,255,255,0.6)';
      g.beginPath(); g.moveTo(cx - h, cy + k / 2); g.lineTo(cx - h, cy - k / 2); g.lineTo(cx, cy - k); g.lineTo(cx + h, cy - k / 2); g.stroke();
      g.strokeStyle = 'rgba(10,14,24,0.55)';
      g.beginPath(); g.moveTo(cx + h, cy - k / 2); g.lineTo(cx + h, cy + k / 2); g.lineTo(cx, cy + k); g.lineTo(cx - h, cy + k / 2); g.stroke();
      return;
    }
    g.fillStyle = blockColor(b, this.maxHp);
    this.hexPath(cx, cy, a); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = px(4);
    if (b.kind === 'harden') { this.hexPath(cx, cy, a - px(8), px(4)); g.stroke(); }
    else if (b.kind === 'chain') {
      g.beginPath();
      for (const s of [-1, 1]) { g.moveTo(cx + s * (a - px(13)) + px(8), cy); g.ellipse(cx + s * (a - px(13)), cy, px(8), px(5), 0, 0, Math.PI * 2); }
      g.stroke();
    } else if (b.kind === 'bomb') {
      g.strokeStyle = '#3b1d00';
      g.beginPath(); g.moveTo(cx + px(6), cy - px(34)); g.quadraticCurveTo(cx + px(14), cy - px(50), cx + px(24), cy - px(36)); g.stroke();
    }
    if (row === 1) {
      // One row above the fail line: pulsing danger outline.
      g.strokeStyle = `rgba(255,59,85,${0.55 + 0.45 * Math.sin(this.time * 8)})`; g.lineWidth = px(7);
      this.hexPath(cx, cy, a - px(3)); g.stroke();
    }
    this.text(String(b.hp), cx, cy + px(2), b.hp >= 100 ? px(30) : px(40), PAL.text);
  }

  /**
   * Rubble (REQ-091): a heap of broken stones. Just dropped, the stones fall in one by one, the lowest first, and the heap
   * sways and rattles until it settles.
   */
  private drawRubble(b: Block, x: number, y: number, s: number): void {
    const g = this.ctx, settle = SETTLE_STEPS / 240;
    const age = b.laid === undefined ? Infinity : (this.simTime - b.laid) / 240, loose = age < settle;
    const left = loose ? 1 - age / settle : 0;
    g.fillStyle = '#3b372f';
    g.globalAlpha = loose ? Math.min(1, age / 0.35) : 1;
    g.beginPath(); g.roundRect(x, y, s, s, px(10)); g.fill();
    g.globalAlpha = 1;
    // The heap leans one way and back, less each time; higher stones lean farther.
    const lean = loose ? Math.sin(age * 9 + b.id) * left * s * 0.2 : 0;
    for (let n = 0; n < 9; n++) {
      const i = 8 - n, col = i % 3, up = 2 - Math.floor(i / 3); // the bottom row first
      let rx = x + s * (0.2 + 0.3 * col) + (hash01(b.id, i) - 0.5) * s * 0.12, ry = y + s * (0.2 + 0.3 * (2 - up)) + (hash01(b.id, i + 20) - 0.5) * s * 0.12;
      let turn = 0;
      if (loose) {
        const t = age - (n * 0.035 + hash01(b.id, i + 200) * 0.05), FALL = 0.22;
        if (t <= 0) continue; // not there yet
        const side = hash01(b.id, i + 220) - 0.5;
        if (t < FALL) {
          const h = 1 - (t / FALL) ** 2;
          ry -= h * CELL * (1.1 + 0.3 * up); rx += side * h * CELL * 0.9; turn = side * h * 5;
        } else {
          // Landed, but not at rest: it hops, slides, and rocks, and one last slip comes halfway through.
          const u = t - FALL, slip = Math.max(0, 1 - Math.abs(age - settle * 0.55) / 0.12) * (hash01(b.id, i + 240) < 0.4 ? 1 : 0);
          ry -= Math.abs(Math.sin(u * 13 + i)) * left * left * s * 0.24;
          rx += lean * (0.3 + 0.5 * up) + (Math.sin(u * 23 + i) * left * 0.08 + side * slip * 0.4) * s;
          turn = Math.sin(u * 15 + i * 2) * left * 0.7 + side * slip * 1.4;
        }
      }
      const rr = s * (0.15 + 0.06 * hash01(b.id, i + 40)), a0 = hash01(b.id, i + 60) * 6 + turn;
      const v = Math.round(105 + 60 * hash01(b.id, i + 80));
      g.fillStyle = `rgb(${v},${v - 8},${v - 20})`;
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = px(4);
      g.beginPath();
      for (let k = 0; k < 6; k++) { const a = a0 + (k * Math.PI) / 3, d = rr * (0.8 + 0.35 * hash01(b.id, i * 6 + k + 100)); g.lineTo(rx + Math.cos(a) * d, ry + Math.sin(a) * d); }
      g.closePath(); g.fill(); g.stroke();
    }
  }
  /**
   * Vines (REQ-026): two twining stems with leaves, one on each side of the HP. They run on into vines above and below, a runner
   * joins vines side by side, and a loose end curls up. `vine(dr, dc)`: is there a vine in that neighbor cell?
   */
  private drawVines(id: number, cx: number, cy: number, vine: (dr: number, dc: number) => boolean): void {
    const g = this.ctx, half = CELL / 2, at = px(35), h = (i: number) => hash01(id, i);
    const stem = (color: string, width: number, path: () => void) => { g.strokeStyle = color; g.lineWidth = px(width); g.beginPath(); path(); g.stroke(); };
    const leaf = (x: number, y: number, a: number, len: number, color: string) => {
      g.save(); g.translate(x, y); g.rotate(a);
      g.fillStyle = color;
      g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(len * 0.25, -len * 0.55, len * 0.7, -len * 0.4, len, 0); g.bezierCurveTo(len * 0.7, len * 0.4, len * 0.25, len * 0.55, 0, 0); g.fill();
      g.strokeStyle = 'rgba(20,60,24,0.7)'; g.lineWidth = px(2);
      g.beginPath(); g.moveTo(len * 0.1, 0); g.lineTo(len * 0.85, 0); g.stroke();
      g.restore();
    };
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    const up = vine(1, 0), down = vine(-1, 0);
    for (const side of [-1, 1]) {
      const x = cx + side * at, top = up ? cy - half : cy - px(30), bottom = down ? cy + half : cy + px(38), bend = px(5 + 3 * h(side + 2));
      // Two strands wind around each other, crossing at both ends and in the middle, so they meet the next cell's.
      const strand = (k: number) => () => {
        const mid = (top + bottom) / 2;
        g.moveTo(x, bottom); g.quadraticCurveTo(x + k * bend * 1.6, (bottom + mid) / 2, x, mid); g.quadraticCurveTo(x - k * bend * 1.6, (mid + top) / 2, x, top);
        if (k === side && !up) { g.quadraticCurveTo(x + side * px(1), top - px(12), x - side * px(9), top - px(11)); g.quadraticCurveTo(x - side * px(15), top - px(6), x - side * px(9), top - px(3)); }
      };
      stem('#3f7d35', 5, strand(-side)); stem('#7fc257', 5, strand(side));
      // Leaves, alternating outward and inward, no two blocks alike.
      for (let i = 0; i < 3; i++) {
        const out = i === 1 ? -side : side, y = cy + px(-24 + 24 * i + 8 * (h(10 + i + side) - 0.5));
        const tilt = (i === 1 ? 0.75 : 0.45) + 0.4 * h(20 + i + side);
        leaf(x, y, out > 0 ? -tilt : Math.PI + tilt, px(i === 1 ? 12 : 23 + 5 * h(30 + i + side)), i % 2 ? '#8fd163' : h(40 + i + side) > 0.5 ? '#5cb04a' : '#4a9c43');
      }
      // A runner to the vine beside it, meeting the neighbor's half in the gap.
      if (vine(0, side)) stem('#7fc257', 4, () => { g.moveTo(x, cy + px(8)); g.quadraticCurveTo(x + side * px(6), cy + px(22), cx + side * half, cy + px(20)); });
    }
    g.restore();
  }
  private drawBlock(b: Block, x0: number, y0: number, row: number, grid?: World['grid'], col = 0): void {
    const g = this.ctx;
    if (b.kind === 'rotor') { this.drawRotor(b, x0, y0, row); if (b.ch) this.badge(x0 + CELL / 2, y0 + CELL / 2, b.ch); return; }
    if (b.kind === 'gem') { this.drawGem(b, x0, y0); return; }
    const x = x0 + CELL_INSET, y = y0 + CELL_INSET, s = CELL - 2 * CELL_INSET;
    if (b.slope !== undefined) {
      for (const h of [b, b.other]) {
        if (!h) continue;
        if (h.kind !== 'steel' && !h.steel) { this.drawHalf(h, x, y, s, row); continue; }
        this.drawSteel(h, x, y, s); // angled steel: only its half (REQ-084)
        if (h.steel) this.steelHalfSymbol(h, x, y, s);
      }
      return;
    }
    if (b.steel && b.kind === 'push') { this.drawSteel(b, x, y, s); this.pushArrow(x, y, s, 'rgba(30,36,48,0.5)'); return; } // steel push block (REQ-050)
    if (b.steel && (b.kind === 'fire' || b.kind === 'ice' || b.kind === 'heavy')) {
      // Steel fire, ice, and heavy blocks (REQ-126, REQ-133): a small colored icon on steel.
      this.drawSteel(b, x, y, s);
      this.elementIcon(b.kind, x0 + CELL / 2, y0 + CELL / 2, s * 0.24, STEEL_ICON[b.kind]);
      return;
    }
    if (b.steel && b.kind === 'flare') { this.drawSteel(b, x, y, s); this.steelFlare(b, x0 + CELL / 2, y0 + CELL / 2, s); return; } // steel flare block (REQ-133)
    g.fillStyle = blockColor(b, this.maxHp);
    g.beginPath();
    g.roundRect(x, y, s, s, px(10));
    g.fill();
    const cx = x0 + CELL / 2, cy = y0 + CELL / 2;
    if (b.slag) {
      // Slag (REQ-068): a dark crust with faintly glowing cracks.
      g.strokeStyle = heatColor(0.35, 0.55 + 0.15 * Math.sin(this.time * 2 + b.id));
      g.lineWidth = px(3);
      g.beginPath();
      for (let i = 0; i < 3; i++) {
        let px0 = x + s * (0.15 + 0.7 * hash01(b.id, i)), py0 = y + px(8);
        g.moveTo(px0, py0);
        for (let k = 1; k <= 4; k++) { px0 += (hash01(b.id, i * 7 + k) - 0.5) * s * 0.3; py0 += (s - px(16)) / 4; g.lineTo(px0, py0); }
      }
      g.stroke();
    }
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = px(4);
    const q = (n: number) => px(n);
    if (b.rubble) { this.drawRubble(b, x, y, s); return; }
    if (b.pole) {
      // Polarity block (REQ-093): its color, a light rim, and its sign in two corners.
      g.strokeStyle = POLE_COLOR[b.pole]; g.lineWidth = q(7);
      g.beginPath(); g.roundRect(x + q(4), y + q(4), s - q(8), s - q(8), q(8)); g.stroke();
      this.sign(x + q(20), y + q(20), b.pole, q(20), '#ffffff');
      this.sign(x + s - q(20), y + s - q(20), b.pole, q(20), '#ffffff');
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = px(4);
    }
    if (b.tough) {
      // Plated (REQ-090): a steel rim, and chevrons for the speed it takes to hurt it.
      g.strokeStyle = '#aab4c6'; g.lineWidth = q(9);
      g.beginPath(); g.roundRect(x + q(5), y + q(5), s - q(10), s - q(10), q(8)); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = q(6);
      g.beginPath();
      for (const d of [-32, 22]) { g.moveTo(cx - q(12), cy + q(d + 9)); g.lineTo(cx, cy + q(d)); g.lineTo(cx + q(12), cy + q(d + 9)); }
      g.stroke();
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = px(4);
    }
    if (b.key) {
      // Key block (REQ-088): an outline in its channel's color; the badge comes after the HP.
      g.strokeStyle = channelColor(b.key); g.lineWidth = q(7);
      g.beginPath(); g.roundRect(x + q(4), y + q(4), s - q(8), s - q(8), q(8)); g.stroke();
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = px(4);
    }
    switch (b.kind) {
      case 'steel':
        this.drawSteel(b, x, y, s);
        if (b.bulb) this.drawBulb(b.lamp!, this.lit.has(b.lamp!), cx, y, s, q);
        else if (b.lamp) this.drawLamp(b.lamp, cx, y, s, q);
        else if (b.beacon) this.drawBeacon(b.id, cx, y + s / 2, q);
        return;
      case 'bomb':
        g.strokeStyle = '#3b1d00';
        g.beginPath(); g.moveTo(x + s - q(18), y + q(8)); g.quadraticCurveTo(x + s - q(4), y + q(2), x + s - q(8), y + q(16)); g.stroke();
        break;
      case 'push':
        // A faint up arrow behind the HP number (REQ-050); one that hides a steel push block has a steel rim.
        this.pushArrow(x, y, s, 'rgba(255,255,255,0.32)');
        if (b.hidesPush) {
          g.strokeStyle = PAL.steel; g.lineWidth = q(6);
          g.beginPath(); g.roundRect(x + q(4), y + q(4), s - q(8), s - q(8), q(8)); g.stroke();
          g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = px(4);
        }
        break;
      case 'harden':
        g.strokeRect(x + q(7), y + q(7), s - q(14), s - q(14));
        break;
      case 'spread':
        this.drawVines(b.id, cx, cy, (dr, dc) => { const n = grid?.[row + dr]?.[col + dc]; return n?.t === 'block' && n.kind === 'spread'; });
        break;
      case 'chain':
        g.beginPath(); g.ellipse(x + q(14), cy, q(8), q(5), 0, 0, Math.PI * 2); g.ellipse(x + s - q(14), cy, q(8), q(5), 0, 0, Math.PI * 2); g.stroke();
        break;
      case 'fire': case 'ice': case 'heavy':
        this.elementIcon(b.kind, cx, cy, q(34));
        break;
      case 'jar': {
        // A glass jar with a lid, and fireflies blinking inside (REQ-100).
        g.strokeStyle = 'rgba(215,245,235,0.75)'; g.lineWidth = q(3);
        g.beginPath(); g.roundRect(x + q(14), y + q(18), s - q(28), s - q(26), q(8)); g.stroke();
        g.fillStyle = '#b08a4a'; g.beginPath(); g.roundRect(x + q(18), y + q(9), s - q(36), q(9), q(3)); g.fill();
        for (let i = 0; i < 4; i++) {
          const ph = this.time * (1.3 + i * 0.37) + b.id + i * 2.1, a = fireflyGlow(ph);
          g.fillStyle = `rgba(215,255,110,${0.25 + 0.75 * a})`;
          g.beginPath(); g.arc(cx + Math.sin(ph * 0.7) * q(14), cy + q(6) + Math.cos(ph * 0.9 + i) * q(14), q(3.2), 0, Math.PI * 2); g.fill();
        }
        break;
      }
      case 'moon': {
        // A moon block (REQ-106): a crescent, upper half of the block, with the HP over it.
        const glow = 0.75 + 0.15 * Math.sin(this.time * 1.8 + b.id);
        g.save();
        g.beginPath(); g.roundRect(x, y, s, s, q(10)); g.clip();
        g.fillStyle = `rgba(226,234,255,${glow * 0.75})`;
        g.beginPath(); g.arc(cx, cy, q(34), 0.35 * Math.PI, 1.65 * Math.PI); g.arc(cx + q(15), cy, q(28), 1.6 * Math.PI, 0.4 * Math.PI, true); g.closePath(); g.fill();
        g.restore();
        break;
      }
      case 'flare': {
        // A glowing golden core that slowly pulses (REQ-070).
        const pulse = 0.75 + 0.25 * Math.sin(this.time * 3 + b.id);
        const core = g.createRadialGradient(cx, cy, 0, cx, cy, q(40));
        core.addColorStop(0, `rgba(255,250,215,${0.95 * pulse})`); core.addColorStop(0.45, `rgba(255,214,110,${0.6 * pulse})`); core.addColorStop(1, 'rgba(255,190,60,0)');
        g.fillStyle = core;
        g.beginPath(); g.roundRect(x, y, s, s, q(10)); g.fill();
        break;
      }
      case 'mega':
        // A small ball and a big ball (REQ-058).
        g.fillStyle = 'rgba(255,240,210,0.4)';
        g.beginPath(); g.arc(x + q(20), y + s - q(20), q(8), 0, Math.PI * 2); g.fill();
        g.beginPath(); g.arc(x + s - q(24), y + q(24), q(16), 0, Math.PI * 2); g.fill();
        break;
    }
    if (b.frozen > 0) {
      // Frost overlay with ice crystals (REQ-030); thinner in its last shot, before it thaws.
      const thin = b.frozen === 1;
      g.fillStyle = `rgba(190,235,255,${thin ? 0.28 : 0.55})`;
      g.beginPath(); g.roundRect(x, y, s, s, q(10)); g.fill();
      g.strokeStyle = `rgba(255,255,255,${thin ? 0.45 : 0.9})`;
      g.lineWidth = q(3);
      g.beginPath();
      for (const [ax, ay, l] of [[x + q(18), y + q(20), 14], [x + s - q(20), y + s - q(22), 12], [x + s - q(22), y + q(18), 9]]) {
        for (let k = 0; k < 3; k++) {
          const a = (k * Math.PI) / 3;
          g.moveTo(ax - Math.cos(a) * q(l), ay - Math.sin(a) * q(l)); g.lineTo(ax + Math.cos(a) * q(l), ay + Math.sin(a) * q(l));
        }
      }
      g.stroke();
    }
    if (b.burn > 0) this.flames(x, y, s, b.id);
    if (row === 1 && !this.onBack) {
      // One row above the fail line: pulsing danger outline.
      g.strokeStyle = `rgba(255,59,85,${0.55 + 0.45 * Math.sin(this.time * 8)})`;
      g.lineWidth = q(7);
      g.beginPath(); g.roundRect(x + q(3), y + q(3), s - q(6), s - q(6), q(9)); g.stroke();
    }
    if (b.hidesSpinner) {
      g.fillStyle = 'rgba(255,209,102,0.35)';
      g.beginPath(); g.arc(cx, cy, q(30), 0, Math.PI * 2); g.fill();
    }
    if (b.kind === 'web' || this.onBack) return; // drawWebs labels a web with its HP; the back plane hides HP (REQ-067)
    this.text(String(b.hp), cx, cy + q(2), b.hp >= 100 ? q(30) : q(40), PAL.text);
    if (b.key) this.badge(cx, cy, b.key);
  }

  /** A gem (REQ-074, DES-036): a faceted emerald on a dark setting, a glint that sweeps by now and then, and its HP. */
  /** A coin stands in for a gem collected before (REQ-074): a gold disc with a spiral. */
  private drawCoin(b: Block, x0: number, y0: number): void {
    const g = this.ctx, q = (n: number) => px(n);
    const cx = x0 + CELL / 2, cy = y0 + CELL / 2, r = CELL * 0.44;
    // A slow spin: the disc narrows and widens.
    const squash = 0.75 + 0.25 * Math.abs(Math.cos(this.time * 1.6 + hash01(b.id, 5) * 6));
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, CELL * 0.65);
    glow.addColorStop(0, 'rgba(255,205,60,0.35)'); glow.addColorStop(1, 'rgba(255,205,60,0)');
    g.fillStyle = glow;
    g.fillRect(x0, y0, CELL, CELL);
    this.spiralCoin(cx, cy, r, squash);
    if (this.onBack) return;
    // A light outline keeps the HP readable over the spiral.
    g.font = `800 ${q(30)}px system-ui, -apple-system, Segoe UI, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = COIN_LIGHT; g.lineWidth = q(7); g.lineJoin = 'round';
    g.strokeText(String(b.hp), cx, cy + q(20));
    g.lineJoin = 'miter';
    g.fillStyle = '#3a2400';
    g.fillText(String(b.hp), cx, cy + q(20));
  }
  /** The mad-money symbol (DES-043): a gold disc with a rim and a spiral; `squash` narrows it as it spins. */
  private spiralCoin(cx: number, cy: number, r: number, squash = 1): void {
    const g = this.ctx;
    const face = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    face.addColorStop(0, COIN_LIGHT); face.addColorStop(0.5, COIN_GOLD); face.addColorStop(1, COIN_DARK);
    g.fillStyle = face;
    g.beginPath(); g.ellipse(cx, cy, r * squash, r, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = COIN_RIM;
    g.lineWidth = r * 0.1;
    g.beginPath(); g.ellipse(cx, cy, r * squash * 0.95, r * 0.95, 0, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = COIN_INK;
    g.lineWidth = r * 0.15;
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    for (const [x, y] of COIN_SPIRAL) g.lineTo(cx + x * r * squash, cy + y * r);
    g.stroke();
    g.lineCap = 'butt'; g.lineJoin = 'miter';
  }

  private drawGem(b: Block, x0: number, y0: number): void {
    if (this.coin) { this.drawCoin(b, x0, y0); return; }
    const g = this.ctx, q = (n: number) => px(n);
    const cx = x0 + CELL / 2, cy = y0 + CELL / 2, r = CELL * 0.5;
    const pts: [number, number][] = [[0, -0.92], [0.86, -0.42], [0.86, 0.42], [0, 0.92], [-0.86, 0.42], [-0.86, -0.42]];
    const at = ([dx, dy]: [number, number]): [number, number] => [cx + dx * r, cy + dy * r];
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, CELL * 0.6);
    glow.addColorStop(0, 'rgba(58,209,154,0.35)'); glow.addColorStop(1, 'rgba(58,209,154,0)');
    g.fillStyle = glow;
    g.fillRect(x0, y0, CELL, CELL);
    g.fillStyle = '#3ad19a';
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, ...at(p))); g.closePath(); g.fill();
    // Facets: a lighter table on top, darker sides below.
    const table: [number, number][] = [[0, -0.6], [0.5, -0.3], [0, 0], [-0.5, -0.3]];
    g.fillStyle = 'rgba(210,255,236,0.55)';
    g.beginPath(); table.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, ...at(p))); g.closePath(); g.fill();
    g.fillStyle = 'rgba(8,70,52,0.45)';
    g.beginPath(); g.moveTo(...at([0, 0])); g.lineTo(...at([0.86, 0.42])); g.lineTo(...at([0, 0.92])); g.lineTo(...at([-0.86, 0.42])); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(230,255,245,0.8)';
    g.lineWidth = q(3);
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, ...at(p))); g.closePath(); g.stroke();
    // A glint sweeps across every few seconds.
    const t = (this.time * 0.45 + hash01(b.id, 3)) % 1;
    if (t < 0.25) {
      const k = t / 0.25, gx = cx + (k * 2 - 1) * r * 0.7, gy = cy - r * 0.35;
      g.fillStyle = `rgba(255,255,255,${Math.sin(k * Math.PI) * 0.9})`;
      g.beginPath(); g.moveTo(gx, gy - q(10)); g.lineTo(gx + q(3), gy); g.lineTo(gx, gy + q(10)); g.lineTo(gx - q(3), gy); g.closePath(); g.fill();
    }
    if (!this.onBack) this.text(String(b.hp), cx, cy + q(2), q(34), '#ffffff');
  }

  /**
   * A channel (REQ-104): a teal tile with chevrons running its way, eased toward its direction the short way round
   * when a switch turns it.
   */
  /** A fuse line (REQ-124): a steel plate with a cord in a groove, joined to its neighbors; a lit cell shows the spark eating along it. */
  private drawFuseLine(cell: FuseLine, grid: (Cell | null)[][], r: number, c: number, x0: number, y0: number): void {
    const g = this.ctx, cx = x0 + CELL / 2, cy = y0 + CELL / 2, mask = fuseArms(grid, r, c);
    if (cell.lit === undefined) {
      if (this.fresh) { this.drawFusePlate(x0, y0); this.drawCord(x0, y0, mask, 1, false); }
      else this.stamp(this.fusePicture(mask), x0, y0, 2);
      return;
    }
    if (this.fresh) this.drawFusePlate(x0, y0);
    else this.stamp(this.picture('fuse plate', CELL, CELL, 2, () => this.drawFusePlate(0, 0)), x0, y0, 2);
    this.drawCord(x0, y0, mask, cell.lit / SPARK_STEPS, true); // a lit cell burns down from full to nothing over SPARK_STEPS
    const flick = 0.75 + 0.25 * Math.sin(this.time * 40 + r * 3 + c);
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, CELL * 0.45);
    glow.addColorStop(0, `rgba(255,240,180,${0.95 * flick})`);
    glow.addColorStop(0.35, `rgba(255,170,60,${0.6 * flick})`);
    glow.addColorStop(1, 'rgba(255,120,30,0)');
    g.fillStyle = glow;
    g.beginPath(); g.arc(cx, cy, CELL * 0.45, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff6d8';
    g.beginPath(); g.arc(cx, cy, px(4), 0, Math.PI * 2); g.fill();
  }
  /** An unlit fuse line cell with its cord toward the sides in `mask`. */
  private fusePicture(mask: number): HTMLCanvasElement {
    return this.picture(`fuse ${mask}`, CELL, CELL, 2, () => { this.drawFusePlate(0, 0); this.drawCord(0, 0, mask, 1, false); });
  }
  private drawFusePlate(x0: number, y0: number): void {
    const g = this.ctx, plate = g.createLinearGradient(x0, y0, x0, y0 + CELL);
    plate.addColorStop(0, '#8a919f'); plate.addColorStop(1, '#5c6370');
    g.fillStyle = plate;
    g.beginPath(); g.roundRect(x0 + CELL_INSET, y0 + CELL_INSET, CELL - 2 * CELL_INSET, CELL - 2 * CELL_INSET, px(4)); g.fill();
  }
  /** The cord from the middle toward each side in `mask` (or a short loose one), `left` of it still unburned. */
  private drawCord(x0: number, y0: number, mask: number, left: number, lit: boolean): void {
    const g = this.ctx, cx = x0 + CELL / 2, cy = y0 + CELL / 2;
    const arms = mask ? FUSE_SIDES.filter((_, k) => mask & (1 << k)) : [[-1, 0], [1, 0]] as const, reach = mask ? CELL / 2 : CELL * 0.3;
    g.save();
    g.lineCap = 'round';
    for (const [w, col] of [[px(11), 'rgba(20,12,6,0.85)'], [px(7), lit ? '#6b4a2a' : '#b98a4e']] as const) {
      g.strokeStyle = col; g.lineWidth = w;
      g.beginPath();
      for (const [dx, dy] of arms) { g.moveTo(cx, cy); g.lineTo(cx + dx * reach * left, cy + dy * reach * left); }
      g.stroke();
    }
    if (!lit) {
      // Twist marks, so it reads as a cord.
      g.strokeStyle = 'rgba(70,45,20,0.8)'; g.lineWidth = px(1.5);
      for (const [dx, dy] of arms) for (const t of [0.3, 0.7]) {
        const x = cx + dx * reach * t, y = cy + dy * reach * t;
        g.beginPath(); g.moveTo(x - dy * px(3) - dx * px(2), y - dx * px(3) - dy * px(2)); g.lineTo(x + dy * px(3) + dx * px(2), y + dx * px(3) + dy * px(2)); g.stroke();
      }
    }
    g.restore();
  }

  private drawChannel(cell: Channel, x0: number, y0: number): void {
    const g = this.ctx;
    const target = (cell.dir * Math.PI) / 4;
    const shown = this.turns.get(cell.id) ?? target;
    let d = (target - shown) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    const now = Math.abs(d) < 1e-3 ? target : shown + d * Math.min(1, this.frameDt * 12);
    this.turns.set(cell.id, now);
    const cx = x0 + CELL / 2, cy = y0 + CELL / 2, h = CELL / 2 - px(4), phase = (this.time * 1.6) % 1;
    // A tile that isn't turning is copied from its direction's sheet: a clip for each was most of what such a level cost (REQ-038).
    if (now === target && !this.fresh) this.stampFrame(this.channelSheet(cell.dir), LANE_COLS, Math.floor(phase * LANE_COLS * LANE_COLS), x0, y0, CELL);
    else this.drawLane(x0, y0, now, phase);
    if (cell.alt !== undefined) {
      // A splitter (REQ-135): a small hollow arrowhead at the edge where the ball after next goes.
      const a = (cell.alt * Math.PI) / 4, ux = Math.sin(a), uy = -Math.cos(a), r = h * 0.72, tx = cx + ux * r, ty = cy + uy * r;
      g.save();
      g.strokeStyle = 'rgba(170,255,238,0.7)'; g.lineWidth = px(4); g.lineJoin = 'round';
      g.beginPath(); g.moveTo(tx + ux * px(7), ty + uy * px(7)); g.lineTo(tx - ux * px(5) - uy * px(9), ty - uy * px(5) + ux * px(9));
      g.lineTo(tx - ux * px(5) + uy * px(9), ty - uy * px(5) - ux * px(9)); g.closePath(); g.stroke();
      g.restore();
    }
    if (cell.ch) this.badge(cx, cy, cell.ch);
  }

  /** Every frame of a channel tile's drifting chevrons, for one of the eight directions. */
  private channelSheet(dir: number): HTMLCanvasElement {
    const d = ((dir % 8) + 8) % 8;
    return this.sheet(`channel ${d}`, CELL, LANE_COLS, (_, f) => this.drawLane(0, 0, (d * Math.PI) / 4, (f + 0.5) / (LANE_COLS * LANE_COLS)));
  }

  /** A channel tile pointing `now` radians clockwise from up, its chevrons `phase` (0..1) of the way to the next one's place. */
  private drawLane(x0: number, y0: number, now: number, phase: number): void {
    const g = this.ctx, cx = x0 + CELL / 2, cy = y0 + CELL / 2, h = CELL / 2 - px(4);
    g.save();
    g.fillStyle = 'rgba(30,150,135,0.28)';
    g.strokeStyle = 'rgba(80,230,205,0.75)';
    g.lineWidth = px(3);
    g.beginPath(); g.roundRect(cx - h, cy - h, h * 2, h * 2, px(10)); g.fill(); g.stroke();
    g.beginPath(); g.roundRect(cx - h, cy - h, h * 2, h * 2, px(10)); g.clip();
    g.translate(cx, cy);
    g.rotate(now);
    // A lane along the channel's way (up, once rotated): two rails, and narrow chevrons drifting between them.
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(80,230,205,0.6)';
    g.lineWidth = px(3);
    g.beginPath(); g.moveTo(-px(14), -CELL); g.lineTo(-px(14), CELL); g.moveTo(px(14), -CELL); g.lineTo(px(14), CELL); g.stroke();
    const step = CELL * 0.34;
    g.lineWidth = px(5);
    for (let i = -2; i <= 2; i++) {
      const y = -(i + phase) * step;
      const fade = 1 - Math.abs(y) / (CELL * 0.62);
      if (fade <= 0) continue;
      g.strokeStyle = `rgba(170,255,238,${(0.95 * fade).toFixed(3)})`;
      g.beginPath(); g.moveTo(-px(7), y + px(8)); g.lineTo(0, y - px(4)); g.lineTo(px(7), y + px(8)); g.stroke();
    }
    g.restore();
  }

  /** A rotating block, eased toward its current 45° step (REQ-059). */
  private drawRotor(b: Block, x0: number, y0: number, row: number): void {
    const g = this.ctx;
    const target = ((b.turn ?? 0) * Math.PI) / 4;
    const shown = this.turns.get(b.id) ?? target;
    const now = shown + (target - shown) * Math.min(1, this.frameDt * 14);
    this.turns.set(b.id, Math.abs(target - now) < 1e-3 ? target : now);
    const cx = x0 + CELL / 2, cy = y0 + CELL / 2, h = ROTOR_SIDE / 2;
    g.save();
    g.translate(cx, cy);
    g.rotate(now);
    if (b.steel) {
      // Rotating steel (REQ-069): the steel look on the smaller square, a turn arrow, and no HP.
      this.drawSteel(b, -h, -h, 2 * h);
      g.strokeStyle = 'rgba(30,36,48,0.55)';
      g.lineWidth = px(4);
      g.beginPath(); g.arc(0, 0, h * 0.5, -Math.PI * 0.9, -Math.PI * 0.1); g.stroke();
      g.restore();
      return;
    }
    g.fillStyle = blockColor(b, this.maxHp);
    g.beginPath(); g.roundRect(-h, -h, 2 * h, 2 * h, px(6)); g.fill();
    // A turn arrow along the edge.
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = px(4);
    g.beginPath(); g.arc(0, 0, h * 0.72, -Math.PI * 0.9, -Math.PI * 0.1); g.stroke();
    if (row === 1 && !this.onBack) {
      g.strokeStyle = `rgba(255,59,85,${0.55 + 0.45 * Math.sin(this.time * 8)})`;
      g.lineWidth = px(7);
      g.beginPath(); g.roundRect(-h + px(3), -h + px(3), 2 * h - px(6), 2 * h - px(6), px(6)); g.stroke();
    }
    g.restore();
    if (b.frozen > 0) {
      g.fillStyle = `rgba(190,235,255,${b.frozen === 1 ? 0.28 : 0.55})`;
      g.beginPath(); g.arc(cx, cy, h, 0, Math.PI * 2); g.fill();
    }
    if (b.burn > 0) this.flames(cx - h, cy - h, 2 * h, b.id);
    if (!this.onBack) this.text(String(b.hp), cx, cy + px(2), b.hp >= 100 ? px(26) : px(34), PAL.text);
  }

  /** Element symbols: flame, snowflake, weight (REQ-030). */
  private elementIcon(kind: 'fire' | 'ice' | 'heavy', cx: number, cy: number, r: number, color?: string): void {
    const g = this.ctx;
    g.save();
    g.globalAlpha = color ? 1 : 0.55;
    g.translate(cx, cy);
    if (kind === 'fire') {
      g.fillStyle = color ?? '#ffe08a';
      g.beginPath();
      g.moveTo(0, -r);
      g.bezierCurveTo(r * 0.9, -r * 0.2, r * 0.8, r * 0.9, 0, r);
      g.bezierCurveTo(-r * 0.8, r * 0.9, -r * 0.9, -r * 0.1, -r * 0.2, -r * 0.4);
      g.bezierCurveTo(-r * 0.1, -r * 0.1, 0, -r * 0.5, 0, -r);
      g.fill();
    } else if (kind === 'ice') {
      g.strokeStyle = color ?? '#ffffff';
      g.lineWidth = r * (color ? 0.22 : 0.16);
      g.lineCap = 'round';
      g.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI) / 3 + Math.PI / 2;
        const dx = Math.cos(a) * r, dy = Math.sin(a) * r;
        g.moveTo(-dx, -dy); g.lineTo(dx, dy);
        for (const sgn of [1, -1]) {
          const bx = dx * 0.6 * sgn, by = dy * 0.6 * sgn;
          g.moveTo(bx, by); g.lineTo(bx + (Math.cos(a + 0.8) * r * 0.3) * sgn, by + (Math.sin(a + 0.8) * r * 0.3) * sgn);
          g.moveTo(bx, by); g.lineTo(bx + (Math.cos(a - 0.8) * r * 0.3) * sgn, by + (Math.sin(a - 0.8) * r * 0.3) * sgn);
        }
      }
      g.stroke();
    } else {
      g.fillStyle = color ?? '#2b241d';
      g.beginPath();
      g.moveTo(-r * 0.55, -r * 0.35); g.lineTo(r * 0.55, -r * 0.35); g.lineTo(r * 0.85, r * 0.8); g.lineTo(-r * 0.85, r * 0.8);
      g.closePath(); g.fill();
      g.strokeStyle = color ?? '#2b241d';
      g.lineWidth = r * 0.18;
      g.beginPath(); g.arc(0, -r * 0.55, r * 0.3, Math.PI, 0); g.stroke();
    }
    g.restore();
  }

  /** A steel flare block (REQ-133): a small golden core that slowly pulses on the steel. */
  private steelFlare(b: Block, cx: number, cy: number, s: number): void {
    const g = this.ctx;
    const pulse = 0.75 + 0.25 * Math.sin(this.time * 3 + b.id);
    const r = s * 0.3;
    const core = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    core.addColorStop(0, `rgba(255,250,215,${pulse})`); core.addColorStop(0.5, `rgba(255,196,60,${0.85 * pulse})`); core.addColorStop(1, 'rgba(230,150,20,0)');
    g.fillStyle = core;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  }

  /** Animated flames over a burning block (REQ-044). */
  private flames(x: number, y: number, s: number, seed: number): void {
    const g = this.ctx;
    g.fillStyle = 'rgba(255,110,30,0.28)';
    g.beginPath(); g.roundRect(x, y, s, s, px(10)); g.fill();
    for (let i = 0; i < 4; i++) {
      const fx = x + s * (0.15 + i * 0.23);
      const h = s * (0.35 + 0.2 * Math.sin(this.time * 13 + seed + i * 1.7));
      const base = y + s * 0.95;
      g.fillStyle = i % 2 ? 'rgba(255,200,60,0.9)' : 'rgba(255,90,20,0.9)';
      g.beginPath();
      g.moveTo(fx - s * 0.1, base);
      g.quadraticCurveTo(fx - s * 0.08, base - h * 0.6, fx + Math.sin(this.time * 9 + i) * s * 0.04, base - h);
      g.quadraticCurveTo(fx + s * 0.08, base - h * 0.6, fx + s * 0.1, base);
      g.fill();
    }
  }

  private drawWalls(w: World): void {
    this.drawWallBeams(w);
    // A switched wall (REQ-087) wears its channel's badge in the middle.
    for (const m of w.walls) {
      if (!m.ch || (m.axis === 'h' && m.row >= VISIBLE_ROWS)) continue;
      const half = (m.len * CELL) / 2;
      const [x, y] = m.axis === 'h' ? [m.x + half, cellY(m.row) + CELL / 2] : m.axis === 'creep' ? [cellX(m.col) + half, m.y + CELL / 2]
        : m.axis === 'v' ? [cellX(m.col) + CELL / 2, m.y + half] : [m.x + CELL / 2, m.y + half];
      const across = m.axis === 'h' || m.axis === 'creep', hw = across ? half : CELL / 2, hh = across ? CELL / 2 : half, pulse = this.onBack ? 0 : this.pulses.get(m.ch) ?? 0;
      if (pulse > 0) {
        this.ctx.save();
        this.ctx.globalAlpha = pulse; this.ctx.strokeStyle = channelColor(m.ch); this.ctx.lineWidth = px(8);
        this.ctx.beginPath(); this.ctx.roundRect(x - hw, y - hh, hw * 2, hh * 2, px(12)); this.ctx.stroke();
        this.ctx.restore();
      }
      this.chip(x, y, m.ch);
    }
  }
  private drawWallBeams(w: World): void {
    const g = this.ctx;
    for (const m of w.walls) {
      if (m.axis === 'h' && m.row >= VISIBLE_ROWS) continue;
      g.save();
      // Draw in a local frame where the wall travels along +x (DES-013): vertical walls are the same
      // beam turned upright, local x measured upward from the bottom of row 0.
      let bx: number, r0: number, r1: number;
      if (m.axis === 'creep' || m.axis === 'creepX') {
        // Creeping wall (REQ-062, REQ-066): the same beam with no rail, and chevrons along it pointing the way it
        // creeps. A sideways one is drawn in a frame turned upright: local x runs up, local y runs right.
        let x0: number, up: number;
        if (m.axis === 'creep') {
          g.translate(0, m.y + CELL / 2);
          x0 = cellX(m.col);
          up = m.dir === 1 ? -1 : 1; // local y of "ahead"
        } else {
          g.translate(m.x + CELL / 2, m.y + m.len * CELL);
          g.rotate(-Math.PI / 2);
          x0 = 0;
          up = m.dir;
        }
        this.drawBeam(x0, m.len * CELL, x0 + px(10), x0 + px(10), 0);
        g.strokeStyle = 'rgba(120,255,220,0.9)';
        g.lineWidth = px(5);
        g.lineCap = 'round';
        g.beginPath();
        for (let k = 0; k < m.len; k++) {
          const ax = x0 + k * CELL + CELL / 2;
          g.moveTo(ax - px(12), -up * px(5)); g.lineTo(ax, up * px(7)); g.lineTo(ax + px(12), -up * px(5));
        }
        g.stroke();
        g.restore();
        continue;
      }
      if (m.axis === 'h') {
        g.translate(0, cellY(m.row) + CELL / 2);
        bx = m.x; r0 = cellX(m.min); r1 = cellX(m.max) + m.len * CELL;
      } else {
        const base = cellY(0) + CELL;
        g.translate(cellX(m.col) + CELL / 2, base);
        g.rotate(-Math.PI / 2);
        bx = base - (m.y + m.len * CELL); r0 = m.min * CELL; r1 = (m.max + m.len) * CELL;
      }
      this.drawBeam(bx, m.len * CELL, r0, r1, m.max > m.min ? m.dir : 0);
      g.restore();
    }
  }

  /** A machine-like beam from local x = bx, `len` long, centred on y = 0, with a rail from r0 to r1. */
  private drawBeam(bx: number, len: number, r0: number, r1: number, dir: number): void {
    const g = this.ctx;
    const wd = len - 2 * CELL_INSET, x = bx + CELL_INSET, h = CELL - 2 * CELL_INSET, y = -h / 2;
    // Rail showing the range of travel.
    g.strokeStyle = 'rgba(150,160,185,0.35)';
    g.lineWidth = px(6);
    g.beginPath(); g.moveTo(r0 + px(10), 0); g.lineTo(r1 - px(10), 0); g.stroke();
    g.fillStyle = 'rgba(150,160,185,0.5)';
    for (const rx of [r0 + px(10), r1 - px(10)]) { g.beginPath(); g.arc(rx, 0, px(7), 0, Math.PI * 2); g.fill(); }
    // The body is a picture drawn once (REQ-038): on a tablet its clip and stripes cost more than all the rest.
    if (this.fresh) { g.save(); g.translate(x, y); this.drawBeamBody(0, 0, wd, h); g.restore(); }
    else this.stamp(this.beamPicture(wd, h), x, y, 2);
    // Chevrons showing the direction of travel.
    if (dir) {
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = px(5);
      const mid = x + wd / 2;
      for (const n of [-1, 0, 1]) {
        const ax = mid + n * px(22);
        g.beginPath(); g.moveTo(ax - dir * px(7), -px(9)); g.lineTo(ax + dir * px(7), 0); g.lineTo(ax - dir * px(7), px(9)); g.stroke();
      }
    }
  }

  private beamPicture(wd: number, h: number): HTMLCanvasElement { return this.picture(`beam ${wd} ${h}`, wd, h, 2, () => this.drawBeamBody(0, 0, wd, h)); }

  /** A beam's metal, stripes, end caps, and rivets, with its top left corner at (x, y). */
  private drawBeamBody(x: number, y: number, wd: number, h: number): void {
    const g = this.ctx;
    // Beam body with a metallic gradient.
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#c9d0de'); grad.addColorStop(0.5, '#7d869b'); grad.addColorStop(1, '#4b5264');
    g.fillStyle = grad;
    g.beginPath(); g.roundRect(x, y, wd, h, px(10)); g.fill();
    // Hazard stripes along both long bands.
    g.save();
    g.beginPath(); g.rect(x + px(14), y + px(6), wd - px(28), px(18)); g.rect(x + px(14), y + h - px(24), wd - px(28), px(18)); g.clip();
    g.fillStyle = '#ffc93c';
    g.fillRect(x, y, wd, h);
    g.fillStyle = '#232631';
    for (let sx = x - h; sx < x + wd + h; sx += px(28)) {
      g.beginPath(); g.moveTo(sx, y + h); g.lineTo(sx + px(14), y + h); g.lineTo(sx + px(14) + h, y); g.lineTo(sx + h, y); g.fill();
    }
    g.restore();
    // End caps and rivets.
    g.fillStyle = '#353a48';
    g.beginPath(); g.roundRect(x, y, px(12), h, px(6)); g.roundRect(x + wd - px(12), y, px(12), h, px(6)); g.fill();
    g.fillStyle = '#dfe4ee';
    for (const rx of [x + px(6), x + wd - px(6)]) for (const ry of [y + px(12), y + h - px(12)]) { g.beginPath(); g.arc(rx, ry, px(3), 0, Math.PI * 2); g.fill(); }
  }

  private drawWebs(w: World): void {
    const g = this.ctx;
    for (const web of w.webs) {
      const cells: [number, number][] = [];
      for (let r = 0; r < Math.min(VISIBLE_ROWS, w.grid.length); r++)
        for (let c = 0; c < COLS; c++) {
          const cell = w.grid[r][c];
          if (cell && cell.t === 'block' && cell.webId === web.id) cells.push([r, c]);
        }
      if (!cells.length) continue;
      // A large spider's web is drawn bigger, its strands overhanging the neighbors (REQ-018).
      const big = w.spiders.find((sp) => sp.id === web.spiderId)?.type === 'large' ? 1.35 : 1;
      g.strokeStyle = PAL.web;
      g.lineWidth = px(2) * (big > 1 ? 1.4 : 1);
      for (const [r, c] of cells) {
        const cx = cellX(c) + CELL / 2, cy = cellY(r) + CELL / 2;
        const k = (w.grid[r][c] as Block).kind === 'web' ? big : 1;
        g.beginPath();
        const spokes = k > 1 ? 12 : 8;
        for (let i = 0; i < spokes; i++) {
          const a = (i / spokes) * Math.PI * 2;
          g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * px(50) * k, cy + Math.sin(a) * px(50) * k);
        }
        for (const rad of (k > 1 ? [px(14), px(26), px(38), px(50), px(62)] : [px(18), px(32), px(46)])) {
          for (let i = 0; i <= 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const px = cx + Math.cos(a) * rad, py = cy + Math.sin(a) * rad;
            if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
          }
        }
        g.stroke();
      }
      if (this.onBack) continue; // no numbers there (REQ-067)
      const [r0, c0] = cells[0];
      const cx = cellX(c0) + CELL / 2, cy = cellY(r0) + CELL - px(18);
      g.fillStyle = 'rgba(20,20,40,0.8)';
      g.beginPath(); g.roundRect(cx - px(40), cy - px(16), px(80), px(32), px(8)); g.fill();
      this.text(`web ${web.hp}${web.balls.length ? ` · ${web.balls.length}●` : ''}`, cx, cy + 1, px(20), '#fff');
    }
  }

  private drawSpiders(w: World, off: number, back = false): void {
    const g = this.ctx, a0 = g.globalAlpha;
    for (const s of w.spiders) {
      const onGrid = s.state === 'webbing' || s.state === 'crawling' || s.state === 'settling';
      const curled = s.curl > 0;
      const y = s.y + (onGrid ? off : 0);
      if (!onGrid) {
        g.strokeStyle = 'rgba(220,220,240,0.6)';
        g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(s.x, 0); g.lineTo(s.x, y); g.stroke();
      }
      const moving = !curled && s.state !== 'hanging' && s.state !== 'webbing';
      const speed = s.state === 'crawling' ? 10 : 18;
      if (s.state === 'webbing') this.spiderBody(s.x, y - px(8), 0, false, 0.8, false, s.type);
      else if (curled) {
        g.globalAlpha = 0.75 * a0;
        this.spiderBody(s.x, y + px(6), 0, false, 0.8, true, s.type);
        g.globalAlpha = a0;
      } else this.spiderBody(s.x, y, moving ? Math.sin(this.time * speed) * 0.25 : 0, false, 1, false, s.type);
      if (s.state !== 'webbing' && !back) {
        // Hit points as pips above the spider.
        g.fillStyle = curled ? 'rgba(255,255,255,0.4)' : '#ff8fb0';
        // Above the spider, or below it when it hangs at the top edge.
        const sr = SPIDER_R * SPIDER_LOOK[s.type].scale;
        const py = y - sr - px(16) < px(10) ? y + sr + px(18) : y - sr - px(16);
        for (let i = 0; i < s.hp; i++) {
          g.beginPath(); g.arc(s.x + (i - (s.hp - 1) / 2) * px(16), py, px(5), 0, Math.PI * 2); g.fill();
        }
      }
    }
    for (const f of this.fallers) {
      if (!!f.back !== back) continue;
      f.vy += px(1800) * (1 / 60);
      f.y += f.vy * (1 / 60);
      f.life -= 1 / 60;
      g.globalAlpha = Math.max(0, Math.min(1, f.life)) * a0;
      this.spiderBody(f.x, f.y, 0, true, 1, false, f.type);
      g.globalAlpha = a0;
    }
    this.fallers = this.fallers.filter((f) => f.life > 0 && f.y < LOGICAL_H + 50);
  }

  private spiderBody(x: number, y: number, wiggle: number, upsideDown = false, scale = 1, curled = false, type: SpiderType = 'standard'): void {
    const g = this.ctx;
    const L = SPIDER_LOOK[type];
    g.save();
    g.translate(x, y);
    const k = (scale * L.scale * SPIDER_R) / 22; // body drawn at radius 22
    g.scale(k, k);
    if (upsideDown) g.rotate(Math.PI);
    g.strokeStyle = L.leg;
    g.lineWidth = L.legW;
    g.lineCap = 'round';
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const a = -0.9 + i * 0.6 + wiggle * (i % 2 ? 1 : -1);
        g.beginPath();
        g.moveTo(0, 0);
        if (curled) {
          // Legs folded in over the body.
          g.lineTo(side * Math.cos(a) * 14, Math.sin(a) * 10);
          g.lineTo(side * 4, Math.sin(a) * 6 + 4);
        } else {
          g.lineTo(side * Math.cos(a) * 22 * L.legLen, Math.sin(a) * 18 * L.legLen);
          g.lineTo(side * Math.cos(a) * 34 * L.legLen, Math.sin(a) * 18 * L.legLen + 12);
        }
        g.stroke();
      }
    }
    g.fillStyle = L.body;
    g.beginPath(); g.ellipse(0, 4, 22 * L.bw, 22 * L.bh, 0, 0, Math.PI * 2); g.fill();
    if (L.mark) {
      // An hourglass marking on the large spider's back.
      g.fillStyle = L.mark;
      g.beginPath();
      g.moveTo(-6, -2); g.lineTo(6, -2); g.lineTo(1.5, 6); g.lineTo(6, 14); g.lineTo(-6, 14); g.lineTo(-1.5, 6); g.closePath();
      g.fill();
    }
    g.fillStyle = L.head;
    g.beginPath(); g.arc(0, -12, type === 'small' ? 7.5 : 10, 0, Math.PI * 2); g.fill();
    g.fillStyle = type === 'small' ? '#ffe14d' : '#ff4466';
    g.beginPath(); g.arc(-4, -14, 2.5, 0, Math.PI * 2); g.arc(4, -14, 2.5, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  private drawRings(dt: number): void {
    const g = this.ctx;
    for (const r of this.rings) {
      r.t += dt;
      const k = Math.min(1, r.t / r.life);
      g.globalAlpha = 1 - k;
      g.strokeStyle = r.color;
      g.lineWidth = r.width * (1 - k) + px(2);
      g.beginPath(); g.arc(r.x, r.y, r.r0 + (r.r1 - r.r0) * (1 - (1 - k) * (1 - k)), 0, Math.PI * 2); g.stroke();
    }
    g.globalAlpha = 1;
    this.rings = this.rings.filter((r) => r.t < r.life);
  }

  private drawStrands(dt: number): void {
    const g = this.ctx;
    g.strokeStyle = PAL.web;
    g.lineWidth = px(3);
    g.lineCap = 'round';
    for (const s of this.strands) {
      s.life -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= 0.94;
      s.vy = s.vy * 0.94 + px(900) * dt;
      s.a += s.va * dt;
      g.globalAlpha = Math.max(0, s.life / 0.6);
      const dx = Math.cos(s.a) * s.len / 2, dy = Math.sin(s.a) * s.len / 2;
      g.beginPath();
      g.moveTo(s.x - dx, s.y - dy);
      g.quadraticCurveTo(s.x + dy * 0.4, s.y - dx * 0.4, s.x + dx, s.y + dy);
      g.stroke();
    }
    g.globalAlpha = 1;
    this.strands = this.strands.filter((s) => s.life > 0);
  }

  private drawFlashes(dt: number): void {
    const g = this.ctx;
    for (const f of this.flashes) {
      f.life -= dt;
      g.globalAlpha = Math.max(0, f.life * 4);
      if (f.line) { g.strokeStyle = '#fff36b'; g.lineWidth = px(12); g.beginPath(); g.moveTo(f.line[0], f.line[1]); g.lineTo(f.line[2], f.line[3]); g.stroke(); }
      else if (f.kind === 'h') { g.fillStyle = '#fff36b'; g.fillRect(0, cellY(f.r) + CELL / 2 - px(6), W, px(12)); }
      else if (f.kind === 'v') { g.fillStyle = '#fff36b'; g.fillRect(cellX(f.c) + CELL / 2 - px(6), 0, px(12), cellY(0) + CELL); }
    }
    g.globalAlpha = 1;
    this.flashes = this.flashes.filter((f) => f.life > 0);
    // Channel streaks (REQ-104): a bright line from the center along the way out, fading.
    g.lineCap = 'round';
    for (const s of this.streaks) {
      s.life -= dt;
      const k = Math.max(0, s.life / 0.3), len = CELL * (0.6 + 1.2 * (1 - k));
      g.strokeStyle = `rgba(170,255,238,${(0.85 * k).toFixed(3)})`;
      g.lineWidth = px(8) * k + px(2);
      g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x + Math.sin(s.a) * len, s.y - Math.cos(s.a) * len); g.stroke();
    }
    this.streaks = this.streaks.filter((s) => s.life > 0);
  }

  private drawBlasts(dt: number): void {
    const g = this.ctx;
    for (const b of this.blasts) {
      b.t += dt;
      const R = CELL * 2.6; // covers the 5 × 5 blast
      if (b.t < 0.12) {
        g.fillStyle = `rgba(255,255,240,${0.85 * (1 - b.t / 0.12)})`;
        g.beginPath(); g.arc(b.x, b.y, R * 0.9, 0, Math.PI * 2); g.fill();
      }
      const fire = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, R * Math.min(1, b.t / 0.15));
      const a = Math.max(0, 1 - b.t / 0.45);
      fire.addColorStop(0, `rgba(255,240,170,${a})`);
      fire.addColorStop(0.5, `rgba(255,140,40,${a * 0.8})`);
      fire.addColorStop(1, 'rgba(255,60,20,0)');
      g.fillStyle = fire;
      g.beginPath(); g.arc(b.x, b.y, R, 0, Math.PI * 2); g.fill();
      for (const [delay, color] of [[0, '255,230,160'], [0.08, '255,120,60']] as const) {
        const t = (b.t - delay) / 0.45;
        if (t <= 0 || t >= 1) continue;
        g.strokeStyle = `rgba(${color},${1 - t})`;
        g.lineWidth = px(14) * (1 - t) + px(2);
        g.beginPath(); g.arc(b.x, b.y, R * (0.3 + t), 0, Math.PI * 2); g.stroke();
      }
    }
    this.blasts = this.blasts.filter((b) => b.t < 0.6);
  }

  private drawFloaters(dt: number): void {
    const g = this.ctx;
    for (const f of this.floaters) {
      f.t += dt;
      const k = f.t / f.life;
      g.globalAlpha = Math.max(0, k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
      const size = f.pop ? f.size * (k < 0.15 ? 0.5 + (k / 0.15) * 0.6 : k < 0.25 ? 1.1 - ((k - 0.15) / 0.1) * 0.1 : 1) : f.size;
      const y = f.y - (f.pop ? 0 : CELL * 0.9 * k);
      g.save();
      if (f.back) {
        // On the board behind: the same projection, dimming, and blur as the rest of it.
        g.translate(FCX, FCY); g.scale(BACK_SCALE, BACK_SCALE); g.translate(-FCX, -FCY);
        g.globalAlpha *= BACK_ALPHA + 0.15;
        g.filter = `blur(${px(BACK_BLUR / 2)}px)`;
      }
      g.lineWidth = size * 0.12;
      g.strokeStyle = 'rgba(10,12,30,0.85)';
      g.font = `800 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const write = (s: string, x: number) => {
        g.strokeText(s, x, y);
        g.fillStyle = f.color;
        g.fillText(s, x, y);
      };
      if (f.coin) {
        // "+", the coin, and the amount, centered together.
        g.textAlign = 'left';
        const r = size * 0.4, gap = size * 0.1, plus = g.measureText('+').width;
        const x0 = f.x - (plus + r * 2 + gap * 2 + g.measureText(f.text).width) / 2;
        write('+', x0);
        write(f.text, x0 + plus + r * 2 + gap * 2);
        this.spiralCoin(x0 + plus + gap + r, y, r);
      } else write(f.text, f.x);
      g.restore();
    }
    g.globalAlpha = 1;
    this.floaters = this.floaters.filter((f) => f.t < f.life);
  }

  /** Faint ball paths for the effects viewer (REQ-053). */
  private drawTraces(traces: { x: number; y: number }[][]): void {
    const g = this.ctx;
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.lineWidth = px(3);
    g.lineJoin = 'round';
    g.beginPath();
    for (const t of traces) {
      if (t.length < 2) continue;
      g.moveTo(t[0].x, t[0].y);
      for (let i = 1; i < t.length; i++) g.lineTo(t[i].x, t[i].y);
    }
    g.stroke();
    g.restore();
  }

  /** `held`: balls in a bird's claws. They keep the speed they were caught with, so they get no trail. */
  private drawBalls(w: World, held: ReadonlySet<BallT>): void {
    const g = this.ctx;
    // Each ball is colored by its own madness (DEC-022), so a ball released from a web keeps its look.
    // Short trails for madness, element, and Mutual balls; a long comet tail while Meteor is active.
    g.lineCap = 'round';
    for (const b of w.balls) {
      if (b.state !== 'flying' || held.has(b) || (!b.mutation && !b.mad.length && !b.mutual && b.accel <= 1)) continue;
      const hot = hotMeteor(b);
      // Accelerated balls (REQ-056) leave a longer trail, so their speed shows.
      const k = (hot ? 0.075 : 0.03) * (b.accel > 1 ? 1 + (b.accel - 1) * 1.5 : 1);
      const tx = b.x - b.vx * k, ty = b.y - b.vy * k;
      const grad = g.createLinearGradient(b.x, b.y, tx, ty);
      grad.addColorStop(0, hot ? '#ffffff' : colorOf(b));
      if (hot) grad.addColorStop(0.3, MADNESS_COLOR.meteor);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.strokeStyle = grad;
      g.lineWidth = b.r * (hot ? 1.9 : 1.6);
      g.globalAlpha = hot ? 0.85 : 0.6;
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(tx, ty); g.stroke();
    }
    g.globalAlpha = 1;
    this.drawWings(w.balls);
    // Batched fill per color.
    const groups = new Map<string, World['balls']>();
    for (const b of w.balls) {
      if (b.state !== 'flying') continue;
      const c = colorOf(b);
      if (!groups.has(c)) groups.set(c, []);
      groups.get(c)!.push(b);
    }
    for (const [c, bs] of groups) {
      g.fillStyle = c;
      g.beginPath();
      for (const b of bs) { g.moveTo(b.x + b.r, b.y); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); }
      g.fill();
    }
    // Falling balls (Recall, halt; REQ-013): no trail, a little see-through, since they no longer collide.
    g.globalAlpha = 0.7;
    for (const b of w.balls) {
      if (b.state !== 'falling') continue;
      g.fillStyle = colorOf(b);
      g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    // Combined madness: a ring in the second type's color (DES-011); Mutual balls with a madness: an outer gold ring.
    const rings = new Map<string, { b: BallT; rr: number }[]>();
    const ring = (c: string, b: BallT, rr: number) => { if (!rings.has(c)) rings.set(c, []); rings.get(c)!.push({ b, rr }); };
    for (const b of w.balls) {
      // A bird's throw (REQ-103): an amber ring until its talon strike lands.
      if (b.state === 'flying' && b.talon) ring('#ffb347', b, b.r + BALL_R * 0.9);
      if (b.state !== 'flying' || b.mutation) continue;
      if (b.mad.length >= 2) ring(madColor(b, b.mad[1]), b, b.r);
      if (b.mutual && b.mad.length) ring(MADNESS_COLOR.mutual, b, b.r + BALL_R * 0.45);
    }
    g.lineWidth = BALL_R * 0.5;
    for (const [c, bs] of rings) {
      g.strokeStyle = c;
      g.beginPath();
      for (const { b, rr } of bs) { g.moveTo(b.x + rr, b.y); g.arc(b.x, b.y, rr, 0, Math.PI * 2); }
      g.stroke();
    }
    // Active Meteor balls have a white-hot core (DES-013).
    g.fillStyle = '#ffffff';
    g.beginPath();
    for (const b of w.balls) {
      if (b.state !== 'flying' || !hotMeteor(b)) continue;
      g.moveTo(b.x + b.r * 0.5, b.y); g.arc(b.x, b.y, b.r * 0.5, 0, Math.PI * 2);
    }
    g.fill();
    // Giga balls (REQ-058): the Mega color at the rim, brightening to a near-white center.
    for (const b of w.balls) {
      if (b.state !== 'flying' || !b.giga) continue;
      const grad = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.35, GIGA_CORE);
      grad.addColorStop(1, MADNESS_COLOR.mega);
      g.fillStyle = grad;
      g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.fill();
    }
    // Polarized balls (REQ-093): a ring in the pole's color and the sign inside, whatever the ball's own color.
    for (const b of w.balls) {
      if (b.state !== 'flying' || !b.pole) continue;
      g.strokeStyle = POLE_COLOR[b.pole]; g.lineWidth = BALL_R * 0.55;
      g.beginPath(); g.arc(b.x, b.y, b.r + BALL_R * 0.3, 0, Math.PI * 2); g.stroke();
      this.sign(b.x, b.y, b.pole, b.r * 1.25, b.pole === 1 ? '#b3122a' : '#0f4bb0');
    }
    // Charged balls glow white, pointing up (REQ-050).
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = BALL_R * 0.4;
    g.beginPath();
    for (const b of w.balls) {
      if (b.state !== 'flying' || !b.charged) continue;
      const rr = b.r + BALL_R * 0.6;
      g.moveTo(b.x - rr * 0.7, b.y - rr * 0.2); g.lineTo(b.x, b.y - rr); g.lineTo(b.x + rr * 0.7, b.y - rr * 0.2);
    }
    g.stroke();
  }

  /**
   * A ball a bird has thrown has wings while it homes (REQ-103): two thin, pale, gold-edged wings that beat fast on either side, swept
   * back from the way it flies, fading out as the homing ends.
   */
  private drawWings(balls: World['balls']): void {
    const g = this.ctx;
    for (const b of balls) {
      if (b.state !== 'flying' || !b.homing || b.homing <= 0) continue;
      const a = Math.min(1, b.homing / WING_FADE), beat = Math.sin(this.time * Math.PI * 2 * WING_HZ + b.id);
      const r = b.r, L = r * 3.6, H = r * 1.3;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(Math.atan2(b.vy, b.vx));
      for (const s of [-1, 1]) {
        g.save();
        g.translate(-r * 0.15, s * r * 0.55);
        g.rotate(s * (Math.PI / 2 + 0.45 + 0.5 * beat)); // swept back, beating
        g.scale(0.7 + 0.3 * Math.abs(Math.cos(this.time * Math.PI * 2 * WING_HZ + b.id)), 1);
        // A feather-shaped wing along +x: a rounded leading edge, a scalloped trailing edge.
        g.beginPath();
        g.moveTo(0, 0);
        g.bezierCurveTo(L * 0.3, -s * H * 1.1, L * 0.8, -s * H * 0.9, L, -s * H * 0.15);
        g.quadraticCurveTo(L * 0.82, s * H * 0.25, L * 0.66, s * H * 0.05);
        g.quadraticCurveTo(L * 0.5, s * H * 0.35, L * 0.36, s * H * 0.1);
        g.quadraticCurveTo(L * 0.2, s * H * 0.3, 0, 0);
        g.closePath();
        g.globalAlpha = 0.85 * a;
        g.fillStyle = 'rgba(248,244,228,0.9)';
        g.fill();
        g.globalAlpha = a;
        g.strokeStyle = '#ffcf4a';
        g.lineWidth = Math.max(1, r * 0.16);
        g.stroke();
        // Two veins from the root.
        g.lineWidth = Math.max(0.6, r * 0.09);
        g.strokeStyle = 'rgba(230,180,60,0.8)';
        g.beginPath(); g.moveTo(r * 0.2, 0); g.lineTo(L * 0.85, -s * H * 0.3); g.moveTo(r * 0.2, 0); g.lineTo(L * 0.55, s * H * 0.02); g.stroke();
        g.restore();
      }
      g.restore();
    }
    g.globalAlpha = 1;
  }

  /**
   * Balls on the plane behind (REQ-067): soft, dim, and out of focus like that plane, so a ball that
   * goes through a tunnel visibly leaves the plane in front.
   */
  private drawBackBalls(balls: World['balls']): void {
    const g = this.ctx;
    for (const b of balls) {
      if (b.state !== 'flying' && b.state !== 'falling') continue;
      const rr = b.r * 2.4;
      const grad = g.createRadialGradient(b.x, b.y, 0, b.x, b.y, rr);
      const c = colorOf(b);
      grad.addColorStop(0, c);
      grad.addColorStop(0.3, c);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.45;
      g.fillStyle = grad;
      g.beginPath(); g.arc(b.x, b.y, rr, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }

  private drawCracks(dt: number): void {
    const g = this.ctx;
    g.lineCap = 'round';
    for (const k of this.cracks) {
      k.life -= dt;
      g.globalAlpha = Math.max(0, Math.min(1, k.life * 2.5));
      g.strokeStyle = 'rgba(30,22,16,0.9)';
      g.lineWidth = px(4);
      g.beginPath();
      for (let j = 0; j < 4; j++) {
        // Jagged cracks from the center out toward the corners.
        const a = (j / 4) * Math.PI * 2 + (k.seed % 5) * 0.25 + 0.4;
        let cx = k.x, cy = k.y;
        g.moveTo(cx, cy);
        for (let s = 1; s <= 3; s++) {
          const wob = (((k.seed * (j + 2) * (s + 1)) % 7) - 3) * 0.12;
          cx = k.x + Math.cos(a + wob) * CELL * 0.15 * s;
          cy = k.y + Math.sin(a + wob) * CELL * 0.15 * s;
          g.lineTo(cx, cy);
        }
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    this.cracks = this.cracks.filter((k) => k.life > 0);
  }

  private drawParticles(dt: number): void {
    const g = this.ctx;
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += px(900) * dt;
      g.globalAlpha = Math.max(0, p.life * 2);
      g.fillStyle = p.color;
      const h = px(p.size ?? 10) / 2;
      if (p.spin) {
        // Shards and rubble tumble as they fly.
        g.save(); g.translate(p.x, p.y); g.rotate(p.spin * p.life);
        g.fillRect(-h, -h * 0.6, h * 2, h * 1.2);
        g.restore();
      } else g.fillRect(p.x - h, p.y - h, h * 2, h * 2);
    }
    g.globalAlpha = 1;
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  private drawLauncher(w: World, ov: Overlay): void {
    const g = this.ctx;
    const x = w.launcherX, y = LAUNCH_Y - BALL_R - 0.5;
    const L = CELL * 0.55;
    if (w.phase === 'aiming') {
      g.strokeStyle = ov.cancel ? '#ff5a6e' : '#ffcf5a';
      g.lineWidth = CELL * 0.12;
      g.beginPath();
      g.moveTo(x - L, y - L); g.lineTo(x, y + BALL_R); g.lineTo(x + L, y - L);
      g.stroke();
      const ready = w.meters.find((m) => m.ready && m.type !== 'mutual');
      g.fillStyle = ready ? MADNESS_COLOR[ready.type] : PAL.ball;
      g.beginPath(); g.arc(x, y, BALL_R, 0, Math.PI * 2); g.fill();
      const n = Math.max(1, w.volley - w.captured);
      this.text(ov.cancel ? 'release to cancel' : `×${n}`, x + (x > W - CELL * 3 ? -CELL * 1.8 : CELL * 1.8), y - CELL * 0.2, CELL * 0.5, ov.cancel ? '#ff5a6e' : '#ffcf5a');
    }
    if (ov.mutualHeld && w.phase === 'flying') {
      // The mutual reserve can be fired now (REQ-045).
      const sx = w.firstReturnX ?? w.launcherX;
      const pulse = 1 + 0.15 * Math.sin(this.time * 10);
      g.strokeStyle = MADNESS_COLOR.mutual;
      g.lineWidth = CELL * 0.1;
      g.beginPath(); g.arc(sx, y, CELL * 0.5 * pulse, 0, Math.PI * 2); g.stroke();
      const n = Math.max(1, w.volley - w.captured);
      this.text(`MUTUAL ×${n}`, sx + (sx > W - CELL * 4 ? -CELL * 2.4 : CELL * 2.4), y - CELL * 0.2, CELL * 0.5, MADNESS_COLOR.mutual);
    }
  }

  private drawPreview(pts: { x: number; y: number }[], secondary: boolean, faint = false): void {
    const g = this.ctx;
    g.fillStyle = secondary ? MADNESS_COLOR.mutual : 'rgba(255,255,255,0.85)';
    if (faint) g.fillStyle = TWIN_COLOR; // the mirrored path is where the twins go
    g.globalAlpha = faint ? 0.45 : 1;
    const gap = CELL * 0.4, rad = CELL * (faint ? 0.05 : 0.07);
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const l = Math.hypot(dx, dy);
      if (l === 0) continue;
      for (let d = (gap - acc) % gap; d < l; d += gap) {
        const t = d / l;
        g.beginPath(); g.arc(a.x + dx * t, a.y + dy * t, rad, 0, Math.PI * 2); g.fill();
      }
      acc = (acc + l) % gap;
    }
    g.globalAlpha = 1;
  }

  private text(s: string, x: number, y: number, size: number, color: string): void {
    const g = this.ctx;
    g.fillStyle = color;
    g.font = `700 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(s, x, y);
  }
}
