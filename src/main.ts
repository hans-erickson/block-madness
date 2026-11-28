import './app/ui/style.css';
import { Game } from './app/game';

const root = document.getElementById('app');
if (root) {
  const game = new Game(root);
  (window as unknown as { __game: Game }).__game = game;
}
