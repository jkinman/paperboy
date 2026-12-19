/**
 * The emulator panel's server render (web/SPEC.md → Device emulator).
 *
 * The panel is a client component, but Next renders it once on the server
 * before hydrating it in the browser. Its device reads its hardware id and its
 * stored device id from browser storage (and mints an `emu-…` id with
 * `crypto.randomUUID`), which the server does not have; if the first client
 * render used those values React would report a hydration mismatch. This test
 * renders the panel the way the server does — twice, on its own — and proves the
 * two renders are identical and carry no generated hardware id.
 */

import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { EmulatorPanel } from '../app/emulator/emulator-panel';
import { createEmulator, memoryStorage } from '../src/emulator/device';

describe('emulator panel server render', () => {
  it('is the same on every render and contains no generated hardware id', () => {
    const first = renderToString(<EmulatorPanel hwId="emu-test-1" />);
    const second = renderToString(<EmulatorPanel hwId="emu-test-1" />);

    // A random hardware id (the old bug) made these two differ.
    expect(first).toBe(second);
    // The server has no storage and no random id, so none may appear.
    expect(first).not.toContain('emu-');
    // The emulator has not started, so its device id is still unset.
    expect(first).toContain('—');
    // No tab guard has been acquired yet, so no tab-specific notice appears.
    expect(first).not.toContain('already open in another tab');
  });

  it('starts from a storage-free snapshot that a first client render can match', () => {
    const emulator = createEmulator({
      storage: memoryStorage(),
      hwId: 'emu-test-1',
      fetch: async () => new Response(null),
    });

    // Before the emulator starts, both snapshots are the same storage-free state.
    expect(emulator.getServerSnapshot()).toBe(emulator.getState());
    expect(emulator.getServerSnapshot().hwId).toBe('');
    expect(emulator.getServerSnapshot().deviceId).toBeNull();
    expect(JSON.stringify(emulator.getServerSnapshot())).not.toContain('emu-');
    expect(emulator.getServerTabState()).toEqual({
      status: 'idle',
      holderId: null,
    });
  });
});
