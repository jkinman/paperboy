/**
 * Weekly time-window form fields shared by the Schedules and Settings screens:
 * weekday checkboxes and a start/end pair of `<input type="time">` fields.
 */

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { WEEKDAY_LABELS } from '@/schedule';

/** Weekday checkboxes; all seven start unticked. */
export function DaysField({ idPrefix }: { readonly idPrefix: string }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">Days</legend>
      <div className="flex flex-wrap gap-3">
        {WEEKDAY_LABELS.map((label, day) => (
          <label key={label} className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              name="days"
              value={day}
              id={`${idPrefix}-day-${day}`}
              className="size-4"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Start and end `<input type="time">` fields. */
export function WindowFields({ idPrefix }: { readonly idPrefix: string }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${idPrefix}-start`}>Start</Label>
        <Input
          id={`${idPrefix}-start`}
          name="startMinute"
          type="time"
          defaultValue="08:00"
          required
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${idPrefix}-end`}>End</Label>
        <Input
          id={`${idPrefix}-end`}
          name="endMinute"
          type="time"
          defaultValue="18:00"
          required
        />
      </div>
    </div>
  );
}
