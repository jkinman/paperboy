/**
 * Fake frame inputs for tests (web/SPEC.md, Testing Decisions → Seam 1).
 *
 * A frame is a pure function of its inputs, so a test that wants to change the
 * frame — a source update, a badge toggle, a layout switch — changes one of
 * these and polls again. The provider resolves the device's real inputs (its
 * active layout, the stored source data and settings) and then layers any test
 * override on top, so a test can poke one input without giving up the real
 * ones; `replace` swaps the whole set when a test wants total control.
 */

import type { FrameInputsProvider } from '../src/api/deps';
import { withFrameInputOverrides } from '../src/frame/inputs';
import {
  defaultFrameInputs,
  type FrameInputs,
} from '../src/frame/frame-service';

/** A programmable set of frame inputs, layered over the device's real ones. */
export interface FakeFrameInputs {
  /** The seam the frame service receives. */
  readonly provider: FrameInputsProvider;
  /** The overrides applied to the real inputs (before any device resolves). */
  current(): FrameInputs;
  /** Overrides some inputs, keeping the rest (e.g. a layout or a badge change). */
  set(partial: Partial<FrameInputs>): void;
  /** Replaces every input at once, bypassing the real resolution. */
  replace(inputs: FrameInputs): void;
}

/** Creates fake inputs layered over `base`, optionally overriding some. */
export function createFakeFrameInputs(
  base: FrameInputsProvider,
  initial: Partial<FrameInputs> = {},
): FakeFrameInputs {
  let overrides: Partial<FrameInputs> = { ...initial };
  let replaced: FrameInputs | null = null;

  return {
    async provider(device, now) {
      if (replaced !== null) {
        return replaced;
      }
      return withFrameInputOverrides(await base(device, now), overrides);
    },
    current: () => ({ ...defaultFrameInputs(), ...overrides }),
    set(partial) {
      overrides = { ...overrides, ...partial };
      replaced = null;
    },
    replace(inputs) {
      replaced = inputs;
      overrides = {};
    },
  };
}
