import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

test('the level editor paints a level, plays it, comes back to it, and saves it as a draft (REQ-136)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.selectOption('[data-testid=ed-load]', 'new');
  await page.fill('[data-testid=ed-name]', 'E2E sketch');
  await page.fill('[data-testid=ed-hp]', '7');
  await page.locator('.ed-swatch[data-token="7"]').click();
  await expect(page.getByTestId('ed-current')).toHaveText('7');
  // Drag across a row paints every cell on the way.
  const a = (await page.locator('[data-r="2"][data-c="3"]').boundingBox())!, b = (await page.locator('[data-r="2"][data-c="11"]').boundingBox())!;
  await page.mouse.move(a.x + 5, a.y + 5); await page.mouse.down(); await page.mouse.move(b.x + 5, b.y + 5, { steps: 12 }); await page.mouse.up();
  for (let c = 3; c <= 11; c++) await expect(page.locator(`[data-r="2"][data-c="${c}"]`)).toHaveText('7');
  // A token typed by hand, and right-click to erase.
  await page.fill('[data-testid=ed-custom]', 'Cn/e');
  await page.click('[data-testid=ed-use]');
  await page.locator('[data-r="5"][data-c="7"]').click();
  await expect(page.locator('[data-r="5"][data-c="7"]')).toHaveText('Cn/e');
  await page.locator('[data-r="2"][data-c="3"]').click({ button: 'right' });
  await expect(page.locator('[data-r="2"][data-c="3"]')).toHaveText('');
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-r="2"][data-c="3"]')).toHaveText('7');
  await expect(page.getByTestId('ed-errors')).toHaveText('Ready to play.');
  // Play, then back: the draft is still there.
  await page.click('[data-testid=ed-play]');
  await expect(page.locator('.hud')).toContainText('E2E sketch');
  await page.click('[data-testid=ed-back]');
  await expect(page.getByTestId('ed-name')).toHaveValue('E2E sketch');
  await expect(page.locator('[data-r="5"][data-c="7"]')).toHaveText('Cn/e');
  // Save writes snapshots/levels/<time>-e2e-sketch.json (removed again here).
  await page.fill('[data-testid=ed-note]', 'from the editor test');
  await page.click('[data-testid=ed-save]');
  await expect(page.getByTestId('ed-toast')).toContainText('Saved snapshots/levels/');
  const name = (await page.getByTestId('ed-toast').innerText()).match(/levels\/(\S+\.json)/)![1];
  const file = join(process.cwd(), 'snapshots', 'levels', name);
  expect(existsSync(file)).toBe(true);
  unlinkSync(file);
  unlinkSync(file.replace(/\.json$/, '.txt'));
  expect(errors).toEqual([]);
});

test('the editor lists problems, and a level with them can\'t be played (REQ-136)', async ({ page }) => {
  await page.goto('/');
  await page.selectOption('[data-testid=ed-load]', 'new');
  await expect(page.getByTestId('ed-errors')).toContainText('breakable');
  await page.click('[data-testid=ed-play]');
  await expect(page.getByTestId('ed-toast')).toContainText('Fix the problems');
});
