/**
 * How a device's frame inputs are gathered from stored state (web/SPEC.md →
 * Modules → Frame service).
 *
 * A frame is a pure function of its inputs, so this is where "the world" enters
 * it: the cached source values, the owner's settings and the gauges they imply
 * become the widget data. All live behind a small read, so a source refresh, a
 * settings save or a new gauge reading changes the inputs, and therefore the
 * frame's `ETag`, without any invalidation step.
 *
 * Layouts (#16) will choose the active layout per device; until then the hello
 * layout stands in, exactly as the frame service's default does.
 */

import type { ApiDeps } from '../api/deps';
import type { Db } from '../db/client';
import type { DeviceRecord } from '../device/devices';
import { readGauges } from '../gauges';
import { readSettings } from '../settings/settings';
import { readSourceValues } from '../sources/state';
import { defaultFrameInputs, type FrameInputs } from './frame-service';

/** The stored inputs for a device's next frame: layouts aside, the world. */
export async function storedFrameInputs(
  db: Db,
  _device: DeviceRecord,
  now: Date,
): Promise<FrameInputs> {
  const settings = await readSettings(db);
  const [sources, gauges] = await Promise.all([
    readSourceValues(db),
    readGauges(db, settings, now),
  ]);
  return { ...defaultFrameInputs(), data: { sources, settings, gauges } };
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
