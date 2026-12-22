// What happens in the player model's games: clears, the longest shot of each game, and events per game.
import { Rng } from '../../src/sim/rng';
import { DT } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { modelShot, options, readLevel } from './lib';

const { pos, opt } = options(['games', 'seed']);
const L = readLevel(pos[0], 'events.ts <level> [--games 6] [--seed 7]');
const games = Number(opt.games ?? 6), rng = new Rng(Number(opt.seed ?? 7));
const count = new Map<string, number>(), longest: number[] = [];
let wins = 0, shots = 0, gems = 0;
for (let g = 0; g < games; g++) {
  const w = createWorld(L);
  let k = 0, gem = false, long = 0;
  while (w.phase !== 'cleared' && w.phase !== 'failed' && k < 60) {
    modelShot(w, rng, (ev) => {
      for (const e of ev) {
        const key = e.type + ('pays' in e && e.pays ? '+pays' : '');
        count.set(key, (count.get(key) ?? 0) + 1);
        if (e.type === 'gem') gem = true;
      }
    });
    long = Math.max(long, (w.time - w.shotStart) * DT);
    k++;
  }
  longest.push(long);
  if (w.phase === 'cleared') { wins++; shots += k; }
  if (gem) gems++;
}
console.log(`clears ${wins}/${games}${wins ? ` in ${(shots / wins).toFixed(1)} shots` : ''}, gem ${gems}/${games}`);
console.log(`longest shot of each game (s): ${longest.map((x) => x.toFixed(0)).join(' ')}`);
console.log('events per game: ' + [...count].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${(n / games).toFixed(1)}`).join(', '));
