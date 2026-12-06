import './app/ui/style.css';
import { Game } from './app/game';

const root = document.getElementById('app');
if (root) {
  // The effects viewer (REQ-053) exists only in a dev server started with `./run.sh fx`. Vite replaces
  // the env constant at build time, so a normal build drops this branch and the viewer module.
  if (import.meta.env.VITE_FX === '1') {
    void import('./app/fx-viewer').then(({ FxViewer }) => {
      (window as unknown as { __fx: unknown }).__fx = new FxViewer(root);
    });
  } else if (import.meta.env.VITE_PREVIEW === '1') {
    // Concept preview levels (REQ-064), from `./run.sh preview`; a normal build leaves them out.
    void import('./levels/preview').then(({ PREVIEW_SET }) => {
      (window as unknown as { __game: Game }).__game = new Game(root, PREVIEW_SET);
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
