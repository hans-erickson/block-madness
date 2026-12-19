// Pieces no campaign level has (REQ-114, DES-062): labeled in the effects viewer, and listed for the concept levels.
import { describe, expect, it } from 'vitest';
import { VIEWER, statusOf } from '../../src/app/fx-scripts';
import { PREVIEW_LEVELS } from '../../src/levels/preview';
import { step } from '../../src/sim/sim';
import { cellY } from '../../src/sim/types';
import { notInCampaign, piecesOf, previewOnly } from '../../tools/pieces';
import { lvl } from '../sim/helpers';

describe('pieces the campaign lacks (REQ-114)', () => {
  it('tells a switched piece from a plain one', () => {
    expect(piecesOf(lvl(['9 ^', '. ^@1 . S1']))).toEqual(expect.arrayContaining(['gate', 'switched gate', 'switch']));
    expect(piecesOf(lvl(['9 ^']))).not.toContain('switched gate');
  });
  it('every viewer entry that uses one says Idea or Planned', () => {
    const missing = VIEWER.filter((v) => !statusOf(v.id)).flatMap((v) => notInCampaign(v.stage().world.level).map((p) => `${v.id}: ${p}`));
    expect(missing).toEqual([]);
  });
  it('lists what only concept levels have, with where to see it', () => {
    const all = previewOnly();
    const names = new Set(PREVIEW_LEVELS.map((L) => L.name));
    for (const p of all) for (const n of p.levels) expect(names.has(n), n).toBe(true);
    expect(all.some((p) => p.piece === 'gate' || p.piece === 'portal')).toBe(false); // the campaign has these
  });
  it('the well entry: balls fly straight past the sleeping well, and bend once the switch wakes it', () => {
    const w = VIEWER.find((v) => v.id === 'wellSwitch')!.stage().world, ids = w.balls.map((b) => b.id), bend = ids.map(() => 0);
    for (let i = 0; i < 960 && w.phase === 'flying'; i++) {
      step(w);
      for (const b of w.balls) if (b.state === 'flying' && b.vy < 0) { const k = ids.indexOf(b.id); bend[k] = Math.max(bend[k], Math.abs(b.vx)); }
    }
    expect(Math.max(...bend.slice(0, 3))).toBeLessThan(150);
    expect(Math.min(...bend.slice(4))).toBeGreaterThan(150);
  });
  it('the two-board key entry: the key in front opens the door behind, and the key there opens the door in front', () => {
    const w = VIEWER.find((v) => v.id === 'keysTwoBoards')!.stage().world, log: string[] = [];
    for (let i = 0; i < 240 * 12 && w.phase === 'flying'; i++)
      for (const e of step(w)) if (e.type === 'keyDone' || e.type === 'hit') { const s = `${e.type}${e.plane ? ' behind' : ''}`; if (log[log.length - 1] !== s) log.push(s); }
    expect(log).toEqual(['hit', 'keyDone', 'hit behind', 'keyDone behind', 'hit']);
    expect(previewOnly().filter((p) => !p.entries.length)).toEqual([]);
  });
  it('the gate entry: a switch lets balls through the one gate and shuts the other', () => {
    const w = VIEWER.find((v) => v.id === 'gateSwitch')!.stage().world, over = new Set<string>();
    const first = new Set(w.balls.slice(0, 2).map((b) => b.id));
    for (let i = 0; i < 960 && w.phase === 'flying'; i++) {
      step(w);
      for (const b of w.balls) if (b.state === 'flying' && b.y < cellY(9)) over.add(`${first.has(b.id) ? 'before' : 'after'} ${b.x < 360 ? 'left' : 'right'}`);
    }
    expect([...over].sort()).toEqual(['after right', 'before left']);
  });
});
