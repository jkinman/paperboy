'use client';

/**
 * The Reporters screen's create form (web/SPEC.md → Dashboard screens →
 * Reporters). A client component because `useActionState` tracks the submit and
 * shows the freshly minted token, which exists in plaintext only in this
 * response; the work itself happens in the server action.
 */

import { useActionState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { createReporterAction, type CreateReporterFormState } from './actions';

const IDLE: CreateReporterFormState = { status: 'idle' };

export function NewReporterForm() {
  const [state, formAction, pending] = useActionState(
    createReporterAction,
    IDLE,
  );

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">Computer name</Label>
        <Input
          id="name"
          name="name"
          placeholder="Work laptop"
          autoComplete="off"
          maxLength={60}
          required
        />
        <p className="text-sm text-muted-foreground">
          A label so you can tell your computers apart.
        </p>
      </div>
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Creating…' : 'Create token'}
      </Button>
      {state.status === 'created' ? (
        <Alert>
          <AlertDescription className="flex flex-col gap-2">
            <span>
              Token for <strong>{state.name}</strong>. Copy it into the reporter
              on that computer now — it is shown only once.
            </span>
            <code className="break-all rounded-md bg-muted px-2 py-1 font-mono text-xs">
              {state.token}
            </code>
          </AlertDescription>
        </Alert>
      ) : null}
      {state.status === 'error' ? (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}
    </form>
  );
}
