// World model (DES-003). Pure data; no DOM.
import type { Rng } from './rng';

export const COLS = 15;
export const CELL = 48;
export const W = COLS * CELL; // 720
export const VISIBLE_ROWS = 20; // rows 0..19
export const LAUNCH_Y = VISIBLE_ROWS * CELL + 2 * CELL; // 1056
export const BALL_R = 7;
export const BALL_SPEED = 1500; // units/s; 6.25 u per step < BALL_R
export const PIERCE_STEPS = 240; // Pierce madness: first second of a ball's flight
export const BURN_STEPS = 3 * 240; // REQ-044: burns for 3 s
export const BURN_TICK = 240; // 1 HP per second
export const HEAVY_PIERCE = 3; // blocks a heavy ball smashes through
export const DT = 1 / 240;
export const FIRE_INTERVAL_STEPS = 14; // ≈0.06 s
export const RECALL_AFTER_STEPS = 15 * 240;
export const CELL_INSET = 2;
export const SPINNER_R = 18;
export const BUMPER_R = 15;
export const PORTAL_R = 15;
export const PICKUP_R = 12;
export const SPIDER_R = 12;
export const SPIDER_SPEED = 300;
export const SPIDER_HANG_Y = 20;
export const SPIDER_CURL_STEPS = 2 * 240; // REQ-017
export const SPIDER_CRAWL_SPEED = 72; // u/s along the top of the blocks (1.5 cells/s)
export const SPINNER_DECAY_STEPS = 3 * 240;
export const COMBO_WINDOW_STEPS = 0.75 * 240;
export const METER_MAX = 30;
export const MAX_EVENTS_PER_STEP = 10000;

export type BlockKind =
  | 'std' | 'bomb' | 'steel' | 'trigger' | 'harden' | 'spread' | 'chain' | 'fire' | 'ice' | 'heavy' | 'web';

export interface Block {
  t: 'block';
  id: number;
  kind: BlockKind;
  hp: number;
  maxHp: number;
  hidesSpinner: boolean;
  webId: number | null;
  frozen: number; // frozen for the rest of the shot (ice), > 0 = frozen
  /** Steps of burning left (REQ-044); 0 = not burning. */
  burn: number;
}
export interface Pickup { t: 'pickup'; id: number }
export interface Laser { t: 'laser'; id: number; dir: 'h' | 'v'; touched: boolean }
export interface Spinner { t: 'spinner'; id: number; spin: number; angle: number }
export interface Bumper { t: 'bumper'; id: number }
export interface Portal { t: 'portal'; id: number; pair: string }
export type Cell = Block | Pickup | Laser | Spinner | Bumper | Portal;

export interface MovingWall {
  id: number;
  row: number;
  /** Left edge in sim units (continuous; DES-018). */
  x: number;
  len: number;
  /** Left-edge column range. */
  min: number;
  max: number;
  speed: number;
  dir: 1 | -1;
}

export type MadnessKind = 'split' | 'mirror' | 'mega' | 'pierce' | 'inferno';
export const MADNESS_ORDER: MadnessKind[] = ['split', 'mirror', 'mega', 'pierce', 'inferno'];

export type SpiderState = 'hanging' | 'seeking' | 'descending' | 'crawling' | 'settling' | 'webbing' | 'leaving';
export interface Spider {
  id: number;
  col: number;
  x: number;
  y: number;
  state: SpiderState;
  webHp: number;
  capture: number;
  webId: number | null;
  /** Grid row the spider crawls in (the row just above the blocks it landed on). */
  lane: number;
  dir: 1 | -1;
  hp: number;
  /** Steps left curled up after a hit (no movement, no damage). */
  curl: number;
}

export interface Web {
  id: number;
  hp: number;
  maxHp: number;
  capture: number;
  held: number;
  spiderId: number;
}

export type BallState = 'queued' | 'flying' | 'returned' | 'captured';
export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  state: BallState;
  fireAt: number; // step index when a queued ball launches
  split: boolean;
  mutation: 'fire' | 'ice' | 'heavy' | null;
  /** Blocks a heavy ball may still smash through this shot. */
  pierce: number;
  /** Collision radius (BALL_R, or 2·BALL_R for Mega madness). */
  r: number;
  contacts: number[]; // ids touched in the previous step
  passing: number[]; // solid ids the ball is currently passing through (heavy mutation)
  portalLock: number | null;
}

export type Phase = 'aiming' | 'flying' | 'cleared' | 'failed';

export interface Meter {
  value: number;
  comboLen: number;
  lastBreak: number; // step index; -Infinity if none
}

export interface Secondary {
  armed: boolean;
  fired: boolean;
  pool: number;
}

export interface WallSpec { row: number; col: number; len: number; min: number; max: number; speed: number }
export interface SpiderSpec { atShot: number; col: number; webHp: number; capture: number; hp: number }

export type Token =
  | { t: 'empty' }
  | { t: 'block'; kind: BlockKind; hp: number; hidesSpinner: boolean }
  | { t: 'pickup' }
  | { t: 'laser'; dir: 'h' | 'v' }
  | { t: 'bumper' }
  | { t: 'portal'; pair: string };

export interface Level {
  id: number | string;
  name: string;
  seed: number;
  volley: number;
  stars: { three: number; two: number };
  bombBlast: number;
  chainDamage: number;
  madness: MadnessKind | 'cycle';
  rows: Token[][]; // top to bottom
  lowestRow: number;
  walls: WallSpec[];
  spiders: SpiderSpec[];
  hint?: string;
}

export interface World {
  level: Level;
  rng: Rng;
  nextId: number;
  time: number; // step counter (game time = time * DT)
  shot: number; // 1-based shot number currently being aimed/played
  shotStart: number; // step index when the current shot was fired
  volley: number;
  captured: number;
  grid: (Cell | null)[][]; // [row][col], row 0 = bottom
  walls: MovingWall[];
  spiders: Spider[];
  webs: Web[];
  balls: Ball[];
  launcherX: number;
  firstReturnX: number | null;
  phase: Phase;
  meter: Meter;
  madnessReady: boolean;
  /** Type of the coming madness volley (fixed when the meter fills). */
  madnessType: MadnessKind;
  /** Madness type of the shot in flight, or null. */
  madness: MadnessKind | null;
  madnessVolleys: number;
  secondary: Secondary;
  freeTurn: boolean;
  shotsUsed: number;
  canRecall: boolean;
  /** No breakable blocks remain (set mid-shot; REQ-010). */
  allClear: boolean;
  lastDir: { x: number; y: number } | null;
}

export type GameEvent =
  | { type: 'launch' }
  | { type: 'hit'; id: number }
  | { type: 'dmg'; r: number; c: number; amount: number }
  | { type: 'ignite'; r: number; c: number }
  | { type: 'break'; id: number; kind: BlockKind; r: number; c: number }
  | { type: 'pickup'; r: number; c: number }
  | { type: 'bomb'; r: number; c: number }
  | { type: 'laser'; r: number; c: number; dir: 'h' | 'v' }
  | { type: 'web'; webId: number }
  | { type: 'capture'; webId: number }
  | { type: 'webBreak'; webId: number }
  | { type: 'spiderFall'; x: number; y: number }
  | { type: 'spiderSpawn'; id: number }
  | { type: 'spiderLand'; id: number }
  | { type: 'spiderHit'; id: number; hp: number }
  | { type: 'release'; webId: number; n: number }
  | { type: 'spinner'; id: number }
  | { type: 'spinnerReveal'; r: number; c: number }
  | { type: 'secondaryReady' }
  | { type: 'madness'; kind: MadnessKind }
  | { type: 'madnessReady'; kind: MadnessKind }
  | { type: 'split' }
  | { type: 'return'; x: number }
  | { type: 'advance' }
  | { type: 'freeTurn' }
  | { type: 'allClear' }
  | { type: 'portalWrap'; id: number; c: number }
  | { type: 'clear' }
  | { type: 'fail' };

export const isBreakable = (c: Cell | null | undefined): c is Block =>
  !!c && c.t === 'block' && c.kind !== 'steel';

/** Top-left of cell (r, c) in sim units. */
export const cellX = (c: number) => c * CELL;
export const cellY = (r: number) => (VISIBLE_ROWS - 1 - r) * CELL;
