import type { RefreshKind } from 'protocol';

import { normaliseSpeed } from '../browser-device/core';

export const REFRESH_DURATIONS_MS: Readonly<Record<RefreshKind, number>> = {
  full: 3_000,
  fast: 1_500,
  partial: 300,
};

export type RefreshRegion = 'panel' | 'window';

export type RefreshLook = 'flash-black' | 'flash-white' | 'frame';

export interface RefreshStep {
  readonly atMs: number;
  readonly look: RefreshLook;
  readonly region: RefreshRegion;
}

export interface RefreshAnimation {
  readonly durationMs: number;
  readonly steps: readonly RefreshStep[];
}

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
