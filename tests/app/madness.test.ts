import { describe, expect, it } from 'vitest';
import { twinAims } from '../../src/app/aim';
import { combinedMadnessText } from '../../src/app/madness';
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
