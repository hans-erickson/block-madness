// Fail if the production build exceeds the download budget (REQ-039).
import { readdirSync, statSync } from 'node:fs';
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
    }
  }
};
walk(root);
console.log(`dist/ total: ${(total / 1024).toFixed(1)} KiB (limit ${LIMIT / 1024} KiB)`);
if (total > LIMIT) process.exit(1);
