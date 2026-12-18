/**
 * The per-device controls on the Devices page (web/SPEC.md → Dashboard →
 * Devices; ticket #17): toggle cycling and pinned, switch the active layout and
 * turn the cycling/pinned badge on or off.
 *
 * Each control is a plain form posting a server action, so it works without
 * client JavaScript and the page re-renders from the database. The device sees
 * the change on its next poll.
 */

import { Button } from '@/components/ui/button';
import type { DeviceSummary } from '@/dashboard/devices';
import type { LayoutOption } from '@/dashboard/rotations';

import { setBadgeAction, setLayoutAction, setModeAction } from './device-controls-actions';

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
      {layouts.length === 0 ? null : (
        <form
          action={setLayoutAction}
          className="flex flex-wrap items-center gap-2"
        >
          <input type="hidden" name="deviceId" value={device.id} />
          <span className="text-xs uppercase tracking-wide text-muted-foreground">
            Layout
          </span>
          <select
            name="layoutId"
            defaultValue={device.activeLayoutId ?? ''}
            className="h-8 rounded-md border bg-transparent px-2 text-sm"
          >
            <option value="">Rotation&apos;s first</option>
            {layouts.map((layout) => (
              <option key={layout.id} value={layout.id}>
                {layout.name}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" variant="outline">
            Switch
          </Button>
        </form>
      )}
    </div>
  );
}
