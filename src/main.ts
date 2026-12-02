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
  } else {
    const game = new Game(root);
    (window as unknown as { __game: Game }).__game = game;
  }
}
