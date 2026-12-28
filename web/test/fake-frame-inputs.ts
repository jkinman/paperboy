import type { FrameInputsProvider } from '../src/api/deps';
import { withFrameInputOverrides } from '../src/frame/inputs';
import {
  defaultFrameInputs,
  type FrameInputs,
} from '../src/frame/frame-service';

export interface FakeFrameInputs {
  readonly provider: FrameInputsProvider;
  current(): FrameInputs;
  set(partial: Partial<FrameInputs>): void;
  replace(inputs: FrameInputs): void;
}

export function createFakeFrameInputs(
  base: FrameInputsProvider,
  initial?: Partial<FrameInputs>,
): FakeFrameInputs;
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
