// The level editor page (block-madness/level-editor), from `./run.sh edit`.
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/** The page point in the middle of a cell of the board. The board canvas is 756 game units wide: 36 for the row numbers. */
async function at(page: Page, r: number, c: number): Promise<[number, number]> {
  const b = (await page.getByTestId('board').boundingBox())!, k = b.width / 756;
  return [b.x + (36 + (c + 0.5) * 48) * k, b.y + (70 + (19 - r + 0.5) * 48) * k];
}
const click = async (page: Page, r: number, c: number, o: { button?: 'right' } = {}) => page.mouse.click(...(await at(page, r, c)), o);
async function drag(page: Page, a: [number, number], b: [number, number], steps = 2) {
  await page.mouse.move(...(await at(page, ...a))); await page.mouse.down(); await page.mouse.move(...(await at(page, ...b)), { steps }); await page.mouse.up();
}
/** The level as the editor keeps it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const level = (page: Page): Promise<any> => page.evaluate(() => JSON.parse(localStorage.getItem('block-madness.editor.draft')!));
async function tok(page: Page, r: number, c: number, board: 'rows' | 'back' = 'rows'): Promise<string> {
  const j = await level(page), rows: string[] = j[board];
  return rows[j.lowestRow + rows.length - 1 - r]?.split(' ')[c] ?? '.';
}
async function open(page: Page, text: string) {
  await page.getByTestId('open').click();
  await page.getByTestId('open-find').fill(text);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('open-dialog')).toHaveCount(0);
}
const subject = (page: Page) => page.getByTestId('subject');
const fieldLabels = (page: Page) => page.getByTestId('inspector').locator('.ed-fields .ed-label').allInnerTexts();

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.getByTestId('new').click();
});
test.afterEach(() => { expect(errors).toEqual([]); });

test('the inspector has only the fields of the thing being edited, and none asks for a token (REQ-001, REQ-002)', async ({ page }) => {
  await page.getByTestId('add-steel').click();
  await expect(subject(page)).toHaveText('Steel');
  expect(await fieldLabels(page)).toEqual([]);
  await page.getByTestId('add-well').click();
  expect(await fieldLabels(page)).toEqual(['Worked by switch']);
  await page.getByTestId('f-ch').selectOption('2');
  expect(await fieldLabels(page)).toEqual(['Worked by switch', 'At the start']);
  await page.getByTestId('add-slidingWall').click();
  await click(page, 10, 7);
  await expect(subject(page)).toHaveText('Sliding wall');
  await page.getByTestId('f-ch').selectOption('1');
  await expect(page.getByTestId('f-fast')).toHaveCount(0);
  await page.getByTestId('f-effect').getByText('Changes its speed').click();
  await expect(page.getByTestId('f-fast')).toBeVisible();
  // Text fields are only for names, notes, reasons, and searching.
  await page.keyboard.press('Escape');
  for (const x of await page.locator('input[type=text], input:not([type])').all()) expect(['f-name', 'f-handStars']).toContain(await x.getAttribute('data-testid'));
});

test('painting, filling, mirroring, erasing, and picking up (REQ-006, REQ-012)', async ({ page }) => {
  await page.getByTestId('add-block').click();
  await page.getByTestId('f-hp').fill('7');
  await drag(page, [14, 1], [14, 6], 1); // a fast drag misses no cell
  for (let c = 1; c <= 6; c++) expect(await tok(page, 14, c)).toBe('7');
  await page.getByTestId('undo').click(); // one drag, one step
  expect(await tok(page, 14, 1)).toBe('.');
  await page.getByTestId('redo').click();
  expect(await tok(page, 14, 6)).toBe('7');
  await click(page, 14, 3, { button: 'right' });
  expect(await tok(page, 14, 3)).toBe('.');
  await page.keyboard.down('Shift'); await drag(page, [12, 2], [10, 4]); await page.keyboard.up('Shift');
  expect((await level(page)).rows.join(' ').split(' ').filter((t: string) => t === '7')).toHaveLength(5 + 9);
  await page.getByTestId('mirror').click();
  await page.getByTestId('add-angled').click();
  await click(page, 8, 2);
  expect([await tok(page, 8, 2), await tok(page, 8, 12)]).toEqual(['◣', '◢']);
  await page.getByTestId('add-channel').click();
  await page.getByTestId('f-dir').getByRole('button', { name: 'Up and right' }).click();
  await click(page, 7, 2);
  expect([await tok(page, 7, 2), await tok(page, 7, 12)]).toEqual(['Cne', 'Cnw']);
  await page.keyboard.down('Alt'); await click(page, 14, 1); await page.keyboard.up('Alt');
  await expect(subject(page)).toHaveText('Block');
  await expect(page.getByTestId('f-hp')).toHaveValue('7');
});

test('links are picked from lists, listed, and followed (REQ-003)', async ({ page }) => {
  await page.getByTestId('add-switch').click(); await click(page, 9, 3);
  await page.getByTestId('add-door').click(); await click(page, 15, 5); await click(page, 15, 6);
  await expect(page.getByTestId('f-ch').locator('option').nth(0)).toHaveText('1 · 1 switch, 2 doors');
  await expect(page.getByTestId('f-ch').locator('option').nth(1)).toHaveText('2 · not used yet');
  await page.keyboard.press('v');
  await click(page, 15, 5);
  const links = page.getByTestId('links');
  await expect(links.locator('button')).toHaveText(['Door · row 15, column 6', 'Switch · row 9, column 3']);
  await links.getByRole('button', { name: 'Switch' }).click();
  await expect(subject(page)).toHaveText('Switch');
  // Portals pair up by themselves: a, a, then b.
  await page.getByTestId('add-portal').click(); await click(page, 5, 1); await click(page, 5, 3); await click(page, 5, 5);
  expect([await tok(page, 5, 1), await tok(page, 5, 3), await tok(page, 5, 5)]).toEqual(['Pa', 'Pa', 'Pb']);
  await expect(page.getByTestId('f-pair').locator('option')).toHaveText(['A · complete', 'B · one portal, needs a partner', 'C · new pair']);
});

test('a selection is edited together, moved, copied, flipped, and deleted (REQ-007)', async ({ page }) => {
  await page.getByTestId('add-block').click();
  await page.getByTestId('f-hp').fill('3'); await click(page, 12, 2);
  await page.getByTestId('f-hp').fill('5'); await click(page, 12, 3);
  await page.getByTestId('add-steel').click(); await click(page, 12, 4);
  await page.keyboard.press('v');
  await drag(page, [13, 1], [11, 5]);
  await expect(subject(page)).toHaveText('3 things');
  await expect(page.getByTestId('f-hp')).toHaveValue('');
  await page.getByTestId('f-hp').fill('8');
  expect(await Promise.all([2, 3, 4].map((c) => tok(page, 12, c)))).toEqual(['8', '8', '#']);
  await drag(page, [12, 2], [14, 4]);
  expect(await Promise.all([4, 5, 6].map((c) => tok(page, 14, c)))).toEqual(['8', '8', '#']);
  expect(await tok(page, 12, 2)).toBe('.');
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('f');
  expect(await Promise.all([3, 4, 5].map((c) => tok(page, 14, c)))).toEqual(['#', '8', '8']);
  await page.keyboard.press('Control+c');
  await page.mouse.move(...(await at(page, 5, 13)));
  await page.keyboard.press('Control+v'); // too near the edge: it lands inside
  expect(await Promise.all([12, 13, 14].map((c) => tok(page, 5, c)))).toEqual(['#', '8', '8']);
  await page.keyboard.press('Delete');
  expect(await tok(page, 5, 13)).toBe('.');
  // Change a piece into another: what both have stays.
  await click(page, 14, 4);
  await page.getByTestId('change-to').selectOption({ label: 'Bomb' });
  expect(await tok(page, 14, 4)).toBe('b8');
});

test('objects are placed, dragged, and kept legal (REQ-008)', async ({ page }) => {
  await page.getByTestId('add-block').click(); await click(page, 18, 0);
  await page.getByTestId('add-switch').click(); await click(page, 9, 1);
  await page.getByTestId('add-paddle').click(); await click(page, 12, 7);
  await expect(subject(page)).toHaveText('Paddle');
  await page.getByTestId('f-from').selectOption('up');
  await expect(page.getByTestId('f-to').locator('button')).toHaveText(['← Left', '→ Right']);
  await page.getByTestId('add-web').click(); await click(page, 16, 3);
  await page.getByTestId('f-balls').fill('4');
  await page.getByTestId('f-type').selectOption('small');
  await expect(page.getByTestId('f-balls')).toHaveValue('2');
  await page.getByTestId('add-spider').click(); await click(page, 14, 10);
  await page.getByTestId('f-atShot').fill('3');
  await page.getByTestId('add-bird').click(); await click(page, 6, 6);
  await drag(page, [6, 6], [4, 9]);
  const j = await level(page);
  expect(j.paddles).toEqual([{ row: 12, col: 7, len: 3, from: 'up', to: expect.stringMatching(/left|right/), ch: '1' }]);
  expect(j.webs).toEqual([{ row: 16, col: 3, webHp: 8, balls: 2, type: 'small' }]);
  expect(j.spiders).toEqual([{ atShot: 3, col: 10, type: 'standard', webHp: 8 }]);
  expect(j.birds).toEqual([{ row: 4, col: 9, dir: 'right' }]);
  await expect(page.getByTestId('problems')).toHaveText('Ready to play');
  // A number out of range comes back into it.
  await click(page, 16, 3);
  await page.getByTestId('f-balls').fill('99'); await page.keyboard.press('Tab');
  await expect(page.getByTestId('f-balls')).toHaveValue('2');
});

test('settings show when they apply (REQ-009)', async ({ page }) => {
  await expect(subject(page)).toHaveText('Level settings');
  await expect(page.getByTestId('f-bombBlast')).toHaveCount(0);
  await expect(page.getByTestId('f-mad1').locator('option')).not.toContainText(['Moonlight']);
  await page.getByTestId('add-bomb').click(); await click(page, 14, 5); await page.keyboard.press('Escape');
  await expect(page.getByTestId('f-bombBlast')).toHaveValue('5');
  await page.getByTestId('f-midnight').selectOption('on');
  await page.getByTestId('f-mad1').selectOption({ label: 'Moonlight' });
  await page.getByTestId('f-madMode').getByText('Two together').click();
  await expect(page.getByTestId('f-mad2').locator('option').filter({ hasText: 'Mutual' })).toHaveCount(1);
  await expect(page.getByTestId('f-mad2').locator('option').filter({ hasText: 'Myriad' })).toHaveCount(0);
  expect((await level(page)).madness).toEqual(['moonlight', 'mitosis']);
  await page.getByTestId('f-midnight').selectOption('');
  expect((await level(page)).madness).toBe('mitosis');
  await page.getByTestId('sec-refill').locator('summary').click();
  await page.getByTestId('refill-row').locator('button').nth(4).click();
  expect((await level(page)).refill).toBe('. . . . # . . . . . . . . . .');
});

test('a second board (REQ-005, REQ-010)', async ({ page }) => {
  await expect(page.getByTestId('add-tunnel')).toBeHidden();
  await page.getByTestId('add-spider').click(); await click(page, 14, 3); await page.keyboard.press('Escape');
  await page.getByTestId('boards').click();
  await page.getByTestId('board-B').click();
  await page.getByTestId('add-paddle').click(); await click(page, 8, 2);
  await page.getByTestId('add-web').click(); await click(page, 10, 8); await page.keyboard.press('Escape');
  const made = await level(page);
  expect([made.spiders[0].board, made.paddles[0].board, made.webs[0].board]).toEqual([undefined, 'B', 'B']);
  await click(page, 10, 8);
  await expect(subject(page)).toHaveText('Web');
  await page.getByTestId('board-A').click();
  await click(page, 10, 8);
  await expect(subject(page)).not.toHaveText('Web'); // it isn't on this board
  await page.getByTestId('board-B').click();
  await click(page, 8, 2); await page.keyboard.press('Delete');
  await page.getByTestId('add-tunnel').click(); await click(page, 12, 4);
  await page.getByTestId('add-block').click(); await click(page, 13, 4);
  expect([await tok(page, 12, 4), await tok(page, 12, 4, 'back'), await tok(page, 13, 4), await tok(page, 13, 4, 'back')]).toEqual(['T', '.', '.', '5']);
  await expect(page.getByTestId('problems')).toHaveText('Ready to play');
});

test('problems are in plain words, lead to their place, and stop Play (REQ-011)', async ({ page }) => {
  await expect(page.getByTestId('problems')).toContainText('nothing to clear yet');
  await page.getByTestId('play').click();
  await expect(page.getByTestId('ed-toast')).toContainText('Fix this first');
  await page.getByTestId('add-block').click(); await click(page, 14, 5);
  await page.getByTestId('add-door').click(); await page.getByTestId('f-ch').selectOption('3'); await click(page, 10, 5);
  await page.keyboard.press('Escape');
  await page.getByTestId('problems').getByText('Nothing works switch 3').click();
  await expect(subject(page)).toHaveText('Door');
});

test('opening, saving, and JSON (REQ-013, REQ-014)', async ({ page }) => {
  await open(page, 'level 134');
  await expect(page.getByTestId('title')).toContainText('As in Level 134');
  const file = JSON.parse(readFileSync('src/levels/campaign/134.json', 'utf8'));
  expect({ ...(await level(page)), id: file.id }).toEqual(file);
  await page.getByTestId('f-name').fill('E2E sketch');
  await expect(page.getByTestId('title')).toContainText('Changed since Level 134');
  await page.reload();
  await expect(page.getByTestId('f-name')).toHaveValue('E2E sketch');
  await page.keyboard.press('Control+s');
  await page.getByTestId('note').fill('from the editor test');
  await page.getByTestId('save-ok').click();
  await expect(page.getByTestId('ed-toast')).toContainText('Saved snapshots/levels/');
  const saved = join(process.cwd(), 'snapshots', 'levels', (await page.getByTestId('ed-toast').innerText()).match(/levels\/(\S+\.json)/)![1]);
  try {
    expect(JSON.parse(readFileSync(saved, 'utf8'))).toMatchObject({ name: 'E2E sketch', note: 'from the editor test', spiders: file.spiders });
    expect(readFileSync(saved.replace(/json$/, 'txt'), 'utf8')).toContain('from the editor test');
    await expect(page.getByTestId('title')).toContainText('As in');
    await page.getByTestId('open').click();
    await expect(page.getByTestId('open-dialog').getByText('Draft e2e-sketch').first()).toBeVisible();
    await page.keyboard.press('Escape');
  } finally { for (const f of [saved, saved.replace(/json$/, 'txt')]) if (existsSync(f)) unlinkSync(f); }
  await page.getByTestId('json').click();
  await page.getByTestId('json-text').fill('{ nonsense');
  await page.getByTestId('json-open').click();
  await expect(page.getByTestId('json-msg')).toContainText('isn’t a level');
  await page.getByTestId('json-text').fill(readFileSync('src/levels/campaign/012.json', 'utf8'));
  await page.getByTestId('json-open').click();
  await expect(page.getByTestId('title')).toContainText('Wormholes');
  // Its top row waits above the board (REQ-017).
  await page.getByTestId('rows-up').click();
  await click(page, 19, 0); // now showing row 20
  await expect(page.getByTestId('inspector')).toContainText('Row 20, column 0');
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('title')).toContainText('E2E sketch');
});

test('Play tries the level and comes back to it, with undo as it was (REQ-015)', async ({ page }) => {
  await page.getByTestId('f-name').fill('Try me');
  await page.getByTestId('add-block').click(); await click(page, 14, 5); await click(page, 14, 6);
  const before = await level(page);
  await page.getByTestId('play').click();
  await expect(page.locator('.hud')).toContainText('Try me');
  await page.getByTestId('ed-back').click();
  await expect(page.getByTestId('title')).toContainText('Try me');
  expect(await level(page)).toEqual(before);
  await page.getByTestId('undo').click();
  expect(await tok(page, 14, 6)).toBe('.');
});

test('keys act on the board, but not while typing (REQ-018)', async ({ page }) => {
  await page.getByTestId('add-block').click(); await click(page, 14, 5);
  await page.keyboard.press('Escape');
  await page.getByTestId('f-name').fill('Abcde'); // typing in one field is one step to undo
  await page.getByTestId('f-name').press('Backspace'); await page.getByTestId('f-name').press('e');
  expect(await tok(page, 14, 5)).toBe('5');
  await expect(page.getByTestId('f-name')).toHaveValue('Abcde');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('title')).toContainText('Untitled');
  await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace');
  expect(await tok(page, 14, 5)).toBe('.');
  await page.keyboard.press('/');
  await page.keyboard.type('door');
  await expect(page.getByTestId('add-door')).toBeVisible();
  await expect(page.getByTestId('add-block')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.keyboard.press('?');
  await expect(page.getByTestId('help-dialog')).toBeVisible();
});

test('every campaign and concept level opens, draws, and is ready to play (REQ-004, REQ-014)', async ({ page }) => {
  test.setTimeout(180_000);
  await page.getByTestId('open').click();
  await expect(page.getByTestId('open-dialog').locator('.ed-list button').first()).toBeVisible(); // the list is filled once the drafts are read
  const names = (await page.getByTestId('open-dialog').locator('.ed-list button').allInnerTexts()).filter((n) => !n.startsWith('Draft'));
  await page.keyboard.press('Escape');
  expect(names.length).toBeGreaterThan(100);
  for (const n of names) {
    await open(page, n);
    await expect(page.getByTestId('saved')).toHaveText(`As in ${n}`);
    await expect(page.getByTestId('problems'), n).toHaveText('Ready to play');
  }
});
