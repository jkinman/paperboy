/**
 * The browser display's key-strip policies (ticket #101; web/SPEC.md →
 * Browser display → Keys).
 *
 * The strip's visibility and Full's hold-to-reset timing are pure state
 * transitions, so they can be pinned with plain numbers and no clock, DOM or
 * timers. The panel component only schedules the waits these states describe.
 */

/** How long the key strip stays up without interaction, in ms. */
export const KEY_STRIP_HIDE_MS = 5_000;

/** How long Full must be held to factory-reset, in ms (Key3 held 10 s). */
export const FULL_HOLD_RESET_MS = 10_000;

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

/** Where Full's hold-to-reset stands. */
export type FullHoldPhase = 'idle' | 'holding' | 'reset';

/** Hold-to-reset state: idle, accumulating held time, or reset triggered. */
export interface FullHoldState {
  readonly phase: FullHoldPhase;
  /** Milliseconds Full has been held, capped at {@link FULL_HOLD_RESET_MS}. */
  readonly elapsedMs: number;
}

/** Full's hold-to-reset before the button is pressed. */
export function idleFullHold(): FullHoldState {
  return { phase: 'idle', elapsedMs: 0 };
}

/** Full pressed: the reset hold starts fresh. */
export function startFullHold(): FullHoldState {
  return { phase: 'holding', elapsedMs: 0 };
}

/**
 * Advances a held Full by `elapsedMs`. Reaching {@link FULL_HOLD_RESET_MS}
 * moves to `reset` once; further ticks leave it there.
 */
export function advanceFullHold(
  state: FullHoldState,
  elapsedMs: number,
): FullHoldState {
  if (state.phase !== 'holding') {
    return state;
  }
  const elapsed = state.elapsedMs + Math.max(0, elapsedMs);
  if (elapsed >= FULL_HOLD_RESET_MS) {
    return { phase: 'reset', elapsedMs: FULL_HOLD_RESET_MS };
  }
  return { phase: 'holding', elapsedMs: elapsed };
}

/** How much of the ten-second reset hold is complete, from 0 to 1. */
export function fullHoldProgress(state: FullHoldState): number {
  if (state.phase === 'reset') {
    return 1;
  }
  if (state.phase === 'idle') {
    return 0;
  }
  return Math.min(1, Math.max(0, state.elapsedMs / FULL_HOLD_RESET_MS));
}

/**
 * Full released. Releasing before ten seconds cancels the reset and is Key3's
 * short press (`full`); releasing after the reset triggered does nothing more.
 */
export function releaseFullHold(state: FullHoldState): {
  readonly state: FullHoldState;
  readonly shortPress: boolean;
} {
  return {
    state: idleFullHold(),
    shortPress: state.phase === 'holding',
  };
}
