'use client';

/**
 * The Devices page's pair-by-code form (web/SPEC.md → Dashboard screens →
 * Devices). A client component because `useActionState` tracks the submit's
 * pending state and shows the result without a full reload; the work itself
 * happens in the server action.
 */

import { useActionState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { pairDeviceAction, type PairFormState } from './actions';

const IDLE: PairFormState = { ok: 'idle' };

export function PairDeviceForm() {
  const [state, formAction, pending] = useActionState(
    pairDeviceAction,
    IDLE,
  );

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="code">Pairing code</Label>
        <Input
          id="code"
          name="code"
          placeholder="K7PM2Q"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={12}
          required
          className="font-mono text-lg uppercase tracking-[0.3em]"
        />
        <p className="text-sm text-muted-foreground">
          The six-character code shown on the device.
        </p>
      </div>
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Pairing…' : 'Pair device'}
      </Button>
      {state.ok === true ? (
        <Alert>
          <AlertDescription>
            Code accepted. The device will appear here once it connects.
          </AlertDescription>
        </Alert>
      ) : null}
      {state.ok === false ? (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}
    </form>
  );
}
