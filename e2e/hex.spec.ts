// Hex Madness (block-madness/hex-madness REQ-007): `./run.sh hex` shows only the hex levels, and they play with mouse and touch.
import { expect, test, type Page } from '@playwright/test';

const open = async (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByTestId('set-tag')).toHaveText(/hex madness/i);
  await page.getByTestId('play').click();
  await expect(page.getByTestId('levels-scroll').locator('button')).toHaveCount(1);
  await page.getByTestId('level-1').click();
  await expect(page.locator('.hud')).toContainText("1. The Queen's Cell");
  return errors;
};
const phase = (page: Page) => page.evaluate(() => (window as unknown as { __game: { world: { phase: string; shot: number } } }).__game.world.phase);
/** All HP on the board. */
const health = (page: Page) => page.evaluate(() => (window as unknown as { __game: { world: { grid: ({ t: string; hp: number } | null)[][] } } }).__game.world.grid.flat().reduce((n, c) => n + (c?.t === 'block' ? c.hp : 0), 0));

// Straight up into the wax block at the bottom: its steel neighbors would just send the balls back.
test('a shot with the mouse damages blocks', async ({ page }) => {
  const errors = await open(page);
  const box = (await page.locator('canvas').first().boundingBox())!, before = await health(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 4 });
  await page.mouse.up();
  expect(await phase(page)).toBe('flying');
  await expect.poll(() => health(page), { timeout: 15_000 }).toBeLessThan(before);
  expect(errors).toEqual([]);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('a shot with a finger fires', async ({ page }) => {
    const errors = await open(page);
    const box = (await page.locator('canvas').first().boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const at = (fx: number, fy: number) => [{ x: box.x + box.width * fx, y: box.y + box.height * fy }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0.5, 0.8) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(0.6, 0.5) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => phase(page)).toBe('flying');
    expect(errors).toEqual([]);
  });
});
