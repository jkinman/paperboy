export const KEY_STRIP_HIDE_MS = 5_000;

export interface KeyStripState {
  readonly visible: boolean;
  readonly remainingMs: number;
}

export function hiddenKeyStrip(): KeyStripState {
  return { visible: false, remainingMs: 0 };
}

export function toggleKeyStrip(state: KeyStripState): KeyStripState {
  return state.visible ? hiddenKeyStrip() : shownKeyStrip();
}

export function touchKeyStrip(state: KeyStripState): KeyStripState {
  return state.visible ? shownKeyStrip() : state;
}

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
