// World model (DES-003). Pure data; no DOM.
import type { Rng } from './rng';

export const COLS = 15;
export const CELL = 48;
export const W = COLS * CELL; // 720
export const VISIBLE_ROWS = 20; // rows 0..19
export const LAUNCH_Y = VISIBLE_ROWS * CELL + 2 * CELL; // 1056
export const BALL_R = 7;
export const BALL_SPEED = 1500; // units/s; 6.25 u per step < BALL_R
export const METEOR_STEPS = 240; // Meteor madness: first second of a ball's flight
export const BURN_STEPS = 3 * 240; // REQ-044: burns for 3 s
export const BURN_TICK = 240; // 1 HP per second
export const HEAVY_PIERCE = 3; // blocks a heavy ball smashes through
export const FROZEN_SHOTS = 3; // an ice hit keeps a block frozen for this shot and the next two (REQ-030)
export const DT = 1 / 240;
export const FIRE_INTERVAL_STEPS = 14; // ≈0.06 s
export const RECALL_AFTER_STEPS = 15 * 240;
/** Falling balls (Recall, halt; DES-004, DEC-023): gravity and top speed, in u/s² and u/s. */
export const FALL_G = 2400;
export const FALL_MAX = 1800;
/** After the last breakable block breaks, balls slow to a halt over this many steps, then fall (REQ-010). */
export const HALT_STEPS = 2 * 240;
export const CELL_INSET = 2;
export const SPINNER_R = 18;
export const BUMPER_R = 15;
export const PORTAL_R = 15;
/** Portal charging (REQ-052, DES-020): charge starts on this consecutive pass, overload on OVERLOAD_PASSES. */
export const CHARGE_FROM_PASS = 3;
export const OVERLOAD_PASSES = 12;
export const CHARGE_BOOST = 0.04;
export const OVERLOAD_MULT = 4;
/** Accelerator bumpers (REQ-056, DES-024): each hit adds ACCEL_STEP to a ball's speed, up to ACCEL_MAX. */
export const ACCEL_R = 15;
export const ACCEL_STEP = 0.25;
export const ACCEL_MAX = 2;
/** From this speed on, a ball's momentum deals 1 extra damage per block hit. */
export const ACCEL_HEAVY = 1.5;
/** Gravity wells (REQ-057, DES-024): pull radius, and pull at the center in u/s² (falls off linearly to 0).
 * No circular orbit exists while WELL_PULL·WELL_RANGE/4 < BALL_SPEED², so a ball always gets away. */
export const WELL_RANGE = 3 * CELL;
export const WELL_PULL = 30000;
/** Rotating blocks (REQ-059, DES-024): side of the square, smaller than a cell so it can turn. */
export const ROTOR_SIDE = 40;
/** One-way gates (REQ-060, DES-024): half the thickness of the bar. */
export const GATE_HALF = 4;
/** Tunnels between the planes (REQ-067, DES-030): a ball whose center comes this close switches planes. */
export const TUNNEL_R = 14;
/** A ball counts as trapped once it has hit something solid TRAP_HITS times without progress (REQ-079). */
export const TRAP_HITS = 30;
/**
 * Steel heating (REQ-068, DES-031), by Meteor balls: each `warmSteel` adds heat
 * (MELT_HITS of the default amount melt a block), released no faster than a melt in MELT_MIN_STEPS; a
 * steel block warmed in the last WARM_STEPS heats at least fast enough to melt in MELT_MAX_STEPS, and
 * otherwise cools fully in COOL_STEPS. Melted steel becomes a SLAG_HP block.
 */
export const MELT_HITS = 50;
/** Heat a Meteor ball adds to steel with each contact (REQ-068, DES-031): 10 contacts fill the pool. */
export const METEOR_HEAT = 0.1;
export const MELT_MIN_STEPS = 10 * 240;
export const MELT_MAX_STEPS = 15 * 240;
export const WARM_STEPS = 2 * 240;
export const COOL_STEPS = 6 * 240;
export const SLAG_HP = 2;
/** The back plane is drawn this much smaller, toward the field's center (REQ-067). */
export const BACK_SCALE = 0.9;
export const PICKUP_R = 12;
export const SPIDER_R = 12;
export const SPIDER_SPEED = 300;
export const SPIDER_HANG_Y = 20;
export const SPIDER_CURL_STEPS = 2 * 240; // REQ-017
export const SPIDER_CRAWL_SPEED = 72; // u/s along the top of the blocks (1.5 cells/s)

/** Spider types (REQ-017, DES-012): HP, crawl-speed factor, web-HP factor, capture limit. */
export type SpiderType = 'small' | 'standard' | 'large';
export const SPIDER_TYPES: Record<SpiderType, { hp: number; crawl: number; web: number; capture: number }> = {
  small: { hp: 2, crawl: 1.5, web: 0.5, capture: 2 },
  standard: { hp: 3, crawl: 1, web: 1, capture: 4 },
  large: { hp: 5, crawl: 0.75, web: 1.5, capture: 8 },
};
/** Web HP for a spider type from the level's base web HP. */
export const typeWebHp = (type: SpiderType, base: number): number =>
  type === 'standard' ? base : Math.max(3, Math.round(base * SPIDER_TYPES[type].web));
export const SPINNER_DECAY_STEPS = 3 * 240;
export const COMBO_WINDOW_STEPS = 0.75 * 240;
export const MAX_EVENTS_PER_STEP = 10000;

export type BlockKind =
  | 'std' | 'bomb' | 'steel' | 'push' | 'harden' | 'spread' | 'chain' | 'fire' | 'ice' | 'heavy' | 'web' | 'mega' | 'rotor' | 'flare' | 'gem' | 'jar' | 'moon';

export type Slope = 0 | 1 | 2 | 3;

export interface Block {
  t: 'block';
  id: number;
  kind: BlockKind;
  hp: number;
  maxHp: number;
  hidesSpinner: boolean;
  /** Breaking it leaves a steel push block behind (REQ-050). */
  hidesPush?: true;
  webId: number | null;
  frozen: number; // shots it stays frozen (ice): 3 when frozen, lowered at each shot's end; > 0 = frozen (REQ-030)
  /** Steps of burning left (REQ-044); 0 = not burning. */
  burn: number;
  /** Rotating blocks: 45° turns so far (odd = standing on a corner, REQ-059). */
  turn?: number;
  /** Switch channel that turns this rotating block (REQ-065). */
  ch?: string;
  /** Rotating steel (REQ-069): a rotating block that never breaks. */
  steel?: true;
  /** Steel heating (REQ-068): heat 0..1 (1 melts), heat not yet released, last time it was warmed. */
  heat?: number;
  heatPool?: number;
  warmAt?: number;
  /** Angled steel (REQ-084) or a half block (REQ-141): the solid half's corner, 0 lower-left, 1 lower-right, 2 upper-left, 3 upper-right. */
  slope?: Slope;
  /** The half block, or half steel, that fills the other half of this one's cell (REQ-141). When this one breaks, that one takes the cell. If only one of them breaks, it is the outer one. */
  other?: Block;
  /** Slag: what a melted steel block becomes (REQ-068). */
  slag?: boolean;
  /** Key block (REQ-088): its channel toggles once, when the last block with this key breaks. */
  key?: string;
  /** Armored against slow balls (REQ-090): a ball's hit counts only while an accelerator has sped it up. */
  tough?: boolean;
  /** Polarity block (REQ-093). */
  pole?: Pole;
  /** A spotlight on steel (REQ-101): it sweeps for a while each time this channel switches. */
  lamp?: string;
  /** A beacon (REQ-134): a lamp whose beam turns all the time. Drawing only. */
  beacon?: true;
  /** The lamp is a light bulb: steady while its channel is on (REQ-105). */
  bulb?: true;
  /** Rubble the tornado drops into an emptied room's gates (REQ-091); steel otherwise. */
  rubble?: boolean;
  /** The step the rubble was dropped at: it teeters for a moment before it settles (drawing only). */
  laid?: number;
}
/** A +1 ball, or (`money`) a bonus coin of mad money (REQ-085). */
export interface Pickup { t: 'pickup'; id: number; money?: true;
  /** A polarity gate (REQ-093): stays, and gives each ball that flies through its pole. */
  pole?: Pole }
/** A laser's line: along the row or the column, or in a hex level along the row or rising to the right or the left. */
export type LaserDir = 'h' | 'v' | 'ne' | 'nw';
export interface Laser { t: 'laser'; id: number; dir: LaserDir; touched: boolean }
export interface Spinner { t: 'spinner'; id: number; spin: number; angle: number }
export interface Bumper { t: 'bumper'; id: number }
/**
 * Portal (REQ-028). In a switched trio (REQ-065), the hub carries the channel and leads to end 0 while
 * the channel is off and to end 1 while it is on; each end carries the hub's channel and its index.
 */
export interface Portal { t: 'portal'; id: number; pair: string; ch?: string; hub?: boolean; end?: 0 | 1 }
/** Accelerator bumper (REQ-056). */
export interface Accel { t: 'accel'; id: number }
/** Gravity well (REQ-057): not solid; bends the paths of balls nearby. */
/** A ball's, block's, or magnet's polarity (REQ-093): + or −. */
export type Pole = 1 | -1;
/** With `pole`, a magnet (REQ-094): it ignores neutral balls, pulls opposite ones, and pushes like ones; `swap`: its switch changes the pole. */
export interface Well { t: 'well'; id: number; ch?: string; off?: boolean; pole?: Pole; swap?: true }
/** Electromagnet (REQ-095): solid; while on, it pulls the moving walls in its row or column. Balls don't feel it. */
export interface Emag { t: 'emag'; id: number; ch?: string; off?: boolean }
export type GateDir = 'up' | 'down' | 'left' | 'right' | 'ne' | 'nw' | 'se' | 'sw';
/** The way balls pass each gate, as a unit vector (y grows downward). The last four are angled gates (REQ-142). */
export const GATE_VEC: Record<GateDir, readonly [number, number]> = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
  ne: [Math.SQRT1_2, -Math.SQRT1_2], nw: [-Math.SQRT1_2, -Math.SQRT1_2], se: [Math.SQRT1_2, Math.SQRT1_2], sw: [-Math.SQRT1_2, Math.SQRT1_2],
};
export const isAngled = (d: GateDir): boolean => d.length === 2 && d !== 'up';
/**
 * Channel (REQ-104): not solid; a ball whose center enters the cell leaves along its center line in direction `dir`
 * (0 = up, each step 45° clockwise). A switch on channel `ch` turns it one step.
 */
/** A channel (REQ-104); a splitter (REQ-135) also has `alt`, the way the next ball goes, and swaps the two after each ball. */
export interface Channel { t: 'channel'; id: number; dir: number; alt?: number; ch?: string }
/** Channel directions in token order (`Cn`, `Cne`, …), clockwise from up. */
export const CHANNEL_DIRS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
const D = 0.7071067811865476; // √½, written out: the sim uses no transcendental functions (REQ-036)
/** Unit velocity for each channel direction, in screen terms (y grows downward). */
export const CHANNEL_VEC: readonly (readonly [number, number])[] = [[0, -1], [D, -D], [1, 0], [D, D], [0, 1], [-D, D], [-1, 0], [-D, -D]];
/** One-way gate (REQ-060): balls cross it only in `dir`. */
export interface Gate { t: 'gate'; id: number; dir: GateDir; ch?: string }
/**
 * Switch (REQ-065): solid and unbreakable; the first ball of each volley to hit it toggles its channel. Channel
 * `F` is the plane switch (REQ-067): it sits at the same cell on both planes and changes which is in front.
 */
export interface Switch { t: 'switch'; id: number; ch: string; lastShot: number;
  /** It was already in the bottom row before the last advance (REQ-065), so it isn't drawn sliding down with the rows. */
  parked?: true;
  /** The Mutual volley of shot `lastShot` that last toggled it; absent for the shot's first volley. */
  lastVolley?: number;
  /** Timer switch (REQ-089): flips back by itself at step `backAt`. */
  timer?: true; backAt?: number;
  /** Fuse (REQ-089): burns out after one use. */
  fuse?: true }
/** Door (REQ-065): solid while closed, empty while open; its channel's switches open and close it. */
export interface Door { t: 'door'; id: number; ch: string; open: boolean;
  /** Two-key door (REQ-098): the second channel; it is open only while both are on. */
  and?: string;
  /** A bird's cage (REQ-111): opens and shuts like a door; the bird leaves the first time it is open. */
  cage?: true;
  /** A filter (REQ-093): empty space for balls of this pole, solid for all others. */
  pole?: Pole }
/**
 * Fuse line (REQ-124): not solid; a fire or Magma ball crossing it, or a burning block next to it, lights it. The spark
 * burns for `SPARK_STEPS`, lights the blocks beside the cell, then the cell is gone and the spark moves to the next
 * cells of the line. `lit` counts the steps left; absent while unlit.
 */
export interface FuseLine { t: 'fuseLine'; id: number; lit?: number }
/** Steps a fuse-line cell burns before its spark moves on (REQ-124): 4 cells a second. */
export const SPARK_STEPS = 60;
/** Tunnel between the planes (REQ-067): one at the same cell on both planes. */
export interface Tunnel { t: 'tunnel'; id: number; lastShot: number }
export type Cell = Block | Pickup | Laser | Spinner | Bumper | Portal | Accel | Well | Emag | Gate | Channel | Switch | Door | Tunnel | FuseLine;
/** Channel color by switch channel (REQ-065). */
export const CHANNEL_COLOR: Record<string, string> = { '1': '#ff6bd6', '2': '#6bc8ff', '3': '#ffb347', '4': '#9dff6b' };
export const channelColor = (ch: string): string => CHANNEL_COLOR[ch] ?? '#ffffff';
/** The plane switch's channel (REQ-067). */
export const PLANE_CH = 'F';

/** A paddle or trap door (REQ-097): hinged in the middle of cell (row, col), `len` cells long. */
export interface PaddleSpec { row: number; col: number; len: number; ch: string;
  /** Resting direction: 0 right, 1 down, 2 left, 3 up; `turn` +1 swings it clockwise, −1 counterclockwise. */
  from: number; turn: 1 | -1;
  /** Two boards: the one it is on; A unless given (REQ-144). The same goes for walls, spiders, and webs. */
  board?: 'A' | 'B' }
export interface Paddle extends PaddleSpec { id: number; on: boolean;
  /** How far it has swung, 0 to 1. */
  k: number }

export interface MovingWall {
  id: number;
  /**
   * Horizontal walls slide along a row; vertical walls slide up and down a column (DES-018); creeping
   * walls are horizontal and creep up or down into space cleared ahead of them (REQ-062, DES-025);
   * sideways creeping walls are vertical and creep left or right (REQ-066).
   */
  axis: 'h' | 'v' | 'creep' | 'creepX';
  /** Horizontal: its row. Vertical and creeping: its current bottom row (rounded down), kept for reference. */
  row: number;
  /** Vertical: its column. Creeping: its left column. */
  col: number;
  /** Horizontal and sideways creeping: left edge in sim units (continuous). */
  x: number;
  /** Vertical and creeping: top edge in sim units (continuous). */
  y: number;
  /** Length (horizontal) or height (vertical) in cells. */
  len: number;
  /** Horizontal: left-edge column range. Vertical: bottom-row range. */
  min: number;
  max: number;
  speed: number;
  /** +1 = right (horizontal, sideways creeping) or up (vertical, creeping); −1 = left or down. */
  dir: 1 | -1;
  /** Creeping walls: distance crept so far; the wall that has crept less moves first (REQ-066). */
  crept?: number;
  /** Switch channel that acts on this wall (REQ-087): it reverses, or with `alt` trades speeds with it. */
  ch?: string;
  alt?: number;
}
/** Creeping walls (REQ-062): default speed, half a cell per second. */
export const CREEP_SPEED = 24;

export type MadnessKind = 'mitosis' | 'mirror' | 'mega' | 'meteor' | 'magma' | 'mutual' | 'mirrorTop' | 'mirrorSide' | 'mirrorBack' | 'magnet' | 'moonlight';
/** Myriad madness order (REQ-047). */
export const MADNESS_ORDER: MadnessKind[] = ['mitosis', 'mirror', 'mega', 'meteor', 'magma', 'mutual'];
/** Types that change a shot. */
export const SHOT_MADNESS: MadnessKind[] = ['mitosis', 'mirror', 'mega', 'meteor', 'magma'];
/** Experimental types (REQ-063): usable by a level or the showcase override, but not in Myriad's cycle. */
export const EXPERIMENTAL_MADNESS: MadnessKind[] = ['mirrorTop', 'mirrorSide', 'mirrorBack', 'magnet', 'moonlight'];
/** Types that may be one of two in a level (REQ-048): with Mutual, one meter changes a shot and the other gives a second volley. */
export const PAIR_MADNESS: MadnessKind[] = [...SHOT_MADNESS, 'mutual', ...EXPERIMENTAL_MADNESS];
/** The Mirror family: each fires a twin volley, from the bottom, the top, or a side (REQ-024, REQ-063). */
export const MIRROR_KINDS: MadnessKind[] = ['mirror', 'mirrorTop', 'mirrorSide', 'mirrorBack'];
/** Meter capacity per type, in half-points (DES-011, DEC-015, REQ-046). */
export const MADNESS_CAP: Record<MadnessKind, number> = {
  mitosis: 60, mirror: 60, mega: 72, magma: 72, mutual: 80, meteor: 120, mirrorTop: 60, mirrorSide: 60, mirrorBack: 60, magnet: 24, moonlight: 48,
};
/** A level's madness: one type, myriad, or two types (multi-madness). */
export type MadnessSpec = MadnessKind | 'myriad' | [MadnessKind, MadnessKind];

export type SpiderState = 'hanging' | 'seeking' | 'descending' | 'crawling' | 'settling' | 'webbing' | 'leaving';
export interface Spider {
  id: number;
  type: SpiderType;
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
  /** The captured balls themselves, so their properties survive (DEC-022). */
  balls: Ball[];
  spiderId: number;
}

export type BallState = 'queued' | 'flying' | 'falling' | 'returned' | 'captured';
export interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  state: BallState;
  fireAt: number; // step index when a queued ball launches
  split: boolean;
  /** Extra ball for this shot only (split/mirror twin, mutual volley); not part of the volley. */
  extra: boolean;
  /** Charged by a push block: the next block it hits is pushed up (REQ-050). */
  charged: boolean;
  mutation: 'fire' | 'ice' | 'heavy' | null;
  /** Blocks a heavy ball may still smash through this shot. */
  pierce: number;
  /** A Mega ball that hit a mega block (REQ-058): Mega size, 4 damage per hit, drawn brighter. */
  giga?: boolean;
  /** Steps of homing left (Magnet madness, REQ-096). */
  home?: number;
  /** Polarity (REQ-093); absent while neutral. Lasts until the ball returns or meets the opposite pole. */
  pole?: Pole;
  /** Collision radius (BALL_R, or 2·BALL_R for Mega madness). */
  r: number;
  /** Madness effects this ball carries (DES-011, DEC-022); kept while captured. */
  mad: MadnessKind[];
  /** Flying steps left in which Meteor madness passes through blocks. */
  meteor: number;
  contacts: number[]; // ids touched in the previous step
  passing: number[]; // solid ids the ball is currently passing through (heavy mutation)
  portalLock: number | null;
  /** Consecutive portal passes without touching a block (DES-020). */
  passes: number;
  /** Portal pair of the last pass. */
  lastPair: string | null;
  /** Speed multiplier from portal charging (1 = normal). */
  boost: number;
  /** The mirror-image twin of a Mirror volley ball (drawn in its own color). */
  twin: boolean;
  /** Fired in a Mutual volley (drawn in its own color). */
  mutual: boolean;
  /** Which Mutual volley of the shot it came from (1, 2, …); absent in the first volley. */
  volley?: number;
  /** Speed multiplier from accelerator bumpers (1 = normal, REQ-056). */
  accel: number;
  /** Two planes (REQ-067): the plane the ball plays on (0 = the level's rows, 1 = its back rows). */
  plane?: 0 | 1;
  /** The tunnel cell (r·COLS + c) the ball is inside, so it doesn't switch back at once. */
  tunnelLock?: number | null;
  /** Set by the handler when the ball enters a tunnel; acted on after its step. */
  tunnelHit?: boolean;
  /** Steel heating (REQ-068): steps and solid hits since the ball last made progress. */
  idle?: number;
  idleHits?: number;
  /** A steel element block's change of element, or a switch press, already counted as progress since the ball last did something else (REQ-079). */
  stamped?: boolean;
  /** Thrown by a bird (REQ-103): it lights a wide circle in the dark until it comes home (drawing only). */
  thrown?: boolean;
  /** It touched a moon block: until it comes home, what it hits stays lit in the dark (REQ-106). Drawing only. */
  moon?: true;
  /** It touched a flare block: the next portal it passes lights up around its far end, and the light is spent (REQ-128). */
  lantern?: true;
  /** Talon strike (REQ-103): the next block it damages takes double. */
  talon?: boolean;
  /** How many times birds have caught it since it last hit a block or a web (REQ-110). */
  caught?: number;
  /** Steps left in which a thrown ball curves toward nearby blocks (REQ-103). */
  homing?: number;
}

export type Phase = 'aiming' | 'flying' | 'cleared' | 'failed';

/** A meter's capacity on a level whose meters are `size` times the usual (REQ-046), in whole half-points. */
export const meterCap = (type: MadnessKind, size = 1): number => Math.max(1, Math.round(MADNESS_CAP[type] * size));

export interface Meter {
  /** The level's type for this meter, or 'myriad'. */
  source: MadnessKind | 'myriad';
  /** The type this meter is filling toward. */
  type: MadnessKind;
  value: number; // half-points
  cap: number; // half-points
  /** Full and waiting to be spent (next shot, or an mutual reserve to free up). */
  ready: boolean;
}

export interface Combo {
  len: number;
  lastBreak: number; // step index; -Infinity if none
}

export interface MutualState {
  /** An mutual volley is in reserve (REQ-045). */
  held: boolean;
  /** An mutual volley was fired during the current shot (half-rate filling, REQ-046). */
  firedThisShot: boolean;
  /** How many Mutual volleys this shot has fired; absent for none. */
  fired?: number;
}

export interface WallSpec { axis: 'h' | 'v' | 'creep' | 'creepX'; row: number; col: number; len: number; min: number; max: number; speed: number; dir?: 1 | -1; ch?: string; alt?: number; board?: 'A' | 'B' }
/** A bird (REQ-086): starts at (row, col) and flies left and right at that height. */
/**
 * Kinds of bird (REQ-110): a hawk chases balls, a crow flings them anywhere, a dove keeps away from them,
 * a shrike hunts spiders, and a magpie pecks switches. Without a kind, a bird is as in REQ-086.
 */
export const BIRD_KINDS = ['hawk', 'crow', 'dove', 'shrike', 'magpie'] as const;
export type BirdKind = typeof BIRD_KINDS[number];
export interface BirdSpec { row: number; col: number; dir: 1 | -1; speed: number; board?: 'A' | 'B'; reach?: number; kind?: BirdKind; caged?: true }
export interface SpiderSpec { atShot: number; col: number; webHp: number; type: SpiderType; board?: 'A' | 'B' }
/** A web that is already there when the level starts, its spider in it, holding `balls` of the player's balls (REQ-113). */
export interface WebSpec { row: number; col: number; type: SpiderType; webHp: number; balls: number; board?: 'A' | 'B' }

/** Half a cell: a half block, or half a steel block (REQ-084, REQ-141). */
export interface HalfToken { kind: BlockKind; hp: number; slope: Slope; steel?: true }

export type Token =
  | { t: 'empty' }
  | { t: 'block'; kind: BlockKind; hp: number; hidesSpinner: boolean; hidesPush?: true; ch?: string; steel?: true; slope?: Slope; other?: HalfToken; key?: string; tough?: true; pole?: Pole; lamp?: string; bulb?: true; beacon?: true }
  | { t: 'pickup'; money?: true; pole?: Pole }
  | { t: 'laser'; dir: LaserDir }
  | { t: 'bumper' }
  | { t: 'portal'; pair: string; ch?: string }
  | { t: 'accel' }
  | { t: 'well'; ch?: string; off?: boolean; pole?: Pole; swap?: true }
  | { t: 'emag'; ch?: string; off?: boolean }
  | { t: 'gate'; dir: GateDir; ch?: string }
  | { t: 'channel'; dir: number; alt?: number; ch?: string }
  | { t: 'switch'; ch: string; timer?: true; fuse?: true }
  | { t: 'door'; ch: string; open: boolean; pole?: Pole; and?: string; cage?: true }
  | { t: 'tunnel' }
  | { t: 'fuseLine' };

/** What a plane holds besides the balls; the active one lives in World.grid/walls/spiders/webs/paddles. */
export interface PlaneState { grid: (Cell | null)[][]; walls: MovingWall[]; spiders: Spider[]; webs: Web[]; paddles?: Paddle[] }

export interface Level {
  id: number | string;
  name: string;
  seed: number;
  volley: number;
  stars: { three: number; two: number };
  bombBlast: number;
  /** The size of its madness meters, as a share of the usual (REQ-046); 1 unless given. */
  meter?: number;
  chainDamage: number;
  madness: MadnessSpec;
  rows: Token[][]; // top to bottom
  /** Its cells are hexagons (block-madness/hex-madness): rows of 13 and 12 by turns. */
  hex?: true;
  lowestRow: number;
  walls: WallSpec[];
  spiders: SpiderSpec[];
  webs?: WebSpec[];
  birds?: BirdSpec[];
  /** The birds are drawn as owls (REQ-086); they behave the same. */
  owls?: boolean;
  paddles?: PaddleSpec[];
  /** Fixed objects that refill the top row on every advance (REQ-092). */
  refill?: Token[];
  /** The same for the second board (REQ-144). */
  refillBack?: Token[];
  /** The tornado seals emptied rooms with rubble (REQ-091). */
  seal?: boolean;
  /** Rescues set no ball down in a room that can't be reached from below yet (REQ-154). */
  locked?: boolean;
  /** Names the tornado's way to the other board (REQ-099). Unset: drops into a tunnel, or around the side without one. */
  cross?: TornadoCross;
  /** Who comes for trapped balls instead of the tornado (REQ-143). `birds`: starlings, or now and then seagulls. */
  rescue?: FlockKind | 'birds';
  hint?: string;
  /** Midnight (REQ-070): the board is dark except near light. Drawing only; the sim ignores it. */
  midnight?: boolean | 'A' | 'B'; // a letter: only that board of two is dark
  /** Back plane rows (REQ-067), aligned with `rows`. */
  back?: Token[][];
  /** The level's idea in one sentence (REQ-076); a design note, never shown. */
  idea?: string;
  /** Introduces a mechanic: may sit above the clear-rate trend (REQ-072, DES-035). */
  intro?: boolean;
  /** Level-report flags accepted on purpose, each with its reason (DES-038). */
  waive?: Record<string, string>;
  /** The star limits were set by hand, for this reason (DEC-046): the sturdy solver leaves them alone. */
  handStars?: string;
  /** The gem was collected before: it is drawn as a coin (REQ-074, DES-043). Set by the game; the sim ignores it. */
  coin?: boolean;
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
  /** Hex levels: rows whose index has this parity are the short ones; it flips as the rows come down. Absent in square levels. */
  hexOdd?: 0 | 1;
  walls: MovingWall[];
  spiders: Spider[];
  webs: Web[];
  balls: Ball[];
  launcherX: number;
  firstReturnX: number | null;
  phase: Phase;
  meters: Meter[];
  combo: Combo;
  mutual: MutualState;
  /** Madness effects of the shot in flight (none, one, or two). */
  madness: MadnessKind[];
  madnessVolleys: number;
  shotsUsed: number;
  /** The player recalled this shot, so it no longer waits for any bird (REQ-110, REQ-111). Absent otherwise. */
  called?: boolean;
  /** The level's gem was broken in this attempt (REQ-074). */
  gemTaken?: boolean;
  /** Breakable blocks broken during madness volleys this attempt (REQ-082, DES-043). */
  madBreaks?: number;
  canRecall: boolean;
  /** No breakable blocks remain (set mid-shot; REQ-010). */
  allClear: boolean;
  /** Two-board levels: the boards already announced as clear (REQ-067). */
  boardsClear?: ('A' | 'B')[];
  /** Step at which the balls began slowing to a halt after the last block broke; null otherwise. */
  haltAt: number | null;
  lastDir: { x: number; y: number } | null;
  /** Switch channels that are on (REQ-065); absent in levels without switches. */
  channels?: Record<string, boolean>;
  /**
   * Two planes (REQ-067, DES-030): the plane not in `grid`/`walls`/`spiders`/`webs` right now; absent in
   * one-plane levels. Outside a swap, `grid` holds plane 0 (the level's rows) and `back` plane 1.
   */
  back?: PlaneState;
  /** Which plane is in `grid` right now (0 unless inside onPlane). */
  active?: 0 | 1;
  /** True while plane 1 is the one in front (the plane switch flips it). */
  flipped?: boolean;
  /** Some steel is warm (REQ-068): the sim heats or cools it each step until none is. */
  heating?: boolean;
  /** The level has fuse lines (REQ-124), so the sim runs their sparks. */
  fuses?: true;
  /** The tornado rescuing trapped balls (REQ-079, DES-041), while one is on the board. */
  tornado?: Tornado;
  /** Tornadoes summoned in this attempt; later ones come sooner (REQ-079). Unset until the first. */
  tornadoes?: number;
  /** The flock rescuing trapped balls instead (REQ-143, DES-076), while one is on the board. */
  flock?: Flock;
  /** Birds (REQ-086); absent in levels without them. */
  birds?: Bird[];
  paddles?: Paddle[];
  /** Some timer switch is waiting to flip back (REQ-089). */
  timing?: boolean;
}

/** A bird (REQ-086, DES-047). The ball it carries is out of `World.balls` until it lets go. */
export interface Bird {
  id: number;
  x: number;
  y: number;
  /** Its height between dives. */
  y0: number;
  /** Its place in the dive cycle, so birds don't dive together (steps). */
  phase: number;
  dir: 1 | -1;
  speed: number;
  ball: Ball | null;
  /** Steps since it last caught or let go of a ball. */
  t: number;
  /** Two boards (REQ-107): the one it is on, the one it lives on, and its smuggling trip, if it is on one. */
  plane?: 0 | 1;
  home?: 0 | 1;
  trip?: 'out' | 'drop' | 'back';
  /** How far from its edge it snatches a ball (px; REQ-109), and the snatched ball's offset from its claws, shrinking to 0. */
  reach?: number;
  grab?: { x: number; y: number; k: number };
  /** Its kind (REQ-110), how long it has been after something (steps), and the last shot in which it did its one deed. */
  kind?: BirdKind;
  hunt?: number;
  deed?: number;
  /** The cage cell it sits in (REQ-111), and when it got out (step), until that shot is over or its errand is done. */
  cage?: number;
  out?: number;
  /** The spider a shrike is after (REQ-112), so that others pick another. */
  mark?: number;
}

/** Ways for the tornado to change boards (REQ-099): around the side, through a tunnel, or dropping the balls into one. */
export type TornadoCross = 'side' | 'tunnel' | 'drop';

/** The tornado (DES-041). Held balls are out of `World.balls` until it flings them. */
export interface Tornado {
  /**
   * `seal`: taking the balls to each gate it fills with rubble (REQ-091). `dive`: shrinking into a tunnel and growing out of its other end. `feed`: dropping its balls into a tunnel one at a
   * time (REQ-099).
   */
  phase: 'in' | 'seal' | 'carry' | 'dive' | 'feed' | 'release' | 'out';
  /** Where it changes boards on the way to `dest`, and the tunnel's cell; unset once it has (REQ-099). */
  via?: { kind: TornadoCross; x: number; y: number; r: number; c: number };
  x: number;
  y: number;
  plane: 0 | 1;
  /** Steps in the current phase. */
  t: number;
  /** Funnel rotation (radians), for drawing. */
  spin: number;
  dest: { x: number; y: number };
  /** Balls it is coming for (ids), while arriving. */
  targets: number[];
  /** Held balls with their orbit offset from the center (before the vertical squash). */
  held: { ball: Ball; ox: number; oy: number }[];
  /** Balls it has thrown aside in passing (ids), each only once (REQ-079). */
  touched?: number[];
  /** Gates it still has to fill with rubble on its way (REQ-091). */
  seal?: { r: number; c: number }[];
}

export type FlockKind = 'starlings' | 'gulls' | 'bats';
/** A rescue flock (REQ-143, DES-076): the side it came from (-1 left), the trap it wheels about, and its age (steps). */
export interface Flock { kind: FlockKind; side: 1 | -1; x: number; y: number; t: number; birds: FlockBird[];
  /** The board the trap is on, on a two-board level. */
  plane?: 0 | 1 }
/** Held balls are out of `World.balls` until the bird lets go. */
export interface FlockBird {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  dir: 1 | -1;
  ball: Ball | null;
  /** The ball it is after (id), the smoothed place it makes for, how long it has tried (steps), and where it will take the ball. */
  target?: number;
  aim?: { x: number; y: number };
  wait?: number;
  dest?: { x: number; y: number; plane?: 0 | 1 };
  /** Two boards: the one it is on. It gets to the other around the side. */
  plane?: 0 | 1;
  /** Its place in the circle around the trap; with a ball, where it snatched it, off its claws, for `swing` more steps. */
  ox: number;
  oy: number;
  swing?: number;
  leaving?: true;
}

export type GameEvent = (
  | { type: 'launch' }
  | { type: 'hit'; id: number }
  | { type: 'dmg'; r: number; c: number; amount: number }
  | { type: 'ignite'; r: number; c: number }
  | { type: 'break'; id: number; kind: BlockKind; r: number; c: number; /** Melted steel, which pays mad money (REQ-082). */ slag?: true; slope?: Slope }
  | { type: 'pickup'; r: number; c: number }
  | { type: 'bonusCoin'; r: number; c: number }
  | { type: 'bomb'; r: number; c: number }
  | { type: 'laser'; r: number; c: number; dir: LaserDir }
  | { type: 'web'; webId: number }
  | { type: 'capture'; webId: number }
  | { type: 'webBreak'; webId: number; r: number; c: number; held: number; spider: SpiderType }
  | { type: 'spiderFall'; x: number; y: number; spider: SpiderType; /** A ball knocked it down before it had a web, which pays mad money (REQ-116). */ pays?: true; /** A push pressed it into something solid (REQ-127). */ crushed?: true }
  | { type: 'spiderSpawn'; id: number }
  | { type: 'spiderLand'; id: number }
  | { type: 'spiderHit'; id: number; hp: number; x: number; y: number }
  | { type: 'release'; webId: number; n: number }
  | { type: 'portalCharge'; pair: string; level: number; r: number; c: number }
  | { type: 'overload'; pair: string; r: number; c: number; r2: number; c2: number; n: number }
  | { type: 'spinner'; id: number }
  | { type: 'accel'; id: number; speed: number; r: number; c: number }
  | { type: 'grow'; id: number; x: number; y: number; giga?: boolean }
  | { type: 'shatter'; r: number; c: number }
  | { type: 'crumble'; r: number; c: number; broke: boolean }
  | { type: 'rotor'; id: number; turn: number }
  | { type: 'gate'; id: number }
  | { type: 'channel'; r: number; c: number; dir: number }
  | { type: 'fuseLit'; r: number; c: number }
  | { type: 'switch'; id: number; ch: string; on: boolean }
  /** A paddle starts to swing (REQ-097). */
  | { type: 'paddle'; id: number; on: boolean }
  | { type: 'planeFlip'; flipped: boolean }
  /** The last key block of a channel broke (REQ-088). */
  | { type: 'keyDone'; ch: string; on: boolean }
  | { type: 'fuse'; r: number; c: number }
  /** A slow ball bounced off a block only fast balls hurt (REQ-090). */
  | { type: 'clank'; r: number; c: number }
  | { type: 'rubble'; r: number; c: number }
  /** A neutral ball took a pole, or a ball met the opposite pole and turned neutral (REQ-093). */
  | { type: 'polarize'; x: number; y: number; pole: Pole }
  | { type: 'spark'; x: number; y: number }
  | { type: 'birdCatch'; x: number; y: number }
  | { type: 'birdRelease'; x: number; y: number }
  /** A bird gets out of its cage (REQ-111); a shrike tears a web (REQ-112). */
  | { type: 'uncage'; x: number; y: number; ch: string; kind?: BirdKind }
  | { type: 'webTear'; r: number; c: number }
  | { type: 'talon'; r: number; c: number }
  | { type: 'tunnel'; to: 0 | 1; r: number; c: number }
  | { type: 'melt'; id: number; r: number; c: number }
  /** A flare block was hit (REQ-070); `broke` when the hit broke it. */
  | { type: 'flare'; r: number; c: number; broke: boolean }
  /** A ball carrying a flare's light came out of the portal at (r, c), which lights up around it (REQ-128). */
  | { type: 'portalFlare'; r: number; c: number }
  /** A firefly jar broke (REQ-100). */
  | { type: 'jar'; r: number; c: number }
  /** A ball takes moonlight from a moon block; a ball that carries it hits block `id` (REQ-106). */
  | { type: 'moon'; r: number; c: number }
  | { type: 'moonlit'; id: number }
  | { type: 'gem'; r: number; c: number; hp: number; coin?: boolean }
  | { type: 'gemLost'; r: number; c: number }
  /** A trapped ball dropped home: no spot for the tornado to take it (REQ-079). */
  | { type: 'freed'; x: number; y: number }
  /** The tornado (REQ-079, DES-041): arrives, takes the balls, flings them out, dissipates. */
  | { type: 'tornado'; x: number; y: number }
  | { type: 'tornadoGrab'; x: number; y: number; n: number }
  | { type: 'tornadoRelease'; x: number; y: number; n: number }
  | { type: 'tornadoGone' }
  /** A flock comes for trapped balls (REQ-143). */
  | { type: 'starlings'; x: number; y: number }
  | { type: 'gulls'; x: number; y: number }
  | { type: 'bats'; x: number; y: number }
  | { type: 'spinnerReveal'; r: number; c: number }
  | { type: 'pushReveal'; r: number; c: number }
  | { type: 'madness'; kinds: MadnessKind[] }
  | { type: 'mutualFire'; n: number }
  | { type: 'push'; c: number; r0: number; r1: number }
  | { type: 'madnessReady'; kind: MadnessKind }
  | { type: 'split' }
  | { type: 'return'; x: number }
  | { type: 'advance' }
  | { type: 'allClear'; /** The Mutual volley was fired in this shot and the clear earns three stars, which pays mad money (REQ-082). */ mutual?: true; /** It is the level's first shot, which pays more. */ oneShot?: true }
  /** A block burning and frozen at once cracks (REQ-030). */
  | { type: 'thermalShock'; r: number; c: number }
  /** Fire meets an ice block, or ice a fire block: neither takes the other's element, only a puff of steam (REQ-030). */
  | { type: 'steam'; r: number; c: number }
  /** One board of a two-board level is clear while the other still has blocks (REQ-067); `front` = it is in front now. */
  | { type: 'boardClear'; board: 'A' | 'B'; front: boolean }
  | { type: 'portalWrap'; id: number; c: number }
  /** A switch reached the bottom row, and stays there (REQ-065). */
  | { type: 'switchStay'; id: number; c: number }
  | { type: 'beaconWrap'; id: number; c: number }
  | { type: 'clear' }
  | { type: 'fail' }
) & {
  /** Two planes: the event happened on the plane drawn behind (REQ-067). */
  plane?: 1;
};

/** Blocks that count toward clearing and failing; not steel, rotating steel, or gems (REQ-016, REQ-074). */
export const isBreakable = (c: Cell | null | undefined): c is Block =>
  !!c && c.t === 'block' && c.kind !== 'steel' && !c.steel && c.kind !== 'gem';

/** The blocks to break in a cell: one, or two when half blocks share it (REQ-141). */
export const breakablesIn = (c: Cell | null | undefined): number => (isBreakable(c) ? (isBreakable(c.other) ? 2 : 1) : 0);
/** The HP left to break in a cell, both halves together. */
export const breakableHp = (c: Cell | null | undefined): number => (isBreakable(c) ? c.hp + (isBreakable(c.other) ? c.other.hp : 0) : 0);

/** Rectangle of a moving wall in sim units. */
export function wallRect(m: MovingWall): { x0: number; y0: number; x1: number; y1: number } {
  if (m.axis === 'v') { const x0 = cellX(m.col); return { x0, y0: m.y, x1: x0 + CELL, y1: m.y + m.len * CELL }; }
  if (m.axis === 'creep') { const x0 = cellX(m.col); return { x0, y0: m.y, x1: x0 + m.len * CELL, y1: m.y + CELL }; }
  if (m.axis === 'creepX') return { x0: m.x, y0: m.y, x1: m.x + CELL, y1: m.y + m.len * CELL };
  const y0 = cellY(m.row);
  return { x0: m.x, y0, x1: m.x + m.len * CELL, y1: y0 + CELL };
}
/** Top edge y of a vertical wall whose bottom row is `r`. */
export const vWallTop = (r: number, len: number) => cellY(r + len - 1);

/** Top-left of cell (r, c) in sim units. */
export const cellX = (c: number) => c * CELL;
export const cellY = (r: number) => (VISIBLE_ROWS - 1 - r) * CELL;
