/**
 * When the cover's landing slot is worth measuring.
 *
 * Kept out of the component so the rule can be tested against the spring it is
 * sized for.
 */

/**
 * How close to a resting point counts as resting.
 *
 * Not exactly zero or one, because a spring settles *through* its target
 * rather than onto it, and a rect stored at 0.9999 is as good as one stored
 * at 1. Deliberately smaller than `PLAYER_SPRING`'s overshoot (~0.8% of the
 * travel), so an overshooting spring reads as moving rather than as arrived.
 */
export const SETTLE_EPSILON = 0.001;

/**
 * Is the player at one of its two ends, rather than in flight between them?
 *
 * `expansion >= 1` is the tempting form and the wrong one: a spring with
 * `overshootClamping: false` passes 1 at its highest speed and keeps going,
 * so that test is satisfied for the whole of the overshoot, before the player
 * has arrived.
 */
export function isAtRest(expansion: number): boolean {
  // A worklet because its only production caller is a `useAnimatedReaction`
  // predicate, which runs on the UI thread — the same reason `coverScale` and
  // `canStartCoverSlide` next door are worklets. Without it the reaction has
  // to inline the expression, which is how the test below came to be pinning
  // a copy of the rule rather than the rule.
  'worklet';
  return Math.abs(expansion - 1) <= SETTLE_EPSILON || expansion <= SETTLE_EPSILON;
}
