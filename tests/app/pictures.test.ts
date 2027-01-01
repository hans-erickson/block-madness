import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pictures, type Pic } from '../../src/app/render/pictures';

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('pictures drawn once (REQ-038)', () => {
  let made: { close: ReturnType<typeof vi.fn> }[];
  beforeEach(() => {
    made = [];
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0 }) });
    vi.stubGlobal('createImageBitmap', async () => { const b = { close: vi.fn() }; made.push(b); return b; });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('packs pictures of all sizes without overlap and inside their pages', () => {
    const p = new Pictures(), all: Pic[] = [];
    for (let i = 0; i < 120; i++) all.push(p.add(`k${i}`, 40 + ((i * 97) % 460), 30 + ((i * 61) % 400)));
    const pages = [...new Set(all.map((a) => a.page))], area = all.reduce((n, a) => n + a.w * a.h, 0);
    expect(pages.reduce((n, g) => n + g.canvas.width * g.canvas.height, 0)).toBeLessThan(area * 2); // little wasted: a browser holds whole pages
    for (const [i, a] of all.entries()) {
      expect(a.x + a.w <= a.page.canvas.width && a.y + a.h <= a.page.canvas.height).toBe(true);
      for (const b of all.slice(i + 1)) if (a.page === b.page) expect(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y, 'overlap').toBe(true);
    }
  });
  it('gives a picture wider than a page one of its own', () => {
    const a = new Pictures().add('wide', 3000, 90);
    expect(a.page.canvas.width).toBe(3000);
  });
  it('turns a page into one bitmap after the last picture, and goes back to the canvas when one is added', async () => {
    const p = new Pictures(), a = p.add('a', 50, 50);
    p.add('b', 50, 50);
    expect(a.page.image).toBe(a.page.canvas);
    await settle();
    expect(made).toHaveLength(1);
    expect(a.page.image).toBe(made[0]);
    p.add('c', 50, 50);
    expect(a.page.image).toBe(a.page.canvas); // the bitmap lacks the new one
    expect(made[0].close).toHaveBeenCalled();
    await settle();
    expect(a.page.image).toBe(made[1]);
  });
  it('drops a bitmap that comes after everything was cleared', async () => {
    const p = new Pictures(), a = p.add('a', 50, 50);
    await Promise.resolve();
    p.clear();
    await settle();
    expect(p.get('a')).toBeUndefined();
    expect(a.page.image).toBe(a.page.canvas);
  });
  it('can keep a canvas for each picture, to compare', async () => {
    const p = new Pictures();
    p.packing = 'separate';
    const a = p.add('a', 50, 40), b = p.add('b', 50, 40);
    await settle();
    expect(a.page).not.toBe(b.page);
    expect([a.page.canvas.width, a.page.canvas.height, made.length]).toEqual([50, 40, 0]);
  });
});
