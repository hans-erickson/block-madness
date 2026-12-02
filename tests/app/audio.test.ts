import { describe, expect, it } from 'vitest';
import { AudioFx, EVENT_SFX } from '../../src/app/audio';

describe('audio (REQ-034)', () => {
  it('maps every listed game event to a distinct sound', () => {
    const required = { launch: 'launch', hit: 'hit', break: 'break', pickup: 'pickup', bomb: 'bomb', web: 'web', webBreak: 'webBreak', spinner: 'spinner', clear: 'clear', fail: 'fail' } as const;
    for (const [ev, sfx] of Object.entries(required)) expect(EVENT_SFX[ev as keyof typeof EVENT_SFX]).toBe(sfx);
    expect(new Set(Object.values(required)).size).toBe(Object.keys(required).length);
  });
  it('plays nothing when muted', () => {
    const a = new AudioFx();
    a.muted = true;
    expect(a.allow('hit', 0)).toBe(false);
  });
  it('throttles repeats of the same sound within 30 ms', () => {
    const a = new AudioFx();
    expect(a.allow('hit', 1000)).toBe(true);
    expect(a.allow('hit', 1010)).toBe(false);
    expect(a.allow('hit', 1031)).toBe(true);
    expect(a.allow('break', 1010)).toBe(true);
  });
});
