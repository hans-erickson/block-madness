// Concept level 17, Jailbreak: the level tells its story (REQ-115). In a file of its own, since the player model takes a while.
import { describe, expect, it } from 'vitest';
import { PREVIEW_LEVELS, PREVIEW_SOLUTIONS } from '../src/levels/preview';
import { PATIENT, playShot } from '../src/sim/replay';
import { createWorld } from '../src/sim/world';
import { clearRate } from '../tools/human';

const L = PREVIEW_LEVELS.find((l) => l.name === 'Jailbreak')!;

describe('Jailbreak (REQ-115)', () => {
  it('the switch over the spiders frees the magpie, then the shrikes, then the balls', () => {
    const w = createWorld(L), log: string[] = [];
    let most = 0;
    for (const s of PREVIEW_SOLUTIONS['17'].sturdy!.shots) {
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
  it('breaking the webs without the birds rarely works', () => {
    const o = { trials: 16, k: 3 };
    const without = clearRate({ ...L, birds: undefined }, o).rate;
    expect(without).toBeLessThan(0.2);
    expect(clearRate(L, o).rate).toBeGreaterThan(without + 0.25);
  }, 60_000);
});
