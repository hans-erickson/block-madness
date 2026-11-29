// REQ-043: player-facing text uses American English spellings and Oxford commas.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MADNESS_TEXT } from '../src/app/madness';
import { LEVELS } from '../src/levels';

const BRITISH = /\b(colou?r(ed|s)?|armou?r(ed)?|neighbou?r(s|ing)?|favou?r(ite)?|behavio?u?r|centre|grey|realise|organise|travelled|cancelled)\b/gi;
const AMERICAN = new Set(['color', 'colored', 'colors', 'armor', 'armored', 'neighbor', 'neighbors', 'neighboring', 'favor', 'favorite', 'behavior', 'traveled', 'canceled']);
/** "a, b and c" without the serial comma. */
const NO_OXFORD = /\b[\w’']+, [\w’' ]+? (and|or) [\w’']+/;

function uiStrings(): string[] {
  const out: string[] = [];
  for (const f of ['src/app/ui/screens.ts', 'src/app/game.ts', 'src/app/render/renderer.ts']) {
    const src = readFileSync(join(__dirname, '..', f), 'utf8').replace(/\/\/.*$/gm, '');
    for (const m of src.matchAll(/'([^'\n]{4,})'/g)) if (/ /.test(m[1]) && /^[A-Z]/.test(m[1])) out.push(m[1]);
  }
  return out;
}
const all = () => [...LEVELS.map((L) => L.hint ?? ''), ...Object.values(MADNESS_TEXT), ...uiStrings()].filter(Boolean);

describe('player-facing text (REQ-043)', () => {
  it('uses American spellings', () => {
    const bad = all().flatMap((t) => [...t.matchAll(BRITISH)].map((m) => m[0]).filter((w) => !AMERICAN.has(w.toLowerCase())).map((w) => `${w} in "${t}"`));
    expect(bad).toEqual([]);
  });
  it('uses Oxford commas in lists', () => {
    expect(all().filter((t) => NO_OXFORD.test(t))).toEqual([]);
  });
  it('the checks catch the old wording', () => {
    expect('Armoured blocks'.match(BRITISH)).toBeTruthy();
    expect(NO_OXFORD.test('fire, ice or weight')).toBe(true);
    expect(NO_OXFORD.test('fire, ice, or weight')).toBe(false);
  });
});
