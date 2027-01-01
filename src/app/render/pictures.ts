// Pictures drawn once and then copied (DES-013, REQ-038), packed together on a few large pages. A page is handed to the
// browser as an image bitmap: a canvas might change at any time, so a browser may load it into the graphics chip again in
// every frame, once for each canvas that is used.

/** A picture's place on its page, in pixels. */
export interface Pic { page: Page; x: number; y: number; w: number; h: number }

export interface Page {
  canvas: HTMLCanvasElement;
  /** What to copy from: the page's bitmap once it is ready, its canvas until then. */
  image: HTMLCanvasElement | ImageBitmap;
  /** Pictures on it so far, so that a bitmap made before the last one isn't used. */
  count: number;
  /** The row being filled: its top, its height, and where the next picture goes. */
  top: number;
  high: number;
  next: number;
}

/** `bitmaps`: pages turned into bitmaps. `pages`: the same pages, left as canvases. `separate`: a canvas for each picture. The last two are for the benchmark to compare (REQ-151). */
export type Packing = 'bitmaps' | 'pages' | 'separate';

/** A page's width and height. Not larger: a browser holds every page a frame copies from, and past some 30 MB Chrome stopped to draw at once, 10 ms a frame. */
const SIZE = 1024;
/** Empty pixels around each picture, so that smoothing never picks up a neighbor. */
const GAP = 2;

export class Pictures {
  packing: Packing = 'bitmaps';
  private known = new Map<string, Pic>();
  private pages: Page[] = [];

  get(key: string): Pic | undefined { return this.known.get(key); }

  clear(): void {
    for (const p of this.pages) { p.count = -1; if (p.image !== p.canvas) (p.image as ImageBitmap).close(); p.canvas.width = p.canvas.height = 0; } // gives the memory back at once
    this.known.clear();
    this.pages = [];
  }

  /** Room for a new picture of w × h pixels under `key`; the caller paints it on the page's canvas at once. */
  add(key: string, w: number, h: number): Pic {
    const page = this.room(w, h), pic = { page, x: page.next, y: page.top, w, h };
    page.next += w + GAP;
    page.high = Math.max(page.high, h);
    page.count++;
    if (page.image !== page.canvas) { (page.image as ImageBitmap).close(); page.image = page.canvas; }
    this.known.set(key, pic);
    if (this.packing === 'bitmaps' && typeof createImageBitmap === 'function') this.convert(page, page.count);
    return pic;
  }

  /** Turn the page into a bitmap once nothing has been added for a moment. */
  private convert(page: Page, count: number): void {
    void Promise.resolve().then(async () => {
      if (page.count !== count) return; // more came in the same go: the last one converts
      const b = await createImageBitmap(page.canvas);
      if (page.count === count) page.image = b; else b.close();
    }).catch(() => { /* it stays a canvas */ });
  }

  private room(w: number, h: number): Page {
    if (this.packing !== 'separate') for (const p of this.pages) {
      if (p.next + w <= p.canvas.width && p.top + Math.max(h, p.high) <= p.canvas.height) return p;
      const top = p.top + p.high + GAP; // the next row
      if (w <= p.canvas.width && top + h <= p.canvas.height) { p.top = top; p.high = 0; p.next = 0; return p; }
    }
    const canvas = document.createElement('canvas'), own = this.packing === 'separate';
    canvas.width = own ? w : Math.max(SIZE, w); canvas.height = own ? h : Math.max(SIZE, h);
    const p: Page = { canvas, image: canvas, count: 0, top: 0, high: 0, next: 0 };
    this.pages.push(p);
    return p;
  }
}
