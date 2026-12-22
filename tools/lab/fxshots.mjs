// Screenshots of effects viewer entries, in .shots/. Starts its own dev server on port 4191.
//   node tools/lab/fxshots.mjs <name> "<part of the entry's label>;ms,ms,..." ...
import { chromium } from '@playwright/test';
import { startServer } from './server.mjs';

const [name, ...specs] = process.argv.slice(2);
if (!name || !specs.length) { console.error('usage: node tools/lab/fxshots.mjs <name> "<part of the label>;ms,ms" ...'); process.exit(2); }
const server = await startServer({ VITE_FX: '1' });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 700, height: 900 } });
  await page.goto(server.url);
  await page.getByTestId('fx-label').waitFor();
  for (const [i, spec] of specs.entries()) {
    const [label, times = '0'] = spec.split(';');
    const found = await page.evaluate((label) => {
      const q = (id) => document.querySelector(`[data-testid=${id}]`);
      for (let i = 0; i < 400; i++) {
        if (q('fx-label').textContent.includes(label)) { q('fx-replay').click(); return true; }
        q('fx-next').click();
      }
      return false;
    }, label);
    if (!found) { console.log(`no entry with "${label}"`); process.exitCode = 1; continue; }
    let t = 0;
    for (const [k, ms] of times.split(',').map(Number).entries()) {
      await page.waitForTimeout(ms - t);
      t = ms;
      await page.screenshot({ path: `.shots/${name}-${i}-${k}.png` });
      console.log(`.shots/${name}-${i}-${k}.png`);
    }
  }
} finally { await browser.close(); server.stop(); }
