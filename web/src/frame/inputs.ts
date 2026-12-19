import type { ApiDeps } from '../api/deps';
import type { Db } from '../db/client';
import { resolveDeviceLayout } from '../device/playback';
import type { DeviceRecord } from '../device/devices';
import { readGauges, readReadings } from '../gauges';
import type { WidgetData } from '../rendering';
import { readSettings } from '../settings/settings';
import { readSourceValues } from '../sources/state';
import type { FrameInputs } from './frame-service';

export const GAUGE_HISTORY_MS = 7 * 24 * 60 * 60_000;

export async function storedFrameInputs(
  db: Db,
  device: DeviceRecord,
  now: Date,
): Promise<FrameInputs> {
  const [resolved, data] = await Promise.all([
    resolveDeviceLayout(db, device, now),
    storedWidgetData(db, now),
  ]);
  return {
    layout: resolved.layout,
    data,
    badge: device.badge,
    mode: resolved.mode,
    attention: false,
    format: 'gray2',
  };
}

export async function storedWidgetData(db: Db, now: Date): Promise<WidgetData> {
  const [sources, settings] = await Promise.all([
    readSourceValues(db),
    readSettings(db),
  ]);
  const [gauges, gaugeReadings] = await Promise.all([
    readGauges(db, settings, now),
    readReadings(db, { since: new Date(now.getTime() - GAUGE_HISTORY_MS) }),
  ]);
  return { sources, settings, gauges, gaugeReadings };
}

export function storedFrameInputsProvider(db: Db): ApiDeps['frameInputs'] {
  return (device, now) => storedFrameInputs(db, device, now);
}

export function withFrameInputOverrides(
  base: FrameInputs,
  override: Partial<FrameInputs>,
): FrameInputs {
  return { ...base, ...override, data: { ...base.data, ...override.data } };
}
