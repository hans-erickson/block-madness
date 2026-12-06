// The chapters campaign (REQ-072, REQ-075): `./run.sh campaign` shows chapters, gem markers, and the roguelike lock.
import { expect, test } from '@playwright/test';

test('lists the built chapters with gem markers and a locked roguelike', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('set-tag')).toHaveText(/new campaign/i);
  await page.getByTestId('play').click();
  const scroll = page.getByTestId('levels-scroll');
  await expect(scroll.locator('h3').first()).toHaveText('1 · Basics');
  await expect(scroll.locator('h3').nth(1)).toHaveText('2 · Routing');
  await expect(page.getByTestId('gem-count')).toHaveText(/Gems 0\/10/);
  await expect(page.getByTestId('gem-10')).toHaveText('◇');
  await expect(page.getByTestId('roguelike')).toBeDisabled();
  await expect(page.getByTestId('roguelike')).toContainText('needs 10 more gems');
});

test('nine gems keep the lock; ten open it; a collected gem shows filled', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__game);
  const ids: string[] = await page.evaluate(() => (window as any).__game.levels.map((l: { id: string }) => l.id));
  const seed = (n: number) => page.evaluate((list) => {
    localStorage.setItem('block-madness.campaign.v1', JSON.stringify({ best: {}, gems: Object.fromEntries(list.map((i) => [i, true])), muted: true }));
  }, ids.slice(9, 9 + n));
  await seed(9);
  await page.reload();
  await page.getByTestId('play').click();
  await expect(page.getByTestId('gem-count')).toHaveText(/Gems 9\/10/);
  await expect(page.getByTestId('roguelike')).toContainText('needs 1 more gem');
  await expect(page.getByTestId('gem-10')).toHaveText('◆');
  await seed(10);
  await page.reload();
  await page.getByTestId('play').click();
  await page.getByTestId('roguelike').click();
  await expect(page.getByTestId('coming-soon')).toBeVisible();
});
