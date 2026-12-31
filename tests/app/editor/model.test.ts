// The editor's level model, objects, links, and problems (block-madness/level-editor).
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { linksOf, madnessChoices, nextPair, pairOptions, switchOptions } from '../../../src/app/editor/links';
import {
  History, addBoard, addObj, besideSel, copySel, extent, flipSel, fromJson, getTok, inRect, moveSel, newDraft, objsOf, paste, removeBoard, setTok, toJson, type Draft,
} from '../../../src/app/editor/model';
import { LISTS, OBJECTS, defOf, objById, pathOf, sweepOf, type Obj } from '../../../src/app/editor/objects';
import { visibleFields } from '../../../src/app/editor/pieces';
import { problems } from '../../../src/app/editor/problems';
import { loadLevel, parseLevel, readLevel } from '../../../src/sim/level';
import { createWorld } from '../../../src/sim/world';

const files = ['src/levels', 'src/levels/campaign', 'src/levels/preview'].flatMap((dir) => readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).map((f) => `${dir}/${f}`));
const load = (f: string): Obj => JSON.parse(readFileSync(f, 'utf8'));
/** A playable level with a switch and a door, and the middle empty. */
function base(): Draft {
  const d = newDraft();
  setTok(d, 'A', 19, 0, '5'); setTok(d, 'A', 18, 0, 'S1'); setTok(d, 'A', 18, 14, 'D@1');
  return d;
}
const texts = (d: Draft) => problems(d).map((p) => p.text);

describe('level files in and out (REQ-014)', () => {
  it('every level comes out with the same content, and with no problem', () => {
    expect(files.length).toBeGreaterThan(170);
    for (const f of files) {
      const j = load(f), out = toJson(fromJson(j)), tidyRows = (r?: string[]) => r?.map((x) => x.trim().split(/\s+/).join(' '));
      expect({ ...out, id: j.id }, f).toEqual({ ...j, rows: tidyRows(j.rows), ...(j.back ? { back: tidyRows(j.back) } : {}) });
      expect(texts(fromJson(j)), f).toEqual([]);
    }
  });
  it('works out the rows from what is painted (REQ-017)', () => {
    const d = newDraft();
    setTok(d, 'A', 9, 3, '5'); setTok(d, 'A', 16, 3, '5');
    expect([toJson(d).lowestRow, toJson(d).rows.length]).toEqual([9, 8]);
    setTok(d, 'A', 16, 3, '.');
    expect([toJson(d).lowestRow, toJson(d).rows.length]).toEqual([9, 1]);
    expect(extent(fromJson(load('src/levels/campaign/012.json'))).high).toBe(20);
  });
});

describe('reading an unfinished level (DES-006)', () => {
  it('gives what can be read next to the errors, and parseLevel still refuses', () => {
    const j = { id: 1, name: 'x', seed: 1, volley: 3, stars: { three: 1, two: 1 }, lowestRow: 18, rows: ['5 zz S1 . . . . . . . . . . . .'] };
    const r = readLevel(j);
    expect(r.errors.length).toBeGreaterThan(1);
    expect(r.level!.rows[0][0]).toMatchObject({ t: 'block', hp: 5 });
    expect(createWorld(r.level!).grid[18][2]).toMatchObject({ t: 'switch' });
    expect(parseLevel(j).level).toBeNull();
  });
});

describe('selections (REQ-007)', () => {
  it('moves, stops at the edges, and leaves nothing behind', () => {
    const d = newDraft();
    setTok(d, 'A', 10, 2, '3'); setTok(d, 'A', 10, 3, '◣');
    let sel = moveSel(d, 'A', inRect(d, 'A', 10, 2, 10, 3), 1, 1); // onto its own place
    expect([getTok(d, 'A', 10, 2), getTok(d, 'A', 11, 3), getTok(d, 'A', 11, 4)]).toEqual(['.', '3', '◣']);
    sel = moveSel(d, 'A', sel, -99, -99);
    expect(sel.cells).toEqual([[1, 0], [1, 1]]);
  });
  it('flips in place, with the pieces turned', () => {
    const d = newDraft();
    setTok(d, 'A', 10, 2, '◣'); setTok(d, 'A', 10, 3, '5'); setTok(d, 'A', 10, 4, 'Cne');
    flipSel(d, 'A', inRect(d, 'A', 10, 2, 10, 4));
    expect([2, 3, 4].map((c) => getTok(d, 'A', 10, c))).toEqual(['Cnw', '5', '◢']);
  });
  it('copies with objects, and the copy lands inside the board', () => {
    const d = newDraft();
    setTok(d, 'A', 10, 2, '3!1');
    addObj(d, 'birds', { row: 11, col: 2, dir: 'left', kind: 'crow' });
    const sel = inRect(d, 'A', 10, 2, 11, 3), clip = copySel(d, 'A', sel)!;
    expect(sel.objs).toHaveLength(1);
    const got = paste(d, 'A', clip, { r: 1, c: 99 });
    expect(got.cells).toEqual([[1, 14]]);
    expect(getTok(d, 'A', 1, 14)).toBe('3!1');
    expect(objsOf(d, 'birds')[1]).toEqual({ row: 2, col: 14, dir: 'left', kind: 'crow' });
    expect(besideSel(d, 'A', sel)).toEqual({ r: 11, c: 3 });
  });
});

describe('objects (REQ-008)', () => {
  it.each(OBJECTS.map((o) => [o.name, o] as const))('%s: placed anywhere open, it makes no problem, and every field keeps it legal', (_n, def) => {
    for (const row of [6, 10, 14]) for (const col of [0, 4, 7, 14]) {
      const make = () => { const d = base(); return { d, o: objsOf(d, addObj(d, def.list, def.create(row, col, '1')).list)[0] }; };
      const { d, o } = make();
      expect(texts(d), `${row},${col}`).toEqual([]);
      const ctx = { twoBoards: false, midnight: false, onCage: false };
      for (const f of visibleFields(def.fields(o), def.get(o), ctx)) {
        const values = f.options?.map((x) => x.value) ?? (f.type === 'number' ? [f.min!, f.max!] : f.type === 'switch' ? ['1'] : []);
        if (def.id === 'paddle' && f.key !== 'ch') continue; // its sweep depends on the room it has: next test
        for (const v of values) {
          const t = make();
          def.set(t.o, f.key, v);
          expect(texts(t.d), `${def.id} ${f.key}=${v} at ${row},${col}`).toEqual([]);
          expect(def.get(t.o)[f.key]).toEqual(v);
        }
      }
      expect(defOf(def.list, o).id).toBe(def.id);
    }
  });
  it('a paddle’s two directions stay a quarter turn apart', () => {
    const def = objById('paddle'), o = def.create(10, 7, '1');
    for (const from of ['up', 'right', 'down', 'left']) {
      def.set(o, 'from', from);
      const to = def.fields(o).find((f) => f.key === 'to')!.options!.map((x) => x.value);
      expect(to).toHaveLength(2);
      expect(to).toContain(o.to);
      for (const v of to) { def.set(o, 'to', v); const d = base(); addObj(d, 'paddles', { ...o }); expect(texts(d)).toEqual([]); }
    }
    expect(sweepOf(o).length).toBeGreaterThan(def.cells(o).length);
  });
  it('a wall’s path is given by the cells it covers, and follows its width', () => {
    const def = objById('slidingWall'), o: Obj = { row: 9, col: 5, len: 3, axis: 'h', range: [2, 10] };
    expect(def.get(o)).toMatchObject({ from: 2, to: 12, speed: 1 });
    def.set(o, 'len', 5);
    expect([o.range, def.get(o).to]).toEqual([[2, 8], 12]);
    def.set(o, 'to', 9);
    expect(o.range).toEqual([2, 5]);
    expect(pathOf(o)).toHaveLength(8);
    def.move(o, 0, 9);
    expect([o.col, o.range]).toEqual([10, [2, 10]]);
  });
  it('a small spider’s web holds at most two balls', () => {
    const def = objById('web'), o = { ...def.create(9, 5, '1'), balls: 6, type: 'large' };
    def.set(o, 'type', 'small');
    expect(o.balls).toBe(2);
    expect(def.fields(o).find((f) => f.key === 'balls')!.max).toBe(2);
  });
  it('flipping twice changes nothing', () => {
    for (const f of files) for (const [list, o] of ['walls', 'paddles', 'birds', 'spiders', 'webs'].flatMap((l) => (load(f)[l] ?? []).map((x: Obj) => [l, x]))) {
      const def = defOf(list, o), copy = structuredClone(o);
      def.flip(copy); def.flip(copy);
      expect(def.get(copy), f).toEqual(def.get(o));
      expect(def.cells(copy), f).toEqual(def.cells(o));
    }
  });
});

describe('links (REQ-003)', () => {
  it('lists say what is on each switch number', () => {
    const d = base();
    setTok(d, 'A', 17, 14, 'D@1&2'); setTok(d, 'A', 16, 3, '5!2');
    const o = switchOptions(d);
    expect(o[0].label).toBe('1 · 1 switch, 2 doors');
    expect(o[1].label).toBe('2 · 1 key block, 1 door');
    expect(o[2].label).toBe('3 · not used yet');
    expect(linksOf(d, { cell: { board: 'A', r: 18, c: 0 } })[0].uses.map((u) => u.name)).toEqual(['Door', 'Door']);
  });
  it('portals: which letters lack a partner, and the next free one', () => {
    const d = base();
    setTok(d, 'A', 10, 1, 'Pa');
    expect(pairOptions(d).map((o) => o.label)).toEqual(['A · one portal, needs a partner', 'B · new pair']);
    expect(nextPair(d, 'A')).toBe('a');
    setTok(d, 'A', 10, 9, 'Pa');
    expect(nextPair(d, 'A')).toBe('b');
  });
  it('madness: only types the level can have (REQ-009)', () => {
    const d = base();
    expect(madnessChoices(d, false)).not.toContain('moonlight');
    expect(madnessChoices(d, false)).toContain('mutual');
    expect(madnessChoices(d, true)).toContain('mutual');
    expect(madnessChoices(d, true)).not.toContain('myriad');
    d.rest.midnight = true;
    expect(madnessChoices(d, true)).toContain('moonlight');
    for (const k of madnessChoices(d, false)) { d.rest.madness = k; expect(texts(d)).toEqual([]); }
  });
});

describe('two boards (REQ-010)', () => {
  it('a tunnel painted on B is on both, in the file’s first board; erasing it on either clears both', () => {
    const d = base();
    addBoard(d);
    setTok(d, 'B', 12, 4, '5'); setTok(d, 'A', 12, 4, '7'); setTok(d, 'B', 12, 4, 'T');
    const j = toJson(d);
    expect([j.rows[7].split(' ')[4], j.back[7].split(' ')[4]]).toEqual(['T', '.']);
    expect([getTok(d, 'A', 12, 4), getTok(d, 'B', 12, 4)]).toEqual(['T', 'T']);
    expect(texts(d)).toEqual([]);
    setTok(d, 'B', 12, 4, '9');
    expect([getTok(d, 'A', 12, 4), getTok(d, 'B', 12, 4)]).toEqual(['.', '9']);
  });
  it('has any object on either board: a copy lands on the board it is pasted on, and removing board B removes what is on it', () => {
    const d = base();
    addBoard(d);
    setTok(d, 'B', 14, 7, '5');
    for (const def of OBJECTS) addObj(d, def.list, def.create(9, 5, '1'));
    const all = objsOf(d, 'webs').length, sel = inRect(d, 'A', 9, 5, 9, 5), clip = copySel(d, 'A', sel)!;
    expect(sel.objs.some((x) => x.list === 'webs')).toBe(true);
    const got = paste(d, 'B', clip);
    expect(got.objs.map((x) => [x.list, objsOf(d, x.list)[x.i].board])).toEqual(sel.objs.map((x) => [x.list, 'B']));
    expect(inRect(d, 'B', 9, 5, 9, 5).objs).toHaveLength(got.objs.length);
    removeBoard(d);
    expect(objsOf(d, 'webs')).toHaveLength(all);
    for (const l of LISTS) for (const o of objsOf(d, l)) expect('board' in o, l).toBe(false);
  });
  it('a spider, web, paddle, and wall painted on B play; removing B leaves a playable level', () => {
    const d = base();
    addBoard(d);
    setTok(d, 'B', 14, 7, '5'); setTok(d, 'B', 14, 1, 'S1');
    addObj(d, 'spiders', { atShot: 1, col: 3, board: 'B' }); addObj(d, 'webs', { row: 9, col: 5, board: 'B' });
    addObj(d, 'paddles', { row: 4, col: 5, len: 3, from: 'right', to: 'up', ch: '1', board: 'B' }); addObj(d, 'walls', { axis: 'h', row: 2, col: 5, len: 3, board: 'B' });
    d.rest.refillBack = '# . . . . . . . . . . . . . #';
    expect(texts(d)).toEqual([]);
    for (const f of files.filter((x) => load(x).back)) { const t = fromJson(load(f)); removeBoard(t); expect(texts(t).filter((x) => !/switch|Portal|clear/i.test(x)), f).toEqual([]); }
  });
});

describe('problems (REQ-011)', () => {
  const at = (d: Draft, r: number, c: number, tok: string) => { setTok(d, 'A', r, c, tok); return d; };
  it('are in plain words, and lead to their place', () => {
    expect(texts(newDraft())).toEqual(['There is nothing to clear yet. Add at least one breakable block.']);
    expect(problems(at(base(), 9, 9, 'D@3'))).toEqual([{ text: 'Nothing works switch 3. Add a switch or a key block with that number.', at: { cell: { board: 'A', r: 9, c: 9 } } }]);
    expect(problems(at(base(), 9, 9, 'S4'))[0]).toMatchObject({ text: expect.stringContaining('Switch 4 doesn’t work anything'), at: { cell: { r: 9, c: 9 } } });
    expect(problems(at(base(), 9, 9, 'Pc'))[0]).toMatchObject({ text: 'Portal C has no partner. Add another portal C.', at: { cell: { r: 9, c: 9 } } });
    expect(problems(at(at(at(base(), 9, 9, 'r5'), 9, 8, '5'), 10, 8, '5'))).toEqual([{ text: 'The rotating block at row 9, column 9 needs the cells above, below, left, and right of it free of blocks.', at: { cell: { board: 'A', r: 9, c: 9 } } }]);
    const d = at(base(), 9, 9, '5');
    addObj(d, 'walls', { axis: 'h', row: 9, col: 8, len: 3 });
    expect(problems(d)).toEqual([{ text: 'Sliding wall: it is on top of something at row 9, column 9.', at: { obj: { list: 'walls', i: 0 } } }]);
  });
  it('never show a token, an index, or a file’s field names', () => {
    const d = base();
    for (const [i, tok] of ['Pa', 'Pb@2', 'S7', 'D@8', 'r3', '4', 'zz'].entries()) setTok(d, 'A', 9, i, tok);
    addObj(d, 'paddles', { row: 2, col: 2, len: 5, from: 'right', to: 'down', ch: '1' });
    addObj(d, 'webs', { row: 9, col: 5, balls: 1 });
    d.rest.stars = { three: 9, two: 2 }; d.rest.madness = 'moonlight';
    const all = texts(d);
    expect(all.length).toBeGreaterThan(7);
    for (const t of all) expect(t).not.toMatch(/\[\d|@|S\d|P[a-z]\b|rows|lowestRow|token|"/);
  });
});

describe('undo (REQ-012)', () => {
  it('goes back and forth exactly, and joins one drag into one step', () => {
    let d = base();
    const h = new History(), states = [JSON.stringify(d)];
    h.before(d, 'drag1'); setTok(d, 'A', 9, 1, '5'); h.before(d, 'drag1'); setTok(d, 'A', 9, 2, '5'); states.push(JSON.stringify(d));
    h.seal(); h.before(d, 'drag1'); d.rest.name = 'New'; states.push(JSON.stringify(d));
    d = h.undo(d)!; expect(JSON.stringify(d)).toBe(states[1]);
    d = h.undo(d)!; expect(JSON.stringify(d)).toBe(states[0]);
    expect(h.undo(d)).toBeNull();
    d = h.redo(d)!; d = h.redo(d)!; expect(JSON.stringify(d)).toBe(states[2]);
    h.before(d); expect(h.canRedo).toBe(false);
  });
  it('an edit that changes nothing is no step, and keeps what can be redone', () => {
    let d = base();
    const h = new History();
    h.before(d); setTok(d, 'A', 9, 1, '5'); h.settle(d);
    d = h.undo(d)!;
    h.before(d, 'x'); h.settle(d);
    expect([h.canUndo, h.canRedo]).toEqual([false, true]);
    // The rest of the same drag still counts.
    h.before(d, 'x'); setTok(d, 'A', 9, 2, '5'); h.settle(d);
    expect([h.canUndo, h.canRedo]).toEqual([true, false]);
  });
});

it('a new draft with one block plays', () => { const d = newDraft(); setTok(d, 'A', 12, 7, '5'); expect(loadLevel(toJson(d)).name).toBe('Untitled'); });
