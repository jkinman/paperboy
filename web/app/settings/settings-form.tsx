'use client';

import { useActionState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Settings } from '@/settings/settings';

import { saveSettingsAction, type SettingsActionState } from './actions';

const IDLE: SettingsActionState = { ok: 'idle' };

export function SettingsForm({ settings }: { readonly settings: Settings }) {
  const [state, formAction, pending] = useActionState(
    saveSettingsAction,
    IDLE,
  );

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Label htmlFor="timezone">Timezone</Label>
        <Input
          id="timezone"
          name="timezone"
          defaultValue={settings.timezone}
          placeholder="Europe/London"
          autoComplete="off"
          spellCheck={false}
          required
        />
        <p className="text-sm text-muted-foreground">
          Quiet hours and calendar events are read in this timezone.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="units">Units</Label>
        <select
          id="units"
          name="units"
          defaultValue={settings.units}
          className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm"
        >
          <option value="metric">Metric (°C, km)</option>
          <option value="imperial">Imperial (°F, mi)</option>
        </select>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">Weather location</legend>
        <p className="text-sm text-muted-foreground">
          City to fetch weather for. Leave blank to turn weather off.
        </p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="weatherLocationName">City</Label>
          <Input
            id="weatherLocationName"
            name="weatherLocationName"
            defaultValue={settings.weatherLocation?.name ?? ''}
            placeholder="London"
            autoComplete="off"
          />
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <Label htmlFor="budgets">Weekly budgets</Label>
        <textarea
          id="budgets"
          name="budgets"
          rows={4}
          defaultValue={budgetsText(settings.budgets)}
          placeholder={'openrouter = 20\nanthropic = 100'}
          spellCheck={false}
          className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        <p className="text-sm text-muted-foreground">
          One <code>provider = amount</code> per line. A prepaid balance with a
          budget behaves like a weekly allowance.
        </p>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">Quiet hours</legend>
        <p className="text-sm text-muted-foreground">
          While on, the device keeps showing its last frame between these times
          (in the timezone above) and polls again when they end. Buttons still
          work.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="quietHoursEnabled"
            defaultChecked={settings.quietHours.enabled}
            className="size-4"
          />
          Keep the last frame during quiet hours
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="quietHoursStart">Start</Label>
            <Input
              id="quietHoursStart"
              name="quietHoursStart"
              type="time"
              defaultValue={timeValue(settings.quietHours.startMinute)}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="quietHoursEnd">End</Label>
            <Input
              id="quietHoursEnd"
              name="quietHoursEnd"
              type="time"
              defaultValue={timeValue(settings.quietHours.endMinute)}
              required
            />
          </div>
        </div>
      </fieldset>

      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Saving…' : 'Save settings'}
      </Button>

      {state.ok === 'idle' || state.message === '' ? null : (
        <Alert variant={state.ok ? 'default' : 'destructive'}>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

function budgetsText(budgets: Readonly<Record<string, number>>): string {
  return Object.entries(budgets)
    .map(([provider, amount]) => `${provider} = ${amount}`)
    .join('\n');
}

function timeValue(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
