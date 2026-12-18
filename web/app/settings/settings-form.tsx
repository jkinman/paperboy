'use client';

/**
 * The Settings form (web/SPEC.md → Dashboard screens → Settings).
 *
 * A client component because `useActionState` tracks the submit's pending state
 * and shows the result without a full reload; the work happens in the server
 * action, which is the same module the tests drive.
 */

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
          Schedules and calendar events are read in this timezone.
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
          A coarse location for the weather source. Leave all three blank to
          turn weather off.
        </p>
        <div className="flex flex-col gap-2">
          <Label htmlFor="weatherLocationName">Name</Label>
          <Input
            id="weatherLocationName"
            name="weatherLocationName"
            defaultValue={settings.weatherLocation?.name ?? ''}
            placeholder="London"
            autoComplete="off"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="weatherLocationLatitude">Latitude</Label>
            <Input
              id="weatherLocationLatitude"
              name="weatherLocationLatitude"
              defaultValue={settings.weatherLocation?.latitude ?? ''}
              placeholder="51.5"
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="weatherLocationLongitude">Longitude</Label>
            <Input
              id="weatherLocationLongitude"
              name="weatherLocationLongitude"
              defaultValue={settings.weatherLocation?.longitude ?? ''}
              placeholder="-0.12"
              inputMode="decimal"
              autoComplete="off"
            />
          </div>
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

/** The budgets as the `provider = amount` lines the textarea edits. */
function budgetsText(budgets: Readonly<Record<string, number>>): string {
  return Object.entries(budgets)
    .map(([provider, amount]) => `${provider} = ${amount}`)
    .join('\n');
}
