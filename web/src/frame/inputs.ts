/**
 * How a device's frame inputs are gathered from stored state (web/SPEC.md →
 * Modules → Frame service).
 *
 * A frame is a pure function of its inputs, so this is where "the world" enters
 * it: the cached source values and the owner's settings become the widget data.
 * Both live behind a small read, so a source refresh or a settings save changes
 * the inputs, and therefore the frame's `ETag`, without any invalidation step.
 *
 * Layouts (#16) will choose the active layout per device; until then the hello
 * layout stands in, exactly as the frame service's default does.
 */

import type { ApiDeps } from '../api/deps';
import type { Db } from '../db/client';
import type { DeviceRecord } from '../device/devices';
import { readSettings } from '../settings/settings';
import { readSourceValues } from '../sources/state';
import { defaultFrameInputs, type FrameInputs } from './frame-service';

/** The stored inputs for a device's next frame: layouts aside, the world. */
export async function storedFrameInputs(
  db: Db,
  _device: DeviceRecord,
  _now: Date,
): Promise<FrameInputs> {
  const [sources, settings] = await Promise.all([
    readSourceValues(db),
    readSettings(db),
  ]);
  return { ...defaultFrameInputs(), data: { sources, settings } };
}

/** The provider the runtime wires into {@link ApiDeps.frameInputs}. */
export function storedFrameInputsProvider(db: Db): ApiDeps['frameInputs'] {
  return (device, now) => storedFrameInputs(db, device, now);
}

/**
 * Overlays `override` onto `base`, merging their widget data. Tests use this to
 * change one input (a layout, a badge) while the stored sources and settings
 * still flow through, which is exactly what the runtime does.
 */
export function withFrameInputOverrides(
  base: FrameInputs,
  override: FrameInputs,
): FrameInputs {
  return { ...base, ...override, data: { ...base.data, ...override.data } };
}
