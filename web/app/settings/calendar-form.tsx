'use client';

import { useActionState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { addCalendarAction, type SettingsActionState } from './actions';

const IDLE: SettingsActionState = { ok: 'idle' };

export function AddCalendarForm() {
  const [state, formAction, pending] = useActionState(addCalendarAction, IDLE);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="calendar-url">Calendar link</Label>
        <Input
          id="calendar-url"
          name="url"
          placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
          autoComplete="off"
          spellCheck={false}
          required
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="calendar-name">Name (optional)</Label>
        <Input
          id="calendar-name"
          name="name"
          placeholder="Uses the calendar’s own name when blank"
          autoComplete="off"
        />
      </div>
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Checking link…' : 'Add calendar'}
      </Button>
      {state.ok === 'idle' || state.message === '' ? null : (
        <Alert variant={state.ok ? 'default' : 'destructive'}>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}
