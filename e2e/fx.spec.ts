import { readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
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

test('the list opens on a button or L, filters by name, and jumps to the chosen entry (REQ-053)', async ({ page }) => {
  await page.goto('/');
  const label = page.getByTestId('fx-label');
  const panel = page.getByTestId('fx-list-panel');
  await expect(panel).toBeHidden();
  await expect(page.getByTestId('fx-list')).toHaveAttribute('title', 'All effects (L)');
  await page.getByTestId('fx-list').click();
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('fx-item-1')).toHaveAttribute('aria-current', 'true');
  // Filtering keeps only matching cards; Enter plays the first.
  await page.getByTestId('fx-filter').fill('tornado');
  const shown = panel.locator('.fx-card:visible');
  expect(await shown.count()).toBeGreaterThanOrEqual(3);
  for (const t of await shown.allTextContents()) expect(t.toLowerCase()).toContain('tornado');
  await page.keyboard.press('Enter');
  await expect(panel).toBeHidden();
  await expect(label).toHaveText(/ · .*tornado/i);
  // L opens it again, Escape closes it; a click on a card jumps there.
  await page.keyboard.press('l');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.keyboard.press('l');
  await page.getByTestId('fx-filter').fill('');
  await page.getByTestId('fx-item-6').click();
  await expect(label).toHaveText(/^6 \/ \d+ · /);
  // Thumbnails are drawn in the background.
  await page.keyboard.press('l');
  await expect(page.getByTestId('fx-item-1').locator('img')).toHaveAttribute('src', /^data:image\/png/);
});

// Play-test notes in the viewer (REQ-080): a text file naming the entry and moment, and no snapshot.
const snapFiles = () => { try { return new Set(readdirSync('snapshots')); } catch { return new Set<string>(); } };
const newFiles = (before: Set<string>) => [...snapFiles()].filter((f) => !before.has(f));

test('N opens a note box that holds playback; the viewer keys type into it; Done saves a text file (REQ-080)', async ({ page }) => {
  await page.goto('/');
  const label = page.getByTestId('fx-label');
  await expect(label).toHaveText(/^1 \/ /);
  await page.keyboard.press('ArrowRight');
  await expect(label).toHaveText(/^2 \/ \d+ · Block hit$/);
  await expect(page.getByTestId('fx-note')).toHaveAttribute('title', 'Write a note (N)');
  await page.waitForTimeout(200);
  const before = snapFiles();
  await page.keyboard.press('n');
  const text = page.getByTestId('note-text');
  await expect(text).toBeFocused();
  await page.keyboard.type('spark looks flat; play it slower');
  await expect(text).toHaveValue('spark looks flat; play it slower');
  await expect(label).toHaveText(/^2 \/ /); // typed l, p, and n stayed in the box
  await expect(page.getByTestId('fx-list-panel')).toBeHidden();
  await page.getByTestId('note-done').click();
  await expect(page.getByTestId('fx-toast')).toHaveText(/^Note saved: snapshots\/\d{8}-\d{6}-fx-hit\.txt$/);
  await expect(text).toHaveCount(0);
  const files = newFiles(before);
  try {
    expect(files).toHaveLength(1);
    expect(readFileSync(join('snapshots', files[0]), 'utf8')).toMatch(
      /^Effects viewer 2 \/ \d+: Block hit \(hit\)\nAt \d+\.\d\d s of 1\.2 s, speed ×1\nWritten .+\n\nspark looks flat; play it slower\n$/);
  } finally {
    for (const f of files) unlinkSync(join('snapshots', f));
  }
});

test('the note button opens the box; Escape discards the note (REQ-080)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('fx-label')).toHaveText(/^1 \/ /);
  await page.waitForTimeout(200);
  const before = snapFiles();
  await page.getByTestId('fx-note').click();
  await page.getByTestId('note-text').fill('never mind');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('note-text')).toHaveCount(0);
  await page.keyboard.press('ArrowRight'); // the viewer keys work again
  await expect(page.getByTestId('fx-label')).toHaveText(/^2 \/ /);
  await page.waitForTimeout(300);
  expect(newFiles(before)).toEqual([]);
});
