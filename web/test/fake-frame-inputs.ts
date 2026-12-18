/**
 * Fake frame inputs for tests (web/SPEC.md, Testing Decisions → Seam 1).
 *
 * A frame is a pure function of its inputs, so a test that wants to change the
 * frame — a source update, a badge toggle, a layout switch — changes one of
 * these and polls again. The provider holds the current inputs and hands them
 * to the frame service, exactly as the production provider will.
 */

import type { FrameInputsProvider } from '../src/api/deps';
import {
  defaultFrameInputs,
  type FrameInputs,
} from '../src/frame/frame-service';

/** A programmable set of frame inputs, defaulting to the real default frame. */
export interface FakeFrameInputs {
  /** The seam the frame service receives. */
  readonly provider: FrameInputsProvider;
  /** The inputs the next poll will render from. */
  current(): FrameInputs;
  /** Overrides some inputs, keeping the rest (e.g. a layout or a badge change). */
  set(partial: Partial<FrameInputs>): void;
  /** Replaces every input at once. */
  replace(inputs: FrameInputs): void;
}

/** Creates fake frame inputs, optionally overriding the default ones. */
export function createFakeFrameInputs(
  initial: Partial<FrameInputs> = {},
): FakeFrameInputs {
  let current: FrameInputs = { ...defaultFrameInputs(), ...initial };
  return {
    provider: () => current,
    current: () => current,
    set(partial) {
      current = { ...current, ...partial };
    },
    replace(inputs) {
      current = inputs;
    },
  };
}
