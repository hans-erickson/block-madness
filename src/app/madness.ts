// Madness announcement text (REQ-041). Player-facing: American English, Oxford commas (REQ-043).
import type { MadnessKind } from '../sim/types';

export const MADNESS_TEXT: Record<MadnessKind, string> = {
  split: 'Split madness! On your next shot, every ball splits in two on its first hit.',
  mirror: 'Mirror madness! Your next shot also fires a mirror-image volley.',
  mega: 'Mega madness! Your next shot fires giant balls that deal double damage.',
  pierce: 'Pierce madness! For their first second, your next shot’s balls smash straight through blocks.',
  inferno: 'Inferno madness! Every block your next shot hits catches fire.',
};
