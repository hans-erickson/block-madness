import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { fileStamp, fxNoteText, noteText, type FxNote, type NoteSource } from './src/app/note-text';
import { perfFile } from './src/app/perf-data';
import { snapshotItem, sortItems, type SnapshotItem } from './src/app/snapshot-list';

/** Answer 400 when a request's body lacks something, instead of letting the error stop the dev server. */
function guard(send: (code: number, body: unknown) => void, run: () => void): void {
  try { run(); } catch (e) { send(400, { error: String(e) }); }
}

/**
 * Snapshots (REQ-078, DES-040), dev server only: POST /__snapshot saves the JSON body to
 * snapshots/<time>-<level>.json, plus <same name>.txt when it carries a play-test note (REQ-080, DES-042);
 * GET /__snapshot/<name> returns a saved one (`?snapshot=<name>`); GET /__snapshot lists them, with what the
 * pause screen's browser shows of each (REQ-119), from snapshots/ and snapshots/done/. POST /__note saves a note written in the
 * effects viewer as snapshots/<time>-fx-<entry>.txt, with no snapshot (its entries are staged the same every time).
 * POST /__perf files a performance report in snapshots/perf/ (REQ-150, REQ-151); GET /__perf tells the code's version.
 */
function snapshots(): Plugin {
  const dir = join(import.meta.dirname, 'snapshots');
  return {
    name: 'block-madness-snapshots',
    configureServer(server) {
      server.middlewares.use('/__note', (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };
        if (req.method !== 'POST') return send(405, { error: 'POST' });
        let body = '';
        req.on('data', (c: Buffer) => { body += c; });
        req.on('end', () => guard(send, () => {
          let n: Partial<FxNote>;
          try { n = JSON.parse(body); } catch { return send(400, { error: 'not JSON' }); }
          if (n.format !== 'block-madness-fx-note' || typeof n.note !== 'string' || !n.note.trim()) return send(400, { error: 'not a note' });
          const when = fileStamp(n.created);
          const id = String(n.id ?? 'entry').replace(/[^\w-]/g, '');
          mkdirSync(dir, { recursive: true });
          let file = `${when}-fx-${id}.txt`;
          for (let k = 2; existsSync(join(dir, file)); k++) file = `${when}-fx-${id}-${k}.txt`;
          writeFileSync(join(dir, file), fxNoteText(n as FxNote));
          send(200, { name: file });
        }));
      });
      server.middlewares.use('/__perf', (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };
        if (req.method === 'GET') return send(200, { code: codeVersion() });
        if (req.method !== 'POST') return send(405, { error: 'GET or POST' });
        let body = '';
        req.on('data', (c: Buffer) => { if (body.length < 1_000_000) body += c; });
        req.on('end', () => guard(send, () => {
          const f = perfFile(body, fileStamp());
          if (!f) return send(400, { error: 'not a report' });
          const pdir = join(dir, 'perf');
          mkdirSync(pdir, { recursive: true });
          (f.append ? appendFileSync : writeFileSync)(join(pdir, f.file), f.text);
          send(200, { name: f.file });
        }));
      });
      // Level editor drafts (REQ-136, DES-073): GET /__level lists snapshots/levels/, GET /__level/<name> returns one, and
      // POST /__level saves the body as snapshots/levels/<time>-<name>.json, plus a .txt with its note when it has one.
      server.middlewares.use('/__level', (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };
        const ldir = join(dir, 'levels');
        const name = decodeURIComponent((req.url ?? '/').slice(1).split('?')[0]);
        if (req.method === 'GET') {
          if (!name) return send(200, { drafts: readdirSafe(ldir).reverse() });
          if (!/^[\w.-]+\.json$/.test(name) || !existsSync(join(ldir, name))) return send(404, { error: 'no such draft' });
          res.setHeader('content-type', 'application/json');
          res.end(readFileSync(join(ldir, name)));
          return;
        }
        if (req.method !== 'POST') return send(405, { error: 'GET or POST' });
        let body = '';
        req.on('data', (c: Buffer) => { body += c; });
        req.on('end', () => guard(send, () => {
          let lv: { name?: unknown; rows?: unknown; note?: unknown };
          try { lv = JSON.parse(body); } catch { return send(400, { error: 'not JSON' }); }
          if (!Array.isArray(lv.rows)) return send(400, { error: 'not a level' });
          const when = fileStamp();
          const slug = String(lv.name ?? 'draft').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'draft';
          mkdirSync(ldir, { recursive: true });
          const file = `${when}-${slug}.json`;
          writeFileSync(join(ldir, file), JSON.stringify(lv, null, 2) + '\n');
          if (typeof lv.note === 'string' && lv.note.trim()) writeFileSync(join(ldir, file.replace(/\.json$/, '.txt')), `${String(lv.name ?? 'Draft')} (level editor draft)\nDraft ${file}\n\n${lv.note.trim()}\n`);
          send(200, { name: file });
        }));
      });
      server.middlewares.use('/__snapshot', (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };
        const name = decodeURIComponent((req.url ?? '/').slice(1).split('?')[0]);
        if (req.method === 'GET') {
          if (!name) return send(200, { snapshots: readdirSafe(dir), items: listItems(dir) });
          if (!/^[\w.-]+$/.test(name)) return send(400, { error: 'bad name' });
          // Looked up in snapshots/, then snapshots/done/ (notes already dealt with).
          const file = name.endsWith('.json') ? name : `${name}.json`;
          const found = [join(dir, file), join(dir, 'done', file)].find(existsSync);
          if (!found) return send(404, { error: 'no such snapshot' });
          res.setHeader('content-type', 'application/json');
          res.end(readFileSync(found));
          return;
        }
        if (req.method !== 'POST') return send(405, { error: 'GET or POST' });
        let body = '';
        req.on('data', (c: Buffer) => { body += c; });
        req.on('end', () => guard(send, () => {
          let snap: Partial<NoteSource> & { format?: string };
          try { snap = JSON.parse(body); } catch { return send(400, { error: 'not JSON' }); }
          if (snap.format !== 'block-madness-snapshot') return send(400, { error: 'not a snapshot' });
          const when = fileStamp(snap.created);
          const level = String(snap.levelId ?? (snap.levelNo || 'custom')).replace(/[^\w-]/g, '');
          mkdirSync(dir, { recursive: true });
          let file = `${when}-${level}.json`;
          for (let k = 2; readdirSafe(dir).includes(file); k++) file = `${when}-${level}-${k}.json`;
          writeFileSync(join(dir, file), body.endsWith('\n') ? body : `${body}\n`);
          if (typeof snap.note === 'string' && snap.note.trim()) writeFileSync(join(dir, file.replace(/\.json$/, '.txt')), noteText(snap as NoteSource, file));
          send(200, { name: file });
        }));
      });
    },
  };
}

/** The commit checked out, with a + when something in src/ was saved after it; null without git. Read from .git, since the container has no git. */
function codeVersion(): string | null {
  const root = import.meta.dirname, git = join(root, '.git');
  try {
    const head = readFileSync(join(git, 'HEAD'), 'utf8').trim(), ref = /^ref: (.+)$/.exec(head)?.[1];
    const id = !ref ? head : existsSync(join(git, ref)) ? readFileSync(join(git, ref), 'utf8').trim()
      : readFileSync(join(git, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(` ${ref}`))!.split(' ')[0];
    const at = statSync(join(git, 'logs', 'HEAD')).mtimeMs;
    const edited = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' }).some((f) => statSync(join(root, 'src', f)).mtimeMs > at);
    return id.slice(0, 7) + (edited ? '+' : '');
  } catch { return null; }
}

/** Every snapshot in snapshots/ and snapshots/done/, newest first (REQ-119); a file that can't be read is left out. */
function listItems(dir: string): SnapshotItem[] {
  const out: SnapshotItem[] = [];
  for (const [d, done] of [[dir, false], [join(dir, 'done'), true]] as const) {
    for (const f of readdirSafe(d)) {
      try { const it = snapshotItem(JSON.parse(readFileSync(join(d, f), 'utf8')), f, done); if (it) out.push(it); } catch { /* not JSON */ }
    }
  }
  return sortItems(out);
}

function readdirSafe(d: string): string[] {
  try { return readdirSync(d).filter((f) => f.endsWith('.json')).sort(); } catch { return []; }
}

export default defineConfig({
  base: './',
  plugins: [snapshots()],
  server: {
    host: '0.0.0.0',
    strictPort: true,
    // Scratch folders and saved notes never change the page. Watching them took nearly 9,000 of the system's file watches
    // per server, so several servers at once (the browser tests) ran out: "ENOSPC: System limit for number of file watchers".
    watch: { ignored: ['.tune-base', '.shots', '.npm-cache', 'snapshots', 'dist', 'playwright-report'].map((d) => join(import.meta.dirname, d, '**')) },
    // run.sh sets PORT. With a fixed port, the live-reload client doesn't fall back to ws://localhost, which from
    // another machine means that machine, and makes Firefox ask for local network access.
    ...(process.env.PORT ? { ws: { clientPort: Number(process.env.PORT) } } : {}),
    // `./run.sh --no-reload`: open pages stay as they are while files change, until refreshed by hand. The connection
    // stays on, because without one the client tries ws://localhost again.
    ...(process.env.NO_RELOAD === '1' ? { hmr: false } : {}),
  },
  build: { outDir: 'dist', target: 'es2022' },
});
