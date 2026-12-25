// Screenshots of a level over time, in .shots/. Starts its own dev server on port 4191.
//   node tools/lab/shots.mjs <NN|NNN|hNN> <name> [ms,ms,...] [--fire deg]
// NN is a concept level, NNN a campaign level, hNN a hex level. With --fire, the times count from the shot.
import { chromium } from '@playwright/test';
import { startServer } from './server.mjs';

const args = process.argv.slice(2);
const f = args.indexOf('--fire');
const deg = f >= 0 ? Number(args.splice(f, 2)[1]) : undefined;
const [level, name, times = '0'] = args;
if (!/^(\d{2,3}|h\d\d)$/.test(level ?? '') || !name) { console.error('usage: node tools/lab/shots.mjs <NN|NNN|hNN> <name> [ms,ms,...] [--fire deg]'); process.exit(2); }
const server = await startServer(level[0] === 'h' ? { VITE_HEX: '1' } : level.length === 2 ? { VITE_PREVIEW: '1' } : { VITE_CAMPAIGN: '1' });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 700, height: 900 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(server.url);
  await page.getByTestId('play').click();
  await page.waitForTimeout(300);
  await page.getByTestId(`level-${Number(level.replace('h', ''))}`).click();
  await page.waitForTimeout(500);
  if (deg !== undefined) {
    const box = await page.locator('canvas').first().boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height * 0.9, a = (deg * Math.PI) / 180;
    await page.mouse.move(x, y - 30);
    await page.mouse.down();
    await page.mouse.move(x + Math.cos(a) * 300, y - Math.sin(a) * 300, { steps: 4 });
    await page.mouse.up();
  }
  let t = 0;
  for (const [k, ms] of times.split(',').map(Number).entries()) {
    await page.waitForTimeout(ms - t);
    t = ms;
    await page.screenshot({ path: `.shots/${name}-${k}.png` });
    console.log(`.shots/${name}-${k}.png`);
  }
} finally { await browser.close(); server.stop(); }
