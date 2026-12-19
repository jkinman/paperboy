/**
 * Browser view Add to Home Screen hint (ticket #100, #129; web/SPEC.md →
 * Browser display).
 *
 * A view opened in a normal tab shows a dismissible Add to Home Screen hint; an
 * installed standalone launch never sees it. Standalone detection, the decision
 * and the local dismissal preference are pure or injectable functions, tested
 * here without a browser; the view panel supplies the browser globals after
 * mount.
 */

import { describe, expect, it } from 'vitest';

import {
  INSTALL_HINT_DISMISSED_KEY,
  isStandalone,
  readInstallHintDismissed,
  shouldShowInstallHint,
  writeInstallHintDismissed,
  type InstallHintStorage,
} from '../src/display/install';

/** A localStorage stand-in for the install-hint preference. */
function memoryHintStorage(): {
  readonly storage: InstallHintStorage;
  readonly values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
    },
  };
}

describe('standalone detection and install hint policy', () => {
  it('is standalone from either the display mode or navigator.standalone', () => {
    expect(
      isStandalone({
        displayModeStandalone: false,
        navigatorStandalone: false,
      }),
    ).toBe(false);
    expect(
      isStandalone({
        displayModeStandalone: true,
        navigatorStandalone: false,
      }),
    ).toBe(true);
    expect(
      isStandalone({
        displayModeStandalone: false,
        navigatorStandalone: true,
      }),
    ).toBe(true);
    expect(
      isStandalone({
        displayModeStandalone: true,
        navigatorStandalone: true,
      }),
    ).toBe(true);
  });

  it('shows the hint only in a normal tab that has not dismissed it', () => {
    expect(
      shouldShowInstallHint({ standalone: false, dismissed: false }),
    ).toBe(true);
    expect(
      shouldShowInstallHint({ standalone: false, dismissed: true }),
    ).toBe(false);
    expect(
      shouldShowInstallHint({ standalone: true, dismissed: false }),
    ).toBe(false);
    expect(
      shouldShowInstallHint({ standalone: true, dismissed: true }),
    ).toBe(false);
  });

  it('remembers a dismissal locally across reads', () => {
    const { storage, values } = memoryHintStorage();

    expect(readInstallHintDismissed(storage)).toBe(false);
    expect(readInstallHintDismissed(null)).toBe(false);

    writeInstallHintDismissed(storage);

    expect(values.get(INSTALL_HINT_DISMISSED_KEY)).toBe('1');
    expect(readInstallHintDismissed(storage)).toBe(true);
  });

  it('tolerates unavailable storage without breaking the hint', () => {
    const blocked: InstallHintStorage = {
      getItem() {
        throw new Error('storage blocked');
      },
      setItem() {
        throw new Error('storage blocked');
      },
    };

    expect(readInstallHintDismissed(blocked)).toBe(false);
    expect(() => writeInstallHintDismissed(blocked)).not.toThrow();
    expect(() => writeInstallHintDismissed(null)).not.toThrow();
  });
});
