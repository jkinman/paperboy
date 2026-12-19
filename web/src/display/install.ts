/**
 * Browser display standalone detection and Add to Home Screen hint (ticket
 * #100, web/SPEC.md → Browser display).
 *
 * A home-screen launch on iOS reports `navigator.standalone`; a standalone
 * web-app launch on other browsers matches the `display-mode: standalone`
 * media query. The decision, whether a normal tab should show the hint, and
 * the local dismissal preference are pure (or injectable) so they can be
 * tested without a browser. The display panel supplies the browser's globals
 * after mount, keeping its server render deterministic.
 */

/** Whether this page is running as an installed standalone web app. */
export interface StandaloneSignals {
  readonly displayModeStandalone: boolean;
  readonly navigatorStandalone: boolean;
}

/** Standalone when either signal says the app was launched from the home screen. */
export function isStandalone(signals: StandaloneSignals): boolean {
  return signals.displayModeStandalone || signals.navigatorStandalone;
}

/** What the hint's visibility depends on. */
export interface InstallHintState {
  readonly standalone: boolean;
  readonly dismissed: boolean;
}

/** Show the hint only in a normal browser tab until the visitor dismisses it. */
export function shouldShowInstallHint(state: InstallHintState): boolean {
  return !state.standalone && !state.dismissed;
}

/** The localStorage key the owner's dismissal is remembered under. */
export const INSTALL_HINT_DISMISSED_KEY =
  'paperboy.display.installHintDismissed';

/** The slice of localStorage the dismissal preference uses. */
export interface InstallHintStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Reads whether the visitor has dismissed the hint; never throws. */
export function readInstallHintDismissed(
  storage: InstallHintStorage | null,
): boolean {
  if (storage === null) {
    return false;
  }
  try {
    return storage.getItem(INSTALL_HINT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Remembers the dismissal, silently doing nothing if storage refuses. */
export function writeInstallHintDismissed(
  storage: InstallHintStorage | null,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(INSTALL_HINT_DISMISSED_KEY, '1');
  } catch {
    // A full or blocked storage must not break the display.
  }
}

/** Reads the browser's standalone signals; safe during a server render. */
export function browserStandalone(): boolean {
  let displayModeStandalone = false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      displayModeStandalone = window.matchMedia(
        '(display-mode: standalone)',
      ).matches;
    } catch {
      displayModeStandalone = false;
    }
  }
  let navigatorStandalone = false;
  if (typeof navigator !== 'undefined') {
    navigatorStandalone =
      (navigator as Navigator & { readonly standalone?: boolean }).standalone ===
      true;
  }
  return isStandalone({ displayModeStandalone, navigatorStandalone });
}

/** The browser's localStorage, or null where it is unavailable. */
export function browserInstallHintStorage(): InstallHintStorage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const storage = window.localStorage;
    storage.getItem(INSTALL_HINT_DISMISSED_KEY);
    return {
      getItem: (key) => storage.getItem(key),
      setItem: (key, value) => storage.setItem(key, value),
    };
  } catch {
    return null;
  }
}
