import './app/ui/style.css';
import { DEV_TOOLS } from './app/devtools';
import { Game } from './app/game';

const root = document.getElementById('app');
if (root) {
  // The effects viewer (REQ-053) exists only in a dev server started with `./run.sh fx`. Vite replaces
  // the env constant at build time, so a normal build drops this branch and the viewer module.
  if (import.meta.env.DEV && DEV_TOOLS && new URLSearchParams(location.search).has('bench')) {
    // The benchmark (REQ-151), in any mode of a dev server with the development tools on: `?bench`.
    void import('./app/bench').then(({ Bench }) => { void new Bench(root).run(); });
  } else if (import.meta.env.VITE_FX === '1') {
    void import('./app/fx-viewer').then(({ FxViewer }) => {
      (window as unknown as { __fx: unknown }).__fx = new FxViewer(root);
    });
  } else if (import.meta.env.VITE_EDIT === '1') {
    // The level editor (REQ-136; block-madness/level-editor), from `./run.sh edit`; `?play` plays the draft it keeps in local storage.
    void Promise.all([import('./app/editor/editor'), import('./sim/level')]).then(([{ Editor, DRAFT_KEY }, { loadLevel }]) => {
      if (!new URLSearchParams(location.search).has('play')) { new Editor(root); return; }
      const level = loadLevel(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null'));
      const game = new Game(root, { levels: [level], title: 'Level editor', storeKey: 'block-madness.editor.v1', allUnlocked: true });
      (window as unknown as { __game: Game }).__game = game;
      game.startLevel(1);
      const back = document.createElement('a');
      back.href = '?'; back.className = 'ed-back'; back.textContent = 'Back to editor'; back.dataset.testid = 'ed-back';
      document.body.append(back);
    });
  } else if (import.meta.env.VITE_PREVIEW === '1') {
    // Concept preview levels (REQ-064), from `./run.sh preview`; a normal build leaves them out.
    void import('./levels/preview').then(({ PREVIEW_SET }) => {
      (window as unknown as { __game: Game }).__game = new Game(root, PREVIEW_SET);
    });
  } else if (import.meta.env.VITE_HEX === '1') {
    // Hex Madness (block-madness/hex-madness), from `./run.sh hex`; a normal build leaves it out.
    void import('./levels/hex').then(({ HEX_SET }) => {
      (window as unknown as { __game: Game }).__game = new Game(root, HEX_SET);
    });
  } else if (import.meta.env.VITE_CAMPAIGN === '1') {
    // The chapters campaign in progress (REQ-072, DEC-037), from `./run.sh campaign`; a normal build leaves it out.
    void import('./levels/campaign').then(({ CAMPAIGN_SET }) => {
      (window as unknown as { __game: Game }).__game = new Game(root, CAMPAIGN_SET);
    });
  } else {
    const game = new Game(root);
    (window as unknown as { __game: Game }).__game = game;
  }
}
