import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pictures, type Pic } from '../../src/app/render/pictures';

describe('pictures drawn once (REQ-038)', () => {
  beforeEach(() => { vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0 }) }); });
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
  it('forgets everything when cleared, and frees its pages', () => {
    const p = new Pictures(), a = p.add('a', 50, 50);
    expect(p.get('a')).toBe(a);
    p.clear();
    expect(p.get('a')).toBeUndefined();
    expect(a.page.canvas.width).toBe(0);
  });
  it('can keep a canvas for each picture, to compare', () => {
    const p = new Pictures();
    p.separate = true;
    const a = p.add('a', 50, 40), b = p.add('b', 50, 40);
    expect(a.page).not.toBe(b.page);
    expect([a.page.canvas.width, a.page.canvas.height]).toEqual([50, 40]);
  });
});
