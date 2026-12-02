import { describe, expect, it } from 'vitest';
import { EVENT_SFX } from '../../src/app/audio';
import { EFFECTS, type EventType } from '../../src/app/fx';

describe('effect registry (DES-022)', () => {
  it('has an entry for every event with a sound or a visual', () => {
    for (const t of Object.keys(EFFECTS) as EventType[]) {
      const fx = EFFECTS[t];
      if (EVENT_SFX[t]) expect(fx, t).not.toBeNull();
      if (fx) expect(fx.name.length, t).toBeGreaterThan(0);
    }
  });
  it('gives the web break, portal charge, and overload their own sounds (REQ-034, REQ-052)', () => {
    expect(EVENT_SFX.webBreak).toBe('webBreak');
    expect(EVENT_SFX.portalCharge).toBe('portalCharge');
    expect(EVENT_SFX.overload).toBe('overload');
    expect(EFFECTS.webBreak?.visual).toBeTypeOf('function');
    expect(EFFECTS.overload?.visual).toBeTypeOf('function');
  });
});
