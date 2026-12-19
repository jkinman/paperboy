/**
 * The browser view's key-strip visibility policy (ticket #101, #129;
 * web/SPEC.md → Browser display → Keys).
 *
 * The strip's visibility and auto-hide timing are pure state transitions, so
 * they can be pinned with plain numbers and no clock, DOM or timers. The panel
 * component only schedules the waits these states describe.
 */

/** How long the key strip stays up without interaction, in ms. */
export const KEY_STRIP_HIDE_MS = 5_000;

/** Visibility and auto-hide timing of the key strip. */
export interface KeyStripState {
  readonly visible: boolean;
  /** Milliseconds left before the strip auto-hides; 0 when hidden. */
  readonly remainingMs: number;
}

/** The strip before the panel has been tapped: nothing covers the Frame. */
export function hiddenKeyStrip(): KeyStripState {
  return { visible: false, remainingMs: 0 };
}

/** Taps the panel: reveals the strip with a fresh countdown, or hides it. */
export function toggleKeyStrip(state: KeyStripState): KeyStripState {
  return state.visible ? hiddenKeyStrip() : shownKeyStrip();
}

/** Interaction with the strip resets its auto-hide countdown. */
export function touchKeyStrip(state: KeyStripState): KeyStripState {
  return state.visible ? shownKeyStrip() : state;
}

/**
 * Advances the strip's idle clock by `elapsedMs`; once
 * {@link KEY_STRIP_HIDE_MS} passes without interaction it hides itself.
 */
export function ageKeyStrip(
  state: KeyStripState,
  elapsedMs: number,
): KeyStripState {
  if (!state.visible) {
    return state;
  }
  const remainingMs = state.remainingMs - Math.max(0, elapsedMs);
  return remainingMs <= 0 ? hiddenKeyStrip() : { visible: true, remainingMs };
}

function shownKeyStrip(): KeyStripState {
  return { visible: true, remainingMs: KEY_STRIP_HIDE_MS };
}
