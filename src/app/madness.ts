// Madness announcement text (REQ-041). Player-facing: American English, Oxford commas (REQ-043).
import type { MadnessKind, MadnessSpec } from '../sim/types';

export const MADNESS_TEXT: Record<MadnessKind, string> = {
  mitosis: 'Mitosis madness! On your next shot, every ball splits in two on its first hit.',
  mirror: 'Mirror madness! Your next shot also fires a mirror-image volley.',
  mega: 'Mega madness! Your next shot fires giant balls that deal double damage.',
  meteor: 'Meteor madness! For their first second, your next shot’s balls smash straight through blocks.',
  magma: 'Magma madness! Every block your next shot hits catches fire.',
  mutual: 'Mutual madness! Aim and release while your balls are in flight to fire a second volley of all your balls.',
  mirrorTop: 'Top Mirror madness! Your next shot also fires a mirror-image volley down from the top.',
  mirrorBack: 'Mirror World madness! Your next shot also fires a mirror-image volley on the other board.',
  mirrorSide: 'Side Mirror madness! Your next shot also fires a mirror-image volley in from the side.',
  magnet: 'Magnet madness! Your next shot’s balls curve toward nearby blocks, and come back for more.',
  moonlight: 'Moonlight madness! Every block your next shot hits stays lit for that shot and the two after it.',
};

/** Display names (REQ-041); the experimental Mirror types have two words. */
export const MADNESS_NAME: Record<MadnessKind, string> = {
  mitosis: 'Mitosis', mirror: 'Mirror', mega: 'Mega', meteor: 'Meteor', magma: 'Magma', mutual: 'Mutual',
  mirrorTop: 'Top Mirror', mirrorSide: 'Side Mirror', mirrorBack: 'Mirror World', magnet: 'Magnet', moonlight: 'Moonlight',
};

/** Extra line for multi-madness and Myriad levels (REQ-047, REQ-048). */
export function madnessText(kind: MadnessKind, spec: MadnessSpec, next?: MadnessKind): string {
  let t = MADNESS_TEXT[kind];
  if (Array.isArray(spec)) t += spec.includes('mutual') ? (kind === 'mutual' ? ' Fired during a madness shot, it gets that effect too.' : ' A Mutual volley fired during that shot gets it too.') : ' When both meters are full, their effects combine.';
  else if (spec === 'myriad' && next) t += ` After that, the meter fills toward ${next} madness.`;
  return t;
}

/** Short effect clauses for combining two madness types in one message (REQ-041, REQ-048). */
const CLAUSE: Record<Exclude<MadnessKind, 'mutual'>, string> = {
  mitosis: 'every ball splits in two on its first hit',
  mirror: 'the volley also fires in mirror image',
  mega: 'balls are twice the size and deal double damage',
  meteor: 'for their first second, balls smash straight through blocks',
  magma: 'every block hit catches fire',
  mirrorTop: 'a mirror-image volley also fires down from the top',
  mirrorBack: 'a mirror-image volley also fires on the other board',
  mirrorSide: 'a mirror-image volley also fires in from the side',
  magnet: 'balls curve toward nearby blocks and come back for more',
  moonlight: 'every block hit stays lit for this shot and the two after it',
};

/** Both multi-madness meters full: one madness named after both types, in the level's order. */
export function combinedMadnessText(kinds: MadnessKind[]): string {
  const ks = kinds.filter((k): k is Exclude<MadnessKind, 'mutual'> => k !== 'mutual');
  if (ks.length < 2) return ks.length ? MADNESS_TEXT[ks[0]] : '';
  return `${ks.map((k) => MADNESS_NAME[k]).join(' ')} madness! On your next shot, ${CLAUSE[ks[0]]}, and ${CLAUSE[ks[1]]}.`;
}
