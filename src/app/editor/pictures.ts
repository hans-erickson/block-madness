// Pictures of pieces and objects, cut from the game's own drawing (DES-008 of block-madness/level-editor), so the palette and
// the inspector show what the board shows.
import { readLevel } from '../../sim/level';
import { CELL, cellX, cellY } from '../../sim/types';
import { createWorld } from '../../sim/world';
import { Renderer } from '../render/renderer';
import { el } from '../ui/screens';
import { objById } from './objects';

export const STILL = { preview: null, aiming: false, cancel: false, aimingMutual: false, mutualHeld: false, showFps: null };
const ROW = 10, COL = 7;
let stage: { canvas: HTMLCanvasElement; r: Renderer } | null = null;
const cache = new Map<string, HTMLCanvasElement>();

function draw(key: string, tok: string, more: Record<string, unknown>, box: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const had = cache.get(key);
  if (had) return had;
  if (!stage) {
    const canvas = el('canvas'), box = el('div', { 'aria-hidden': 'true', style: 'position:fixed;left:-9999px;top:0;width:1080px;height:1584px;visibility:hidden' }, canvas);
    document.body.append(box);
    stage = { canvas, r: new Renderer(canvas) };
    stage.r.resize();
  }
  const row = Array.from({ length: 15 }, (_, c) => (c === COL ? tok : '.')).join(' ');
  const { level } = readLevel({ id: 0, name: '', seed: 1, volley: 9, stars: { three: 1, two: 1 }, lowestRow: ROW, rows: [row], ...more });
  const out = el('canvas'), k = stage.canvas.width / 720, side = Math.max(box.w, box.h);
  out.width = Math.round(side * k); out.height = Math.round(side * k);
  if (level) {
    const w = createWorld(level);
    stage.r.setLevel(w);
    stage.r.draw(w, STILL, 1); // a whole second: turning pieces are shown where they point
    out.getContext('2d')!.drawImage(stage.canvas, box.x * k, box.y * k, box.w * k, box.h * k, ((side - box.w) / 2) * k, ((side - box.h) / 2) * k, box.w * k, box.h * k);
  }
  cache.set(key, out);
  return out;
}
/** One cell as the game draws it. Shared: draw from it, or use `picture` for a copy to put on the page. */
export const pieceImage = (tok: string): HTMLCanvasElement => draw(tok, tok, {}, { x: cellX(COL), y: cellY(ROW), w: CELL, h: CELL });

function objImage(id: string): HTMLCanvasElement {
  const def = objById(id), at = (r: number, c: number, w: number, h: number) => ({ x: cellX(c), y: cellY(r), w: w * CELL, h: h * CELL });
  const o = id === 'paddle' ? { row: ROW, col: COL, len: 2, from: 'right', to: 'down', ch: '1' } : def.create(ROW, COL, '1', null);
  if (id === 'spider') return draw(id, '.', { spiders: [o] }, { x: cellX(COL) - 4, y: 0, w: CELL + 8, h: CELL + 8 });
  if (id === 'paddle') return draw(id, 'S1', { paddles: [{ ...o, row: ROW - 2 }] }, at(ROW - 2, COL, 2, 2));
  if (def.list === 'walls') return draw(id, '.', { walls: [o] }, at(ROW, COL - 1, 3, 1));
  return draw(id, '.', { [def.list]: [o] }, at(ROW, COL, 1, 1));
}
/** A copy for the page: a canvas can be in one place only. */
export function picture(what: { tok: string } | { obj: string }, size: number): HTMLCanvasElement {
  const src = 'tok' in what ? pieceImage(what.tok) : objImage(what.obj), c = el('canvas', { class: 'ed-pic', 'aria-hidden': 'true' });
  c.width = src.width; c.height = src.height;
  c.style.width = c.style.height = `${size}px`;
  c.getContext('2d')!.drawImage(src, 0, 0);
  return c;
}
