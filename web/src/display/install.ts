import { browserLocalStorage } from '../lib/browser-storage';

export interface StandaloneSignals {
  readonly displayModeStandalone: boolean;
  readonly navigatorStandalone: boolean;
}

export function isStandalone(signals: StandaloneSignals): boolean {
  return signals.displayModeStandalone || signals.navigatorStandalone;
}

export interface InstallHintState {
  readonly standalone: boolean;
  readonly dismissed: boolean;
}

export function shouldShowInstallHint(state: InstallHintState): boolean {
  return !state.standalone && !state.dismissed;
}

export const INSTALL_HINT_DISMISSED_KEY =
  'paperboy.display.installHintDismissed';

export interface InstallHintStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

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

export function writeInstallHintDismissed(
  storage: InstallHintStorage | null,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(INSTALL_HINT_DISMISSED_KEY, '1');
  } catch {
  }
}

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

export function browserInstallHintStorage(): InstallHintStorage | null {
  return browserLocalStorage();
}
