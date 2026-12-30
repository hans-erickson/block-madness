import { describe, expect, it } from 'vitest';
import { twinAims } from '../../src/app/aim';
import { combinedMadnessText, madnessText } from '../../src/app/madness';
import { canFireMutual, fire, fireMutual, step } from '../../src/sim/sim';
import { createWorld } from '../../src/sim/world';
import { lvl } from '../sim/helpers';

describe('combined madness name (REQ-041)', () => {
  it('names both types as one madness in the level order', () => {
    const t = combinedMadnessText(['mega', 'mirror']);
    expect(t.startsWith('Mega Mirror madness!')).toBe(true);
    expect(t).toContain('double damage');
    expect(t).toContain('mirror image');
    expect(combinedMadnessText(['mirror', 'mega']).startsWith('Mirror Mega madness!')).toBe(true);
    expect(combinedMadnessText(['mega', 'mirrorTop']).startsWith('Mega Top Mirror madness!')).toBe(true);
  });
});

describe('Mirror path preview (REQ-002)', () => {
  it('mirrors the aim about the vertical only when a Mirror meter is ready', () => {
    const w = createWorld(lvl(['9 9 9'], { madness: ['mega', 'mirror'] }));
    const d = { x: 0.6, y: -0.8 };
    expect(twinAims(w, d)).toEqual([]);
    w.meters[1].ready = true;
    expect(twinAims(w, d).map((t) => t.dir)).toEqual([{ x: -0.6, y: -0.8 }]);
    expect(twinAims(w, d)[0].start.x).toBe(w.launcherX);
    w.meters[1].ready = false;
    w.meters[0].ready = true;
    expect(twinAims(w, d)).toEqual([]);
  });
});

describe('Mutual in a pair (REQ-048)', () => {
  const L = lvl(['9 9 9'], { madness: ['mirrorTop', 'mutual'], volley: 4 });
  const d = { x: 0.6, y: -0.8 };
  it('each meter does its own part, and a second volley in a Top Mirror shot has twins too', () => {
    const w = createWorld(L);
    w.meters[0].ready = true; // Top Mirror
    fire(w, d);
    expect(w.madness).toEqual(['mirrorTop']);
    expect(w.balls).toHaveLength(8);
    w.mutual.held = true;
    fireMutual(w, d);
    expect(w.balls.filter((b) => b.mutual)).toHaveLength(8);
    expect(w.balls.filter((b) => b.mutual && b.twin)).toHaveLength(4);
  });
  it('the preview shows the twins of the volley about to be fired, not those of the next shot', () => {
    const w = createWorld(L);
    fire(w, d);
    for (let i = 0; i < 60; i++) step(w);
    w.meters[0].ready = true; // filled during the shot: it is for the next one
    expect(twinAims(w, d)).toEqual([]);
    w.mutual.held = true;
    expect(canFireMutual(w)).toBe(true);
    expect(twinAims(w, d)).toEqual([]);
    w.madness = ['mirrorTop'];
    expect(twinAims(w, d)).toHaveLength(1);
    expect(twinAims(w, d)[0].dir.y).toBeGreaterThan(0);
  });
  it('the message says what the pair does', () => {
    expect(madnessText('mutual', L.madness)).toContain('Fired during a madness shot');
    expect(madnessText('mirrorTop', L.madness)).toContain('A Mutual volley fired during that shot');
    expect(madnessText('mega', ['mega', 'mirror'])).toContain('effects combine');
  });
});
