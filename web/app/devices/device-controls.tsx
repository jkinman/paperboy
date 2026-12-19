import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { DeviceSummary } from '@/dashboard/devices';
import type { LayoutOption } from '@/dashboard/layouts';
import { MAX_DWELL_SECONDS, MIN_DWELL_SECONDS } from '@/device/dwell';

import {
  addLayoutAction,
  moveLayoutAction,
  removeLayoutAction,
  setBadgeAction,
  setDwellAction,
  setModeAction,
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

      <form
        action={setDwellAction.bind(null, device.id)}
        className="flex flex-wrap items-end gap-2"
      >
        <div className="flex flex-col gap-1">
          <Label
            htmlFor={`dwell-${device.id}`}
            className="text-xs text-muted-foreground"
          >
            Dwell (s)
          </Label>
          <Input
            id={`dwell-${device.id}`}
            name="dwellSeconds"
            type="number"
            min={MIN_DWELL_SECONDS}
            max={MAX_DWELL_SECONDS}
            defaultValue={device.dwellSeconds}
            className="h-8 w-24"
          />
        </div>
        <Button type="submit" size="sm" variant="outline">
          Save
        </Button>
        <span className="text-xs text-muted-foreground">
          Each layout shows for this long while cycling
        </span>
      </form>

      <div className="flex flex-col gap-2">
        <span className="text-xs uppercase tracking-wide text-muted-foreground">
          Layouts
        </span>
        {device.layouts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No layouts yet — showing Hello.
          </p>
        ) : (
          <ol className="flex flex-col gap-2 text-sm">
            {device.layouts.map((entry, index) => {
              const isCurrent =
                device.activeLayoutId === entry.layoutId ||
                (device.activeLayoutId === null && index === 0);
              const isFirst = index === 0;
              const isLast = index === device.layouts.length - 1;
              return (
                <li
                  key={entry.layoutId}
                  className="flex flex-col gap-2 border-t pt-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {entry.layoutName}
                      {isCurrent ? (
                        <span className="ml-2 rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                          Current
                        </span>
                      ) : null}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <form
                        action={moveLayoutAction.bind(
                          null,
                          device.id,
                          entry.layoutId,
                          'up',
                        )}
                      >
                        <Button
                          type="submit"
                          size="icon"
                          variant="outline"
                          disabled={isFirst}
                          aria-label={`Move ${entry.layoutName} up`}
                        >
                          ↑
                        </Button>
                      </form>
                      <form
                        action={moveLayoutAction.bind(
                          null,
                          device.id,
                          entry.layoutId,
                          'down',
                        )}
                      >
                        <Button
                          type="submit"
                          size="icon"
                          variant="outline"
                          disabled={isLast}
                          aria-label={`Move ${entry.layoutName} down`}
                        >
                          ↓
                        </Button>
                      </form>
                      <form
                        action={removeLayoutAction.bind(
                          null,
                          device.id,
                          entry.layoutId,
                        )}
                      >
                        <Button type="submit" size="sm" variant="outline">
                          Remove
                        </Button>
                      </form>
                    </div>
                  </div>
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
              Adds at the end of the list.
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
