/**
 * The emulator's refresh simulation (issue #12; web/SPEC.md → Device emulator).
 *
 * When the device draws a frame, the emulated panel plays the refresh the way
 * the real e-ink panel would, and the device enforces the protocol's panel
 * health rule. This module is both, kept apart from React and the network so it
 * can be reasoned about and tested on its own:
 *
 * - {@link refreshAnimation}: the steps each refresh kind plays. A `full` flashes
 *   black then white over ~3 s before the frame appears, a `fast` flashes once
 *   over ~1.5 s, and a `partial` never flashes — it redraws only its window in
 *   ~0.3 s. Timings scale with the debug speed, so a 60× tab does not wait in
 *   real time.
 * - {@link shouldForceFull}: after five non-full refreshes the device turns the
 *   next one into a full by fetching `GET /frame?full=1` (protocol/SPEC.md →
 *   Refresh policy).
 *
 * The device module ({@link ./device}) uses the rule to build its poll path; the
 * panel ({@link ../../app/emulator/emulator-panel}) uses the animation.
 */

import type { RefreshKind } from 'protocol';

/**
 * How long each refresh takes on the panel, in real milliseconds, at normal
 * speed. The panel's facts: a full is about 3 s, a fast about 1.5 s, and a
 * partial about 0.3 s (issue #1 → Further Notes).
 */
export const REFRESH_DURATIONS_MS: Readonly<Record<RefreshKind, number>> = {
  full: 3_000,
  fast: 1_500,
  partial: 300,
};

/**
 * Consecutive non-full refreshes the device draws before it forces the next one
 * full (protocol/SPEC.md → Refresh policy: "after 5 non-full refreshes").
 */
export const NON_FULL_REFRESH_LIMIT = 5;

/** Where a step of a refresh paints. */
export type RefreshRegion = 'panel' | 'window';

/** What a step of a refresh paints. */
export type RefreshLook = 'flash-black' | 'flash-white' | 'frame';

/** One step of a refresh animation: when it starts, and what it paints. */
export interface RefreshStep {
  /** Milliseconds after the refresh starts that this step begins. */
  readonly atMs: number;
  readonly look: RefreshLook;
  /**
   * `panel` touches the whole screen; `window` touches only a partial frame's
   * window, which is what makes a partial visually local.
   */
  readonly region: RefreshRegion;
}

/** A refresh's whole animation: how long it takes and the steps it plays. */
export interface RefreshAnimation {
  /** The panel's total refresh time, in milliseconds. */
  readonly durationMs: number;
  readonly steps: readonly RefreshStep[];
}

/** The unscaled steps each kind plays, at normal speed. */
const ANIMATIONS: Readonly<
  Record<
    RefreshKind,
    { readonly durationMs: number; readonly steps: readonly RefreshStep[] }
  >
> = {
  full: {
    durationMs: REFRESH_DURATIONS_MS.full,
    steps: [
      { atMs: 0, look: 'flash-black', region: 'panel' },
      { atMs: 1_000, look: 'flash-white', region: 'panel' },
      { atMs: 2_000, look: 'frame', region: 'panel' },
    ],
  },
  fast: {
    durationMs: REFRESH_DURATIONS_MS.fast,
    steps: [
      { atMs: 0, look: 'flash-black', region: 'panel' },
      { atMs: 750, look: 'frame', region: 'panel' },
    ],
  },
  partial: {
    durationMs: REFRESH_DURATIONS_MS.partial,
    steps: [{ atMs: 0, look: 'frame', region: 'window' }],
  },
};

/** A positive, finite speed, or the real-time default (as the device uses). */
function normaliseSpeed(speed: number): number {
  return Number.isFinite(speed) && speed > 0 ? speed : 1;
}

/**
 * The animation a refresh of `kind` plays, with its timings divided by `speed`
 * so a sped-up tab refreshes in proportionally less real time.
 */
export function refreshAnimation(
  kind: RefreshKind,
  speed = 1,
): RefreshAnimation {
  const scale = normaliseSpeed(speed);
  const animation = ANIMATIONS[kind];
  return {
    durationMs: Math.round(animation.durationMs / scale),
    steps: animation.steps.map((step) => ({
      ...step,
      atMs: Math.round(step.atMs / scale),
    })),
  };
}

/**
 * Whether a device that has drawn `nonFullRefreshes` frames since its last full
 * must turn the next refresh into a full (`GET /frame?full=1`).
 */
export function shouldForceFull(nonFullRefreshes: number): boolean {
  return nonFullRefreshes >= NON_FULL_REFRESH_LIMIT;
}
