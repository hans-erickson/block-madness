// Pictures drawn once and then copied (DES-013, REQ-038), packed together on a few pages. Firefox on a tablet pays in every
// frame for each canvas it copies from: with one for every picture, a level full of steel ran at 24 frames a second, not 60.
// Image bitmaps instead of canvases gained nothing there, and made Chrome slower when it drew a lot (CHG-225).

/** A picture's place on its page, in pixels. */
export interface Pic { page: Page; x: number; y: number; w: number; h: number }

export interface Page {
  canvas: HTMLCanvasElement;
  /** The row being filled: its top, its height, and where the next picture goes. */
  top: number;
  high: number;
  next: number;
}

/** A page's width and height. Not larger: a browser holds every page a frame copies from, and past some 30 MB Chrome stopped to draw at once, 10 ms a frame. */
const SIZE = 1024;
/** Empty pixels around each picture, so that smoothing never picks up a neighbor. */
const GAP = 2;

export class Pictures {
  /** A canvas for each picture: only for the benchmark to compare (REQ-151). */
  separate = false;
  private known = new Map<string, Pic>();
  private pages: Page[] = [];

  get(key: string): Pic | undefined { return this.known.get(key); }

  clear(): void {
    for (const p of this.pages) { p.canvas.width = p.canvas.height = 0; } // gives the memory back at once
    this.known.clear();
    this.pages = [];
  }

  /** Room for a new picture of w × h pixels under `key`; the caller paints it on the page's canvas at once. */
  add(key: string, w: number, h: number): Pic {
    const page = this.room(w, h), pic = { page, x: page.next, y: page.top, w, h };
    page.next += w + GAP;
    page.high = Math.max(page.high, h);
    this.known.set(key, pic);
    return pic;
  }

  private room(w: number, h: number): Page {
    if (!this.separate) for (const p of this.pages) {
      if (p.next + w <= p.canvas.width && p.top + Math.max(h, p.high) <= p.canvas.height) return p;
      const top = p.top + p.high + GAP; // the next row
      if (w <= p.canvas.width && top + h <= p.canvas.height) { p.top = top; p.high = 0; p.next = 0; return p; }
    }
    const canvas = document.createElement('canvas'), own = this.separate;
    canvas.width = own ? w : Math.max(SIZE, w); canvas.height = own ? h : Math.max(SIZE, h);
    const p: Page = { canvas, top: 0, high: 0, next: 0 };
    this.pages.push(p);
    return p;
  }
}
