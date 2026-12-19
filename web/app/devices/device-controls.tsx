/**
 * The per-device controls on the Devices page (web/SPEC.md → Dashboard →
 * Devices; tickets #17 and #114): toggle cycling and pinned, manage the
 * device's own ordered layouts, and turn the cycling/pinned badge on or off.
 *
 * Each control is a plain form posting a server action, so it works without
 * client JavaScript and the page re-renders from the database. The device sees
 * the change on its next poll.
 */

import { Button } from '@/components/ui/button';
import type { DeviceSummary } from '@/dashboard/devices';
import { DEFAULT_DWELL_SECONDS } from '@/layouts';
import type { LayoutOption } from '@/dashboard/rotations';

import {
  addLayoutAction,
  setBadgeAction,
  setModeAction,
  showLayoutAction,
} from './device-controls-actions';

const MODES = [
  { value: 'cycling', label: 'Cycling' },
  { value: 'pinned', label: 'Pinned' },
] as const;

export function DeviceControls({
  device,
  layouts,
}: {
  readonly device: DeviceSummary;
  readonly layouts: readonly LayoutOption[];
}) {
  const onDevice = new Set(device.layouts.map((entry) => entry.layoutId));
  const available = layouts.filter((layout) => !onDevice.has(layout.id));

  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-wide text-muted-foreground">
          Mode
        </span>
        {MODES.map(({ value, label }) => (
          <form key={value} action={setModeAction.bind(null, device.id, value)}>
            <Button
              type="submit"
              size="sm"
              variant={device.mode === value ? 'default' : 'outline'}
            >
              {label}
            </Button>
          </form>
        ))}
        <form action={setBadgeAction.bind(null, device.id, !device.badge)}>
          <Button
            type="submit"
            size="sm"
            variant={device.badge ? 'default' : 'outline'}
          >
            Badge {device.badge ? 'on' : 'off'}
          </Button>
        </form>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs uppercase tracking-wide text-muted-foreground">
          Layouts
        </span>
        {device.layouts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No layouts yet — showing Hello.
          </p>
        ) : (
          <ol className="flex flex-col gap-1 text-sm">
            {device.layouts.map((entry, index) => {
              const isCurrent =
                device.activeLayoutId === entry.layoutId ||
                (device.activeLayoutId === null && index === 0);
              return (
                <li
                  key={entry.layoutId}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <span>
                    {entry.layoutName}
                    {isCurrent ? (
                      <span className="ml-2 rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                        Current
                      </span>
                    ) : null}
                  </span>
                  <form action={showLayoutAction}>
                    <input type="hidden" name="deviceId" value={device.id} />
                    <input
                      type="hidden"
                      name="layoutId"
                      value={entry.layoutId}
                    />
                    <Button type="submit" size="sm" variant="outline">
                      Show now
                    </Button>
                  </form>
                </li>
              );
            })}
          </ol>
        )}

        {available.length > 0 ? (
          <form
            action={addLayoutAction}
            className="flex flex-wrap items-center gap-2"
          >
            <input type="hidden" name="deviceId" value={device.id} />
            <label
              htmlFor={`add-layout-${device.id}`}
              className="text-xs uppercase tracking-wide text-muted-foreground"
            >
              Add layout
            </label>
            <select
              id={`add-layout-${device.id}`}
              name="layoutId"
              defaultValue={available[0]?.id}
              className="h-8 rounded-md border bg-transparent px-2 text-sm"
            >
              {available.map((layout) => (
                <option key={layout.id} value={layout.id}>
                  {layout.name}
                </option>
              ))}
            </select>
            <Button type="submit" size="sm" variant="outline">
              Add
            </Button>
            <span className="text-xs text-muted-foreground">
              Adds at the end with a{' '}
              {Math.round(DEFAULT_DWELL_SECONDS / 60)}-minute dwell.
            </span>
          </form>
        ) : device.layouts.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            {layouts.length === 0
              ? 'No layouts exist yet. Create one in the layout editor first.'
              : 'All layouts are already on this device.'}
          </p>
        ) : null}
      </div>
    </div>
  );
}
