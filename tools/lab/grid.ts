// Print the board of a saved snapshot, or of a level at its start.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isSnapshot, restoreSnapshot } from '../../src/sim/snapshot';
import { CELL } from '../../src/sim/types';
import { createWorld } from '../../src/sim/world';
import { options, readLevel, showBoard } from './lib';

const arg = options([]).pos[0] ?? '';
const dir = join(import.meta.dirname, '../../snapshots');
const name = arg.replace(/\.json$/, '') + '.json';
const path = [arg, join(dir, name), join(dir, 'done', name)].find((p) => p && existsSync(p));
const json: unknown = path?.endsWith('.json') ? JSON.parse(readFileSync(path, 'utf8')) : undefined;
const w = isSnapshot(json) ? restoreSnapshot(json).world : createWorld(readLevel(arg, 'grid.ts <snapshot name or file | level>'));
showBoard(w);
console.log(`shot ${w.shot}, ${w.phase}, ${w.balls.length} balls, volley ${w.volley}, launcher at column ${(w.launcherX / CELL).toFixed(1)}`);
