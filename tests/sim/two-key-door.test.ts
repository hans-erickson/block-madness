// Doors that need two channels (REQ-098, DES-051).
import { describe, expect, it } from 'vitest';
import { parseLevel, parseToken } from '../../src/sim/level';
import { toggleChannel } from '../../src/sim/rules';
import { createWorld } from '../../src/sim/world';
import { VIEWER } from '../../src/app/fx-scripts';
import { fire, step } from '../../src/sim/sim';
import { UP, X, hpAt, lvl } from './helpers';

const rows = ['9 9 9 9', '# D@1&2 # #', '.', 'S1 . S2'];
describe('two-key doors (REQ-098)', () => {
  it('parses D@1&2, and rejects the same channel twice or a missing switch', () => {
    expect(parseToken('D@1&2')).toEqual({ t: 'door', ch: '1', and: '2', open: false });
    expect(parseToken('D@1&1')).toBeNull();
    const raw = (last: string) => ({ id: 't', name: 't', seed: 1, volley: 1, stars: { three: 5, two: 10 }, lowestRow: 8, rows: ['9 . . . . . . . . . . . . . .', `D@1&2 . ${last} . . . . . . . . . . . .`] });
    expect(parseLevel(raw('S1')).errors.map((e) => e.message).join()).toContain('channel 2 has targets but no switch');
    const ok = { ...raw('S1'), rows: ['9 . . . . . . . . . . . . . .', 'D@1&2 . S1 . S2 . . . . . . . . . .'] };
    expect(parseLevel(ok).errors).toEqual([]);
  });
  it('opens only while both channels are on, in either order', () => {
    for (const [a, b] of [['1', '2'], ['2', '1']]) {
      const w = createWorld(lvl(rows, { volley: 1, lowestRow: 8 }));
      const open = () => w.grid.flat().some((c) => c?.t === 'door' && c.open);
      toggleChannel(w, a, []);
      expect(open()).toBe(false);
      toggleChannel(w, b, []);
      expect(open()).toBe(true);
      toggleChannel(w, a, []);
      expect(open()).toBe(false);
    }
  });
  it('blocks a ball until both are on', () => {
    const w = createWorld(lvl(rows, { volley: 1, lowestRow: 8 }));
    const shoot = () => { w.launcherX = X(1); fire(w, UP); for (let i = 0; i < 2400 && w.phase === 'flying'; i++) step(w); };
    const top = () => { for (let r = 19; r > 0; r--) if (w.grid[r]?.[1]?.t === 'block') return hpAt(w, r, 1); return 0; };
    shoot();
    expect(top()).toBe(9);
    toggleChannel(w, '1', []); toggleChannel(w, '2', []);
    shoot();
    expect(top()).toBeLessThan(9);
  });
  it('is shown in the effects viewer', () => {
    const s = VIEWER.find((v) => v.id === 'twoKeyDoor')!.stage();
    let done = 0;
    for (let i = 0; i < s.simulate * 240; i++) done += step(s.world).filter((e) => e.type === 'keyDone').length;
    expect(done).toBe(2);
    expect(s.world.grid.flat().some((c) => c?.t === 'door' && c.open)).toBe(true);
    expect(s.world.grid.flat().filter((c) => c?.t === 'block' && c.kind === 'std' && c.hp < 9).length).toBeGreaterThan(0);
  });
});
