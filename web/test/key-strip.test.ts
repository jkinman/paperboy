/**
 * The browser view's key-strip visibility policy (ticket #101, #129;
 * web/SPEC.md → Browser display → Keys).
 *
 * Tapping the panel reveals a strip of keys that hides itself after five
 * seconds without interaction; tapping the panel again hides it at once. The
 * policy is pure, so its timing is pinned with plain numbers and no clock, DOM
 * or timers.
 */

import { describe, expect, it } from 'vitest';

import {
  KEY_STRIP_HIDE_MS,
  ageKeyStrip,
  hiddenKeyStrip,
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
