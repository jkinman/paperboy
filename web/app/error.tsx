'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export default function ErrorPage({
  error,
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-16">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <Alert variant="destructive">
        <AlertDescription>
          The server could not finish that request. Try again, and if it keeps happening check the
          Sources page and the server logs
          {error.digest === undefined ? '.' : ` for error ${error.digest}.`}
        </AlertDescription>
      </Alert>
      <div className="flex gap-2">
        <Button type="button" onClick={reset}>
          Try again
        </Button>
        <Button type="button" variant="outline" onClick={() => window.location.assign('/dashboard')}>
          Go to the dashboard
        </Button>
      </div>
    </main>
  );
}
