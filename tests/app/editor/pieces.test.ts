// The piece catalog (block-madness/level-editor REQ-001, REQ-002, REQ-005, REQ-006).
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { GROUPS, PIECES, convert, describe as read, flipToken, pieceById, setTokProp, tokenOf, visibleFields } from '../../../src/app/editor/pieces';
import { parseToken } from '../../../src/sim/level';
import { CHANNEL_DIRS } from '../../../src/sim/types';

const CTX = { twoBoards: false, midnight: false, onCage: false };
/** Every form of token in the game's grammar, with a sample of the numbers. */
export function grammar(): string[] {
  const out = ['#', '#f', '#i', '#w', '#l', '◣', '◢', '◤', '◥', 'U', 'R', 'R@3', 'L*', 'L@2', 'B@9', 'K@1', '~', 'T', 'F', '+', 'M', 'L-', 'L|', 'O', 'A', 'G', 'G@1', 'g@1', 'E', 'E@4', 'e@4', '(+)', '(-)', '[+]', '[-]', 'D@1', 'd@1', 'D@1&2', 'D@7&3', '*1', '*99', 'Pa', 'Pz', 'Pa@5'];
  for (const p of ['', 'p', 'k', 'U', '+', '-', ...'buhscfiwmrljo']) for (const hp of [1, 12, 9999]) out.push(`${p}${hp}`, `${p}${hp}!4`);
  out.push('r6@1', 'r6@1!2');
  for (const g of ['^', 'v', '<', '>']) out.push(g, `${g}@2`);
  for (const s of ['+', '-']) for (const m of ['M', 'm', 'X']) out.push(...(m === 'M' ? [`M${s}`] : []), `${m}${s}@6`);
  for (let n = 1; n <= 9; n++) out.push(`S${n}`, `S${n}t`, `S${n}x`);
  for (const a of CHANNEL_DIRS) { out.push(`C${a}`, `C${a}@1`); for (const b of CHANNEL_DIRS) if (a !== b) out.push(`C${a}/${b}`, `C${a}/${b}@8`); }
  return out;
}

describe('piece catalog', () => {
  it('reads every token of the grammar as a piece and writes the same token back (REQ-001)', () => {
    for (const tok of grammar()) {
      expect(parseToken(tok), tok).not.toBeNull();
      const d = read(tok);
      expect(d, tok).not.toBeNull();
      expect(d!.piece.write(d!.props), tok).toBe(tok);
      // One token, one piece.
      expect(PIECES.filter((p) => p.read(parseToken(tok)!)).map((p) => p.id), tok).toHaveLength(1);
    }
    expect(read('.')).toBeNull();
    expect(read('zz')).toBeNull();
  });
  it('reads every token of every level file (REQ-001)', () => {
    for (const dir of ['src/levels', 'src/levels/campaign', 'src/levels/preview']) for (const f of readdirSync(dir).filter((x) => /^\d+\.json$/.test(x))) {
      const j = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
      for (const tok of [...j.rows, ...(j.back ?? [])].flatMap((r: string) => r.trim().split(/\s+/))) if (tok !== '.') {
        const d = read(tok);
        expect(d && d.piece.write(d.props), `${f} ${tok}`).toBe(tok);
      }
    }
  });
  it('every piece has a name, an explanation, a known group, and defaults the game accepts (REQ-005)', () => {
    expect(new Set(PIECES.map((p) => p.id)).size).toBe(PIECES.length);
    expect(new Set(PIECES.map((p) => p.name)).size).toBe(PIECES.length);
    for (const p of PIECES) {
      expect(p.about.length, p.id).toBeGreaterThan(15);
      expect(GROUPS.some((g) => g.id === p.group)).toBe(true);
      expect(read(p.write(p.defaults))?.piece.id, p.id).toBe(p.id);
      expect(p.fields.map((f) => f.key).sort(), p.id).toEqual(Object.keys(p.defaults).sort());
    }
  });
  it('every choice of every field gives a token the game knows, of the same piece (REQ-001, REQ-002)', () => {
    for (const p of PIECES) for (const f of p.fields) {
      const values = f.options?.map((o) => o.value) ?? (f.type === 'dir8' ? [0, 1, 2, 3, 4, 5, 6, 7] : f.type === 'switch' ? ['1', '9', ...(f.none ? [''] : [])]
        : f.type === 'pair' ? ['a', 'z'] : f.type === 'toggle' ? [true, false] : [f.min!, f.max!]);
      for (const v of values) expect(read(setTokProp(p.write(p.defaults), f.key, v))?.piece.id, `${p.id} ${f.key}=${v}`).toBe(p.id);
    }
  });
  it('shows a property only when it matters (REQ-002)', () => {
    const keys = (id: string, change = {}) => visibleFields(pieceById(id).fields, { ...pieceById(id).defaults, ...change }, CTX).map((f) => f.key);
    expect(keys('steel')).toEqual([]);
    expect(keys('block')).toEqual(['hp', 'key']);
    expect(keys('gem')).toEqual(['hp']);
    expect(keys('well')).toEqual(['ch']);
    expect(keys('well', { ch: '2' })).toEqual(['ch', 'start']);
    expect(keys('door')).toEqual(['ch', 'start', 'and']);
    expect(keys('door', { start: 'open' })).toEqual(['ch', 'start']);
  });
  it('keeps properties legal together', () => {
    expect(setTokProp('D@1&2', 'ch', '2')).toBe('D@2');
    expect(setTokProp('D@1&2', 'start', 'open')).toBe('d@1');
    expect(setTokProp('g@3', 'ch', '')).toBe('G');
    expect(setTokProp('Cn/e', 'dir', 2)).toBe('Ce/n');
    expect(setTokProp('Cn/e', 'alt', 0)).toBe('Ce/n');
    expect(setTokProp('#', 'hp', 5)).toBe('#');
  });
  it('flips what has a direction, and flipping twice changes nothing (REQ-006)', () => {
    for (const tok of grammar()) expect(flipToken(flipToken(tok)), tok).toBe(tok);
    expect(['◣', '◤', 'Cne', 'Cn', 'Cw/se@2', '<@1', '^', '5'].map(flipToken)).toEqual(['◢', '◥', 'Cnw', 'Cn', 'Ce/sw@2', '>@1', '^', '5']);
  });
  it('changes a piece into another, keeping what both have', () => {
    expect(convert('12!3', 'fire')).toBe('f12!3');
    expect(convert('f7', 'steel')).toBe('#');
    expect(convert('S4t', 'door')).toBe('D@4');
    expect(convert('500', 'gem')).toBe('*99');
    expect(convert('5', 'switch')).toBe('S1');
    expect(convert('zz', 'block')).toBe('5');
    for (const tok of grammar()) for (const p of PIECES) expect(read(convert(tok, p.id))?.piece.id, `${tok} → ${p.id}`).toBe(p.id);
    expect(tokenOf('channel', { dir: 3, ch: '' })).toBe('Cse');
  });
});
