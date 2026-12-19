/**
 * The browser display's key-strip policy (ticket #101, web/SPEC.md → Browser
 * display → Keys).
 *
 * Tapping the panel reveals a strip of keys that hides itself after five
 * seconds without interaction; tapping the panel again hides it at once.
 * Holding Full for ten seconds factory-resets, releasing early cancels the
 * reset (and counts as Key3's short press). Both policies are pure, so their
 * timing is pinned with plain numbers and no clock, DOM or timers.
 */

import { describe, expect, it } from 'vitest';

import {
  FULL_HOLD_RESET_MS,
  KEY_STRIP_HIDE_MS,
  advanceFullHold,
  ageKeyStrip,
  fullHoldProgress,
  hiddenKeyStrip,
  idleFullHold,
  releaseFullHold,
  startFullHold,
  touchKeyStrip,
  toggleKeyStrip,
} from '../src/display/key-strip';

describe('the key strip visibility policy', () => {
  it('starts hidden', () => {
    const state = hiddenKeyStrip();

    expect(state.visible).toBe(false);
    expect(state.remainingMs).toBe(0);
  });

  it('tapping the panel shows the strip for five seconds and tapping again hides it', () => {
    expect(KEY_STRIP_HIDE_MS).toBe(5_000);

    const shown = toggleKeyStrip(hiddenKeyStrip());
    expect(shown.visible).toBe(true);
    expect(shown.remainingMs).toBe(5_000);

    const hidden = toggleKeyStrip(shown);
    expect(hidden.visible).toBe(false);
    expect(hidden.remainingMs).toBe(0);
  });

  it('hides itself after five seconds without interaction', () => {
    const shown = toggleKeyStrip(hiddenKeyStrip());

    const afterFour = ageKeyStrip(shown, 4_000);
    expect(afterFour.visible).toBe(true);
    expect(afterFour.remainingMs).toBe(1_000);

    const afterFive = ageKeyStrip(afterFour, 1_000);
    expect(afterFive.visible).toBe(false);
    expect(afterFive.remainingMs).toBe(0);

    // Hidden stays hidden as more idle time passes.
    expect(ageKeyStrip(afterFive, 60_000).visible).toBe(false);
  });

  it('resets the five-second countdown when the user interacts with the strip', () => {
    const shown = toggleKeyStrip(hiddenKeyStrip());
    const partway = ageKeyStrip(shown, 3_000);

    const touched = touchKeyStrip(partway);
    expect(touched.visible).toBe(true);
    expect(touched.remainingMs).toBe(5_000);
    expect(ageKeyStrip(touched, 4_999).visible).toBe(true);
    expect(ageKeyStrip(touched, 5_000).visible).toBe(false);
  });

  it('ignores interaction while the strip is hidden', () => {
    const hidden = hiddenKeyStrip();

    expect(touchKeyStrip(hidden)).toEqual(hidden);
  });
});

describe('the Full hold-to-reset policy', () => {
  it('starts idle and shows progress while Full is held', () => {
    const idle = idleFullHold();
    expect(idle.phase).toBe('idle');
    expect(fullHoldProgress(idle)).toBe(0);

    expect(FULL_HOLD_RESET_MS).toBe(10_000);
    const holding = startFullHold();
    expect(holding.phase).toBe('holding');
    expect(fullHoldProgress(holding)).toBe(0);

    const quarter = advanceFullHold(holding, 2_500);
    expect(quarter.phase).toBe('holding');
    expect(fullHoldProgress(quarter)).toBeCloseTo(0.25);

    const threeQuarters = advanceFullHold(quarter, 5_000);
    expect(threeQuarters.phase).toBe('holding');
    expect(fullHoldProgress(threeQuarters)).toBeCloseTo(0.75);
  });

  it('completes after ten seconds and stays complete past the threshold', () => {
    const almost = advanceFullHold(startFullHold(), 9_999);
    expect(almost.phase).toBe('holding');
    expect(fullHoldProgress(almost)).toBeLessThan(1);

    const complete = advanceFullHold(almost, 1);
    expect(complete.phase).toBe('reset');
    expect(fullHoldProgress(complete)).toBe(1);
    expect(advanceFullHold(complete, 5_000)).toEqual(complete);
  });

  it('releasing early cancels the reset and counts as Key3 short press', () => {
    const holding = advanceFullHold(startFullHold(), 4_000);

    const released = releaseFullHold(holding);
    expect(released.shortPress).toBe(true);
    expect(released.state.phase).toBe('idle');
    expect(fullHoldProgress(released.state)).toBe(0);
  });

  it('releasing after completion does not press Key3 again', () => {
    const complete = advanceFullHold(startFullHold(), 10_000);

    const released = releaseFullHold(complete);
    expect(released.shortPress).toBe(false);
    expect(released.state.phase).toBe('idle');
  });

  it('ignores a release when Full was not held', () => {
    const released = releaseFullHold(idleFullHold());
    expect(released.shortPress).toBe(false);
    expect(released.state.phase).toBe('idle');
  });
});
