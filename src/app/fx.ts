// Effect registry (DES-022): one entry per simulation event, giving its name, its sound, and its
// visual. The game plays every event through `playEffects`, and the effects viewer (DEC-020)
// lists the same entries, so the two can never drift apart.
import { CELL, W, cellY, type BirdKind, type GameEvent } from '../sim/types';
import { EVENT_SFX, type AudioFx } from './audio';
import { LOGICAL_H, type Renderer } from './render/renderer';
import { BONUS_COIN, SLAG_BREAK, SPIDER_DOWN, finishBonus, gemMoney } from './money';

export type EventType = GameEvent['type'];
type Ev<T extends EventType> = Extract<GameEvent, { type: T }>;

export interface FxEntry<T extends EventType = EventType> {
  /** Name shown in the effects viewer. */
  name: string;
  visual?: (r: Renderer, e: Ev<T>) => void;
}


/** Every event type is listed; `null` marks events with neither a sound nor a visual. */
export const EFFECTS: { [T in EventType]: FxEntry<T> | null } = {
  launch: { name: 'Launch' },
  hit: { name: 'Block hit', visual: (r, e) => r.blockHit(e.id) },
  dmg: {
    name: 'Damage number',
    visual: (r, e) => { const p = r.mid(e.r, e.c); r.floater(`−${e.amount}`, p.x, cellY(e.r) + CELL * 0.3, '#ffd0a0', CELL * 0.42, false, 0.9); },
  },
  ignite: null,
  break: {
    name: 'Block break',
    visual: (r, e) => { const p = r.mid(e.r, e.c, e.slope); r.burst(p.x, p.y, e.kind === 'bomb' ? '#ffb347' : `hsl(${280 + (e.id % 60)}, 80%, 65%)`, 8, e.id); if (e.slag) r.smallCash(p.x, p.y, SLAG_BREAK); },
  },
  pickup: { name: '+1 ball pickup' },
  bonusCoin: { name: 'Bonus coin', visual: (r, e) => r.bonusCoin(e.r, e.c, BONUS_COIN) },
  bomb: { name: 'Bomb', visual: (r, e) => { const p = r.mid(e.r, e.c); r.explode(p.x, p.y); } },
  laser: { name: 'Line laser', visual: (r, e) => r.flashLine(e.dir, e.r, e.c) },
  web: { name: 'Spider spins a web' },
  capture: { name: 'Web captures a ball' },
  webBreak: { name: 'Web break', visual: (r, e) => { if (e.r >= 0) r.webBurst(e.r, e.c, e.spider); } },
  spiderFall: { name: 'Spider falls', visual: (r, e) => { r.fall(e.x, e.y, e.spider); if (e.pays) r.smallCash(e.x, e.y, SPIDER_DOWN); } },
  spiderSpawn: null,
  spiderLand: null,
  spiderHit: { name: 'Spider hit', visual: (r, e) => r.spiderHit(e.x, e.y) },
  release: { name: 'Captured balls released' },
  portalCharge: { name: 'Portal charge' },
  overload: { name: 'Overload', visual: (r, e) => { r.portalVanish(e.r2, e.c2, e.pair); r.portalVanish(e.r, e.c, e.pair); r.overloadBurst(e.r, e.c, e.pair); } },
  spinner: { name: 'Spinner' },
  channel: { name: 'A channel sends a ball its way', visual: (r, e) => r.channelKick(e.r, e.c, e.dir) },
  accel: { name: 'Accelerator bumper', visual: (r, e) => { const p = r.mid(e.r, e.c); r.accelKick(p.x, p.y, e.speed); } },
  grow: { name: 'Mega block grows a ball (Mega, or Giga if it already was)', visual: (r, e) => r.growRing(e.x, e.y, e.giga) },
  shatter: { name: 'A frozen block shatters', visual: (r, e) => r.shatter(e.r, e.c) },
  crumble: { name: 'A heavy ball smashes through a block', visual: (r, e) => r.crumble(e.r, e.c, e.broke) },
  rotor: { name: 'Rotating block turns' },
  gate: { name: 'Gate blocks a ball' },
  switch: { name: 'Switch flips', visual: (r, e) => r.switchPulse(e.ch) },
  keyDone: { name: 'Last key block breaks', visual: (r, e) => r.switchPulse(e.ch) },
  fuse: { name: 'Fuse burns out', visual: (r, e) => { const p = r.mid(e.r, e.c); r.burst(p.x, p.y, '#ffb347', 14, e.r * 31 + e.c, 300); r.ring(p.x, p.y, 'rgba(255,200,120,0.9)', CELL * 0.2, CELL * 0.9, 0.3, CELL * 0.08); } },
  clank: { name: 'Plated block shrugs off a slow ball', visual: (r, e) => { const p = r.mid(e.r, e.c); r.burst(p.x, p.y, '#dfe6f2', 4, e.r * 31 + e.c, 160); } },
  rubble: { name: 'Rubble drops into a gate and settles', visual: (r, e) => r.rubble(e.r, e.c) },
  paddle: { name: 'Paddle swings' },
  polarize: { name: 'Ball takes a polarity', visual: (r, e) => r.polarized(e.x, e.y, e.pole) },
  spark: { name: 'Opposite polarities spark', visual: (r, e) => r.spark(e.x, e.y) },
  birdCatch: { name: 'Bird catches a ball', visual: (r, e) => r.ring(e.x, e.y, 'rgba(255,255,255,0.8)', CELL * 0.3, CELL * 0.8, 0.25, CELL * 0.06) },
  birdRelease: { name: 'Bird lets a ball go' },
  uncage: { name: 'A bird gets out of its cage', visual: (r, e) => r.uncage(e.x, e.y, e.ch) },
  webTear: { name: 'A shrike tears a web', visual: (r, e) => r.webTear(e.r, e.c) },
  fuseLit: { name: 'A fuse line burns', visual: (r, e) => { const p = r.mid(e.r, e.c); r.burst(p.x, p.y, '#ffd27a', 6, e.r * 17 + e.c * 5, 220); } },
  planeFlip: { name: 'Planes flip', visual: (r) => r.planeFlip() },
  melt: { name: 'Steel melts', visual: (r, e) => r.melt(e.r, e.c) },
  flare: { name: 'Flare block lights up', visual: (r, e) => r.flare(e.r, e.c, e.broke) },
  portalFlare: { name: 'A flare\'s light comes out of a portal', visual: (r, e) => r.flare(e.r, e.c, true) },
  moon: { name: 'Ball takes moonlight', visual: (r, e) => r.moonTouch(e.r, e.c) },
  moonlit: { name: 'Moonlit ball lights a block', visual: (r, e) => r.moonHit(e.id) },
  jar: { name: 'Firefly jar breaks', visual: (r, e) => r.jarBreak(e.r, e.c) },
  talon: { name: 'A thrown ball strikes with its talons', visual: (r, e) => { const p = r.mid(e.r, e.c); r.burst(p.x, p.y, '#ffd27a', 8, e.r * 29 + e.c, 260); } },
  gem: { name: 'Gem collected (or a coin, on a replay)', visual: (r, e) => r.gem(e.r, e.c, gemMoney(e.hp), e.coin) },
  gemLost: null,
  freed: { name: 'Trapped ball drops home (no spot for the tornado)', visual: (r, e) => r.freed(e.x, e.y) },
  tornado: { name: 'Tornado arrives for trapped balls', visual: (r, e) => r.tornadoIn(e.x, e.y) },
  tornadoGrab: { name: 'Tornado takes the balls' },
  tornadoRelease: { name: 'Tornado flings the balls out', visual: (r, e) => r.tornadoRelease(e.x, e.y) },
  tornadoGone: null,
  starlings: { name: 'Starlings come for trapped balls', visual: (r) => r.rescueIn('starlings') },
  gulls: { name: 'Seagulls come for trapped balls', visual: (r) => r.rescueIn('gulls') },
  bats: { name: 'Bats come for trapped balls', visual: (r) => r.rescueIn('bats') },
  tunnel: { name: 'Ball changes plane', visual: (r, e) => { const p = r.mid(e.r, e.c); r.tunnelRing(p.x, p.y, e.to); } },
  spinnerReveal: { name: 'Spinner revealed' },
  pushReveal: { name: 'Steel push block revealed' },
  madness: { name: 'Madness volley' },
  mutualFire: { name: 'Mutual volley' },
  push: { name: 'Push', visual: (r, e) => r.slide(e.c, e.r0 + 1, e.r1 + 1) },
  madnessReady: { name: 'Madness ready' },
  split: null,
  return: null,
  advance: { name: 'Rows advance', visual: (r) => r.advance() },
  allClear: {
    name: 'Success!',
    visual: (r, e) => {
      r.floater('Success!', W / 2, LOGICAL_H * 0.42, '#7CFFB2', CELL * 1.6, true, 1.6);
      const bonus = finishBonus(e);
      if (bonus) r.finishBonus(bonus.name, W / 2, LOGICAL_H * 0.42 + CELL * 1.7, bonus.money);
    },
  },
  steam: { name: 'Steam: a fire ball meets an ice block, or an ice ball a fire block', visual: (r, e) => r.steam(e.r, e.c) },
  thermalShock: { name: 'Thermal shock: a burning block freezes, or a frozen one catches fire, and cracks', visual: (r, e) => r.thermalShock(e.r, e.c) },
  boardClear: { name: 'One board of two is clear', visual: (r, e) => r.boardClear(e.board, e.front) },
  switchStay: { name: 'Switch stays in the bottom row', visual: (r, e) => r.switchArrive(e.c, 0) },
  portalWrap: { name: 'Portal comes back at the top', visual: (r, e) => r.portalArrive(e.c) },
  beaconWrap: { name: 'Beacon comes back at the top', visual: (r, e) => r.switchArrive(e.c) },
  clear: { name: 'Level clear' },
  fail: { name: 'Level failed' },
};

const BIRD_NAME: Record<BirdKind, string> = { hawk: 'Hawk', crow: 'Crow', dove: 'Dove', shrike: 'Shrike', magpie: 'Magpie' };
/**
 * What this step's events call for in words (REQ-117): only something that changes what the player can do and is
 * easy to miss. Switches, board changes, and tornadoes show themselves, so they get none.
 */
export function notices(evs: GameEvent[]): string[] {
  const out: string[] = [], birds = new Map<string, number>();
  for (const e of evs) {
    if (e.type === 'uncage') { const n = e.kind ? BIRD_NAME[e.kind] : 'Bird'; birds.set(n, (birds.get(n) ?? 0) + 1); }
    if (e.type === 'jar' && !out.length) out.push('Fireflies released');
  }
  for (const [n, k] of birds) out.push(`${n}${k > 1 ? 's' : ''} released`);
  return out;
}

/** Play each event's visual and sound (DES-022). */
export function playEffects(renderer: Renderer, audio: AudioFx, evs: GameEvent[]): void {
  for (const t of notices(evs)) renderer.notice(t);
  for (const e of evs) {
    const fx = EFFECTS[e.type] as FxEntry | null;
    // Split planes: a back-plane event shows only a break or a falling spider, where the back plane is drawn (REQ-067).
    if (e.plane) { renderer.backLight(e); if (e.type === 'break') renderer.backBurst(e.r, e.c); if (e.type === 'spiderFall') renderer.backFall(e, SPIDER_DOWN); }
    else fx?.visual?.(renderer, e);
    const s = e.type === 'grow' && e.giga ? 'giga' : e.type === 'gem' && e.coin ? 'coin' : EVENT_SFX[e.type];
    // Portal charge rises a semitone per level; an accelerator kick rises with the ball's speed.
    if (s) audio.play(s, e.type === 'portalCharge' ? e.level : e.type === 'accel' ? Math.round((e.speed - 1) * 8) : 0);
  }
}
