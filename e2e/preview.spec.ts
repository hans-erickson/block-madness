// Concept preview levels (REQ-064): `./run.sh preview` shows only the preview set, all unlocked.
import { expect, test, type Page } from '@playwright/test';

test('preview mode lists only the concept levels, all unlocked, and plays them', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('set-tag')).toHaveText(/concept preview/i);
  await page.getByTestId('play').click();
  const grid = page.getByTestId('levels-scroll');
  await expect(grid.locator("button")).toHaveCount(14);
  for (const n of [5, 7, 8, 9, 10, 11, 12, 22, 45]) await expect(page.getByTestId(`level-${n}`)).toBeEnabled();
  await expect(page.getByTestId('level-5')).toHaveText(/^5/); // numbers stay when levels are deleted
  await page.getByTestId('level-10').click();
  await expect(page.locator('.hud')).toContainText('10. Both Sides');
});

test('steel and moving walls are drawn from pictures, not clipped and shaded afresh in every frame (REQ-038)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('play').click();
  await page.getByTestId('level-56').click(); // Moving Day: two elevators and some 35 steel blocks
  await expect(page.locator('.hud')).toContainText('56. Moving Day');
  await page.waitForTimeout(300);
  const n = await page.evaluate(async () => {
    const P = CanvasRenderingContext2D.prototype, seen = { clip: 0, grad: 0, pics: 0, from: [] as unknown[] }, { clip, createLinearGradient: grad, drawImage: pic } = P;
    P.clip = function (this: CanvasRenderingContext2D, ...a: unknown[]) { seen.clip++; return (clip as (...a: unknown[]) => void).apply(this, a); } as typeof clip;
    P.createLinearGradient = function (...a) { seen.grad++; return grad.apply(this, a); };
    P.drawImage = function (this: CanvasRenderingContext2D, ...a: unknown[]) { seen.pics++; if (!seen.from.includes(a[0])) seen.from.push(a[0]); return (pic as (...a: unknown[]) => void).apply(this, a); } as typeof pic;
    await new Promise<void>((done) => { let k = 0; const f = () => (++k < 10 ? requestAnimationFrame(f) : done()); requestAnimationFrame(f); });
    Object.assign(P, { clip, createLinearGradient: grad, drawImage: pic });
    return { ...seen, from: seen.from.map(() => 1) };
  });
  expect(n.pics).toBeGreaterThan(200);
  expect(n.from.length).toBeLessThan(5); // packed on a few pages, not a canvas each

  expect(n.clip + n.grad).toBeLessThan(40); // it was 80 a frame; a picture's first drawing may fall in these frames
});

/** Catch the performance reports on their way out, so that the tests save none. */
async function catchReports(page: Page): Promise<Record<string, any>[]> {
  const got: Record<string, any>[] = [];
  await page.route('**/__perf', async (route) => {
    if (route.request().method() === 'POST') { got.push(route.request().postDataJSON()); await route.fulfill({ json: { name: 'x.json' } }); }
    else await route.continue(); // the code's version comes from the server itself
  });
  return got;
}

test('each shot sends its frame times to the dev server (REQ-150)', async ({ page }) => {
  const got = await catchReports(page);
  await page.goto('/?perf&device=Test%20Tablet&level=10');
  await expect(page.locator('.hud')).toContainText('10. Both Sides');
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 20, box.y + box.height * 0.6);
  await page.mouse.down(); await page.mouse.up();
  await expect.poll(() => got.length, { timeout: 25_000 }).toBe(1);
  const r = got[0];
  expect(r).toMatchObject({ format: 'block-madness-perf', levelNo: 10, levelName: 'Both Sides', shot: 1, ended: true, device: { name: 'Test Tablet' }, scene: { boards: expect.any(Number) } });
  expect(r.code).toMatch(/^[0-9a-f]{7}\+?$/);
  expect(r.frames).toBeGreaterThan(30);
  expect(r.fps).toBeGreaterThan(5);
  expect(r.script.mean).toBeGreaterThanOrEqual(r.draw.mean);
  expect(await page.evaluate(async () => (await fetch('/__perf', { method: 'PUT' })).status)).toBe(405);
});

test('the benchmark measures its scenes, shows them, and sends them (REQ-151)', async ({ page }) => {
  const got = await catchReports(page);
  await page.goto('/?bench=quick');
  const out = page.getByTestId('bench');
  await expect(out).toHaveAttribute('data-done', '1', { timeout: 28_000 });
  await expect(out).toContainText('Steel: 119');
  await expect(out).toContainText('Saved: snapshots/perf/x.json');
  expect(got).toHaveLength(1);
  const [plain, steel] = got[0].scenes;
  expect(Object.keys(plain.cost)).toEqual(['now', 'separate']);
  expect(Object.keys(steel.cost)).toEqual(['now', 'separate']);
  expect(steel.cost.now.ms).toBeGreaterThan(0);
  expect(steel.play.sim.mean + steel.play.effects + steel.play.draw.mean).toBeCloseTo(steel.play.script.mean, 1);
  expect(Object.keys(steel.plays)).toEqual(['now', 'separate']);
});
