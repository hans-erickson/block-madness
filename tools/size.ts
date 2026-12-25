// Fail if the production build exceeds the download budget (REQ-039).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const LIMIT = 2 * 1024 * 1024;
const root = join(import.meta.dirname, '../dist');
let total = 0;
const walk = (d: string): void => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    const s = statSync(p);
    if (s.isDirectory()) walk(p);
    else {
      total += s.size;
      if (/\.(php|py|rb|cgi)$/.test(f)) throw new Error(`server-side file in dist: ${p}`);
      // The effects viewer must not ship (REQ-053, DEC-020).
      if (/\.(js|html)$/.test(f) && /FxViewer|fx-viewer|Previous effect/.test(readFileSync(p, 'utf8'))) throw new Error(`effects viewer in dist: ${p}`);
      // Dev level sets stay out of a normal build (REQ-064, REQ-072).
      if (/\.(js|html)$/.test(f) && /block-madness\.(preview|campaign|hex)\.v1/.test(readFileSync(p, 'utf8'))) throw new Error(`dev level set in dist: ${p}`);
    }
  }
};
walk(root);
console.log(`dist/ total: ${(total / 1024).toFixed(1)} KiB (limit ${LIMIT / 1024} KiB)`);
if (total > LIMIT) process.exit(1);
