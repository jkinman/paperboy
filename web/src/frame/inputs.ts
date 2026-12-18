/**
 * How a device's frame inputs are gathered from stored state (web/SPEC.md →
 * Modules → Frame service).
 *
 * A frame is a pure function of its inputs, so this is where "the world" enters
 * it: the device's active layout (its rotation's current layout, cycling on the
 * dwell or pinned in place, #16), the cached source values and the owner's
 * settings (#19), and the gauges those imply (#23), which become the widget
 * data. They all live behind a small read, so a layout switch, a source refresh,
 * a settings save or a new gauge reading changes the inputs, and therefore the
 * frame's `ETag`, without any invalidation step.
 */

import type { ApiDeps } from '../api/deps';
import type { Db } from '../db/client';
import { resolveDeviceLayout } from '../device/rotation';
import type { DeviceRecord } from '../device/devices';
import { readGauges, readReadings } from '../gauges';
import { readSettings } from '../settings/settings';
import { readSourceValues } from '../sources/state';
import type { FrameInputs } from './frame-service';

/** How far back the gauge sparkline looks: the current week. */
export const GAUGE_HISTORY_MS = 7 * 24 * 60 * 60_000;

/** The stored inputs for a device's next frame: its layout, data and overlays. */
export async function storedFrameInputs(
  db: Db,
  device: DeviceRecord,
  now: Date,
): Promise<FrameInputs> {
  const [resolved, sources, settings] = await Promise.all([
    resolveDeviceLayout(db, device, now),
    readSourceValues(db),
    readSettings(db),
  ]);
  const [gauges, gaugeReadings] = await Promise.all([
    readGauges(db, settings, now),
    readReadings(db, { since: new Date(now.getTime() - GAUGE_HISTORY_MS) }),
  ]);
  return {
    layout: resolved.layout,
    data: { sources, settings, gauges, gaugeReadings },
    badge: false,
    attention: false,
    format: 'gray2',
  };
}

/** The provider the runtime wires into {@link ApiDeps.frameInputs}. */
export function storedFrameInputsProvider(db: Db): ApiDeps['frameInputs'] {
  return (device, now) => storedFrameInputs(db, device, now);
}

/**
 * Overlays `override` onto `base`, merging their widget data. Tests use this to
 * change one input (a layout, a badge) while the stored layout, sources and
 * settings still flow through, which is exactly what the runtime does.
 */
export function withFrameInputOverrides(
  base: FrameInputs,
  override: Partial<FrameInputs>,
): FrameInputs {
  return { ...base, ...override, data: { ...base.data, ...override.data } };
}
