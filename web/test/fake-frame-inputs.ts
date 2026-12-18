/**
 * Fake frame inputs for tests (web/SPEC.md, Testing Decisions → Seam 1).
 *
 * A frame is a pure function of its inputs, so a test that wants to change the
 * frame — a source update, a badge toggle, a layout switch — changes one of
 * these and polls again. Two shapes are supported:
 *
 * - `createFakeFrameInputs(base, initial?)` layers test overrides over the
 *   device's real inputs (its active layout, the stored source data and
 *   settings), so a test can poke one input without giving up the real ones.
 *   The harness passes `storedFrameInputsProvider(db)` here.
 * - `createFakeFrameInputs(initial?)` skips the real inputs and layers over
 *   `defaultFrameInputs()` instead, which is the total-control provider #11's
 *   planner and protocol-fixture tests were written against.
 *
 * Either way `replace` swaps the whole set when a test wants total control.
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

/** Creates fake inputs layered over the real `base` provider. */
export function createFakeFrameInputs(
  base: FrameInputsProvider,
  initial?: Partial<FrameInputs>,
): FakeFrameInputs;
/** Creates fake inputs over {@link defaultFrameInputs}, for total control. */
export function createFakeFrameInputs(
  initial?: Partial<FrameInputs>,
): FakeFrameInputs;
export function createFakeFrameInputs(
  baseOrInitial?: FrameInputsProvider | Partial<FrameInputs>,
  initial: Partial<FrameInputs> = {},
): FakeFrameInputs {
  const base: FrameInputsProvider | null =
    typeof baseOrInitial === 'function' ? baseOrInitial : null;
  let overrides: Partial<FrameInputs> =
    base === null ? { ...(baseOrInitial ?? {}) } : { ...initial };
  let replaced: FrameInputs | null = null;

  return {
    async provider(device, now) {
      if (replaced !== null) {
        return replaced;
      }
      const resolved =
        base === null ? defaultFrameInputs() : await base(device, now);
      return withFrameInputOverrides(resolved, overrides);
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
