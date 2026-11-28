// Deep copy of a world (solver search). The level is shared (immutable).
import { Rng } from './rng';
import type { World } from './types';

export function cloneWorld(w: World): World {
  const { level, rng, ...rest } = w;
  const copy = structuredClone(rest) as Omit<World, 'level' | 'rng'>;
  return { ...copy, level, rng: Rng.fromState(rng.state) };
}
