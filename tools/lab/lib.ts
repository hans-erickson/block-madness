// Shared by the lab helpers (tools/lab/README.md): reading a level, playing model games, and printing a board.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cloneWorld } from '../../src/sim/clone';
import { ANGLED, loadLevel } from '../../src/sim/level';
import { PATIENT, playShot } from '../../src/sim/replay';
import type { Rng } from '../../src/sim/rng';
import { CHANNEL_DIRS, breakableHp, breakablesIn, type GameEvent, type Level, type World } from '../../src/sim/types';

const LEVELS = join(import.meta.dirname, '../../src/levels');

/** A level by path, by concept number (`23`), or by campaign number (`091`). */
export function readLevel(arg: string | undefined, usage: string): Level {
  if (!arg) { console.error(`usage: npx tsx tools/lab/${usage}`); process.exit(2); }
  const path = /^\d{2}$/.test(arg) ? join(LEVELS, 'preview', `${arg}.json`) : /^\d{3}$/.test(arg) ? join(LEVELS, 'campaign', `${arg}.json`) : arg;
  return loadLevel(JSON.parse(readFileSync(path, 'utf8')));
}

/** The value after `--name`, if given, and the other arguments. */
export function options(names: string[]): { pos: string[]; opt: Record<string, string | undefined> } {
  const pos: string[] = [], opt: Record<string, string | undefined> = {};
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const name = args[i].startsWith('--') ? args[i].slice(2) : undefined;
    if (name === undefined) pos.push(args[i]);
    else if (names.includes(name)) opt[name] = args[++i];
    else { console.error(`unknown option --${name}`); process.exit(2); }
  }
  return { pos, opt };
}

export const aim = (deg: number): [number, number] => { const a = (deg * Math.PI) / 180; return [Math.cos(a), -Math.sin(a)]; };

const left = (w: World) => { let s = 0; for (const row of [...w.grid, ...(w.back?.grid ?? [])]) for (const c of row) s += breakableHp(c) + 2 * breakablesIn(c); return s; };

/** One shot of the player model (tools/human.ts): the best of 4 random aims, played with up to ±3° of error. */
export function modelShot(w: World, rng: Rng, onEvents?: (ev: GameEvent[]) => void): void {
  let best = 90, bestS = Infinity;
  for (let i = 0; i < 4; i++) {
    const deg = 10 + rng.next() * 160, c = cloneWorld(w);
    playShot(c, { dir: aim(deg) }, 1, undefined, true, undefined, undefined, PATIENT);
    const s = c.phase === 'cleared' ? -1 : c.phase === 'failed' ? 1e9 : left(c);
    if (s < bestS) { bestS = s; best = deg; }
  }
  const deg = Math.min(170, Math.max(10, best + (rng.next() * 2 - 1) * 3));
  playShot(w, { dir: aim(deg) }, 1, undefined, true, undefined, onEvents, PATIENT);
}

const PREFIX: Record<string, string> = { std: '', bomb: 'b', push: 'u', harden: 'h', spread: 's', chain: 'c', fire: 'f', ice: 'i', heavy: 'w', web: 'web', mega: 'm', rotor: 'r', flare: 'l', gem: '*', jar: 'j', moon: 'o' };
const GATES = { up: '^', down: 'v', left: '<', right: '>', ne: '↗', nw: '↖', se: '↘', sw: '↙' };

/** A cell close to its level token (src/sim/level.ts), for reading; not every detail is shown. */
export function cellText(c: World['grid'][number][number]): string {
  if (!c) return '.';
  const sign = (p: number) => (p > 0 ? '+' : '-');
  switch (c.t) {
    case 'block':
      if (c.slope !== undefined) return [c, c.other].map((h) => (h ? (h.kind === 'steel' ? '' : h.steel ? (h.kind === 'push' ? 'U' : '#' + PREFIX[h.kind]) : PREFIX[h.kind] + h.hp) + ANGLED[h.slope!] : '')).join('');
      if (c.kind === 'steel') return c.beacon ? 'L*' : c.lamp ? `${c.bulb ? 'B' : 'L'}@${c.lamp}` : '#';
      if (c.steel) return c.kind === 'push' ? 'U' : c.kind === 'rotor' ? 'R' : '#' + PREFIX[c.kind];
      return `${c.pole ? sign(c.pole) : c.tough ? 'k' : PREFIX[c.kind]}${c.hp}${c.key ? '!' + c.key : ''}`;
    case 'door': return c.pole ? `[${sign(c.pole)}]` : `${c.cage ? 'K' : c.open ? 'd' : 'D'}@${c.ch}${c.and ? '&' + c.and : ''}`;
    case 'pickup': return c.pole ? `(${sign(c.pole)})` : c.money ? 'M' : '+';
    case 'gate': return GATES[c.dir];
    case 'channel': return 'C' + CHANNEL_DIRS[c.dir] + (c.alt !== undefined ? '/' + CHANNEL_DIRS[c.alt] : '');
    case 'portal': return 'P' + c.pair;
    case 'switch': return 'S' + c.ch + (c.timer ? 't' : c.fuse ? 'x' : '');
    case 'well': return c.pole ? 'M' + sign(c.pole) : c.off ? 'g' : 'G';
    case 'laser': return { h: 'L-', v: 'L|', ne: 'L/', nw: 'L\\' }[c.dir];
    case 'bumper': return 'O';
    case 'accel': return 'A';
    case 'emag': return 'E';
    case 'tunnel': return 'T';
    case 'fuseLine': return '~';
    default: return c.t.slice(0, 3);
  }
}

/** Print the board, top row first, with row numbers (19 is the top); both boards if there are two. */
export function showBoard(w: World): void {
  for (const [name, grid] of [['', w.grid], ['back board', w.back?.grid]] as const) {
    if (!grid) continue;
    if (name) console.log(name);
    for (let r = grid.length - 1; r >= 0; r--) console.log(String(r).padStart(2) + grid[r].map((c) => cellText(c).padStart(5)).join(''));
  }
}
