// Madness announcement text (REQ-041). Player-facing: American English, Oxford commas (REQ-043).
import type { MadnessKind, MadnessSpec } from '../sim/types';

export const MADNESS_TEXT: Record<MadnessKind, string> = {
  split: 'Split madness! On your next shot, every ball splits in two on its first hit.',
  mirror: 'Mirror madness! Your next shot also fires a mirror-image volley.',
  mega: 'Mega madness! Your next shot fires giant balls that deal double damage.',
  pierce: 'Pierce madness! For their first second, your next shot’s balls smash straight through blocks.',
  inferno: 'Inferno madness! Every block your next shot hits catches fire.',
  instant: 'Instant madness! Aim and release while your balls are in flight to fire a second volley of all your balls.',
};

/** Extra line for multi-madness and rotating levels (REQ-047, REQ-048). */
export function madnessText(kind: MadnessKind, spec: MadnessSpec, next?: MadnessKind): string {
  let t = MADNESS_TEXT[kind];
  if (Array.isArray(spec)) t += ' When both meters are full, their effects combine.';
  else if (spec === 'rotating' && next) t += ` After that, the meter fills toward ${next} madness.`;
  return t;
}
