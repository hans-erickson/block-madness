import { expect, test } from '@playwright/test';

test('the effects viewer steps through effects with icon buttons and keys (REQ-053)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  const label = page.getByTestId('fx-label');
  await expect(label).toHaveText(/^1 \/ \d+ · Launch$/);
  await expect(page.getByTestId('fx-prev')).toHaveAttribute('title', 'Previous effect');
  await expect(page.getByTestId('fx-replay')).toHaveAttribute('title', 'Replay effect');
  await expect(page.getByTestId('fx-next')).toHaveAttribute('title', 'Next effect');
  await page.getByTestId('fx-next').click();
  await expect(label).toHaveText(/^2 \/ \d+ · Block hit$/);
  await page.getByTestId('fx-replay').click();
  await expect(label).toHaveText(/^2 \/ /);
  await page.getByTestId('fx-prev').click();
  await expect(label).toHaveText(/^1 \/ /);
  // Speed slider: ×1 at the right, ×0.125 at the left; the arrow keys step it.
  const speed = page.getByTestId('fx-speed');
  await expect(speed).toHaveAttribute('title', 'Playback speed');
  await expect(page.getByTestId('fx-speed-text')).toHaveText('×1');
  await speed.fill('-3');
  await expect(page.getByTestId('fx-speed-text')).toHaveText('×0.125');
  await page.keyboard.press('ArrowUp');
  await expect(page.getByTestId('fx-speed-text')).toHaveText('×0.177');
  await speed.fill('0');
  await expect(page.getByTestId('fx-speed-text')).toHaveText('×1');
  await speed.blur(); // the arrow keys move between entries again
  // Ball paths: off by default; the button toggles them and its tooltip follows.
  const paths = page.getByTestId('fx-paths');
  await expect(paths).toHaveAttribute('aria-pressed', 'false');
  await expect(paths).toHaveAttribute('title', 'Show ball paths');
  await paths.click();
  await expect(paths).toHaveAttribute('aria-pressed', 'true');
  await expect(paths).toHaveAttribute('title', 'Hide ball paths');
  await paths.click();
  await expect(paths).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('ArrowLeft'); // wraps to the last entry
  const total = Number((await label.textContent())!.match(/\/ (\d+)/)![1]);
  await expect(label).toHaveText(new RegExp(`^${total} / ${total} · `));
  // Every entry stages and plays without errors.
  for (let i = 0; i < total; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(60); }
  expect(errors).toEqual([]);
});

test('the normal game has no effects viewer', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/');
  await expect(page.getByTestId('play')).toBeVisible();
  await expect(page.getByTestId('fx-label')).toHaveCount(0);
});
