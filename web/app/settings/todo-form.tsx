'use client';

import { useActionState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { addTodoAction, type SettingsActionState } from './actions';

const IDLE: SettingsActionState = { ok: 'idle' };

export function AddTodoForm() {
  const [state, formAction, pending] = useActionState(addTodoAction, IDLE);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="todo-url">Google Doc or Sheet link</Label>
        <Input
          id="todo-url"
          name="url"
          placeholder="https://docs.google.com/document/d/…/edit"
          autoComplete="off"
          spellCheck={false}
          required
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="todo-name">Name (optional)</Label>
        <Input
          id="todo-name"
          name="name"
          placeholder="House list"
          autoComplete="off"
        />
      </div>
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Checking link…' : 'Add link'}
      </Button>
      {state.ok === 'idle' || state.message === '' ? null : (
        <Alert variant={state.ok ? 'default' : 'destructive'}>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}
