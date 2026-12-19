'use client';

/**
 * Bare `/emulator` starts a fresh emulator and sends the browser to its
 * addressable URL, `/emulator/<emu-hwId>` (ticket #99; the chooser comes
 * later). The id is minted only after mount, never during the server render, so
 * server and client markup agree and each visit gets a new id.
 */

import { useEffect, useRef } from 'react';

import { emulatorPath, newEmulatorHwId } from '@/emulator/registry';

export function NewEmulatorRedirect() {
  const started = useRef(false);

  useEffect(() => {
    if (started.current) {
      return;
    }
    started.current = true;
    window.location.replace(emulatorPath(newEmulatorHwId()));
  }, []);

  return (
    <p className="text-sm text-muted-foreground">Starting a new emulator…</p>
  );
}
