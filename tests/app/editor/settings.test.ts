// Level settings of the editor (DES-009 of block-madness/level-editor): shown when they apply, and never left illegal.
import { describe, expect, it } from 'vitest';
import { addBoard, newDraft, setTok, type Draft } from '../../../src/app/editor/model';
import { problems } from '../../../src/app/editor/problems';
import { getSetting, keptFields, refillRow, sections, setRefill, setSetting } from '../../../src/app/editor/settings';

const draft = (...toks: string[]): Draft => { const d = newDraft(); ['5', ...toks].forEach((t, i) => setTok(d, 'A', 14, i * 2, t)); return d; };
const keys = (d: Draft) => sections(d).flatMap((s) => s.fields.map((f) => f.key));

describe('level settings (REQ-009)', () => {
  it('are shown only when they do something', () => {
    expect(keys(draft())).not.toContain('bombBlast');
    expect(keys(draft('b5'))).toContain('bombBlast');
    expect(keys(draft())).not.toContain('chainDamage');
    expect(keys(draft('c5'))).toContain('chainDamage');
    expect(keys(draft())).not.toContain('cross');
    const two = draft(); addBoard(two);
    expect(keys(two)).toContain('cross');
  });
  it('every madness offered, alone or as a pair, is one the game takes', () => {
    for (const dark of ['', 'on']) for (const mode of ['one', 'two']) {
      const d = draft(); setSetting(d, 'midnight', dark); setSetting(d, 'madMode', mode);
      for (const key of mode === 'two' ? ['mad1', 'mad2'] : ['mad1']) for (const o of sections(d).flatMap((s) => s.fields).find((f) => f.key === key)!.options!) {
        setSetting(d, key, o.value);
        expect(getSetting(d, key)).toBe(o.value);
        expect(problems(d), `${dark} ${mode} ${key} ${o.value}`).toEqual([]);
      }
    }
  });
  it('turning the light on drops Moonlight, and star limits stay in order', () => {
    const d = draft();
    setSetting(d, 'midnight', 'on'); setSetting(d, 'mad1', 'moonlight'); setSetting(d, 'midnight', '');
    expect(problems(d)).toEqual([]);
    setSetting(d, 'two', 4); setSetting(d, 'three', 7);
    expect(d.rest.stars).toEqual({ three: 7, two: 7 });
    setSetting(d, 'two', 3);
    expect(d.rest.stars).toEqual({ three: 3, two: 3 });
  });
  it('the refill row is legal, and gone when empty', () => {
    const d = draft();
    setRefill(d, 'refill', 14, '#');
    expect(refillRow(d)[14]).toBe('#');
    expect(problems(d)).toEqual([]);
    setRefill(d, 'refill', 14, '.');
    expect('refill' in d.rest).toBe(false);
  });
  it('fields it does not know are listed', () => { const d = draft(); d.rest.zebra = 1; expect(keptFields(d)).toEqual(['zebra']); });
});
