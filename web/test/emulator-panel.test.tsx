import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { EmulatorPanel } from '../app/emulator/emulator-panel';
import { createEmulator, memoryStorage } from '../src/emulator/device';

describe('emulator panel server render', () => {
  it('is the same on every render and contains no generated hardware id', () => {
    const first = renderToString(<EmulatorPanel hwId="emu-test-1" />);
    const second = renderToString(<EmulatorPanel hwId="emu-test-1" />);

    expect(first).toBe(second);
    expect(first).not.toContain('emu-');
    expect(first).toContain('—');
    expect(first).not.toContain('already open in another tab');
  });

  it('starts from a storage-free snapshot that a first client render can match', () => {
    const emulator = createEmulator({
      storage: memoryStorage(),
      hwId: 'emu-test-1',
      fetch: async () => new Response(null),
    });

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
