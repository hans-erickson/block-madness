// Play one model game and print the board after shot N and at the end: what is left, and why it is hard to reach.
import { Rng } from '../../src/sim/rng';
import { createWorld } from '../../src/sim/world';
import { modelShot, options, readLevel, showBoard } from './lib';

const { pos, opt } = options(['seed', 'after']);
const L = readLevel(pos[0], 'endboard.ts <level> [--seed 7] [--after 6]');
const rng = new Rng(Number(opt.seed ?? 7)), after = Number(opt.after ?? 6);
const w = createWorld(L);
let k = 0;
while (w.phase !== 'cleared' && w.phase !== 'failed' && k < 60) {
  modelShot(w, rng);
  if (++k === after) { console.log(`after ${k} shots`); showBoard(w); }
}
console.log(`${w.phase} after ${k} shots${w.spiders.length ? `; spiders: ${w.spiders.map((s) => s.state).join(' ')}` : ''}`);
showBoard(w);
