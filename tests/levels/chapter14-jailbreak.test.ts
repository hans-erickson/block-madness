// Level 134, Jailbreak: the level tells its story (REQ-115). In a file of its own, since the player model takes a while.
import { describe, expect, it } from 'vitest';
import { CAMPAIGN_SOLUTIONS } from '../../src/levels/campaign';
import { PATIENT, playShot } from '../../src/sim/replay';
import { createWorld } from '../../src/sim/world';
import { clearRate } from '../../tools/human';
import { named } from './wildlife-lib';

const L = named('Jailbreak');

describe('Jailbreak (REQ-115)', () => {
  it('the switch over the spiders frees the magpie, then the shrikes, then the balls', () => {
    const w = createWorld(L), log: string[] = [];
    let most = 0;
    for (const s of CAMPAIGN_SOLUTIONS['134'].sturdy!.shots) {
      playShot(w, s, 1, undefined, false, undefined, (ev) => {
        for (const e of ev) if (e.type === 'switch' || e.type === 'uncage') { const t = `${e.type} ${e.ch}`; if (!log.includes(t)) log.push(t); }
        most = Math.max(most, w.webs.length);
      });
    }
    expect(log).toEqual(['switch 1', 'uncage 1', 'switch 2', 'uncage 2']);
    expect(most).toBeGreaterThanOrEqual(6); // the spiders had settled in before the birds got out
    expect(w.phase).toBe('cleared');
  });
  it('no first shot near straight up reaches the switch', () => {
    for (let deg = 87; deg <= 93; deg += 0.5) {
      const a = (deg * Math.PI) / 180;
      let hit = false;
      playShot(createWorld(L), { dir: [Math.cos(a), -Math.sin(a)] }, 1, undefined, true, undefined, (ev) => { hit ||= ev.some((e) => e.type === 'uncage'); }, PATIENT);
      expect(hit, `${deg}°`).toBe(false);
    }
  }, 20_000);
  // Two tests, so that neither runs out of time while the full suite loads the machine.
  const rate = (level: typeof L) => clearRate(level, { trials: 16, k: 3 }).rate;
  it('breaking the webs without the birds hardly ever works', () => { expect(rate({ ...L, birds: undefined })).toBeLessThan(0.05); }, 90_000);
  it('with the birds, the player model clears it now and then', () => { expect(rate(L)).toBeGreaterThan(0.1); }, 90_000);
});
