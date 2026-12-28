'use client';

import type * as React from 'react';
import { useFormStatus } from 'react-dom';

import { Button } from '@/components/ui/button';

export function SubmitButton({
  disabled,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'type'>) {
  const { pending } = useFormStatus();
  return (
    <Button {...props} type="submit" disabled={disabled === true || pending} aria-busy={pending}>
      {children}
    </Button>
  );
}
