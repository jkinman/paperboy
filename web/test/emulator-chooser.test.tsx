/**
 * The emulator chooser's pure record/name resolution (ticket #103; web/SPEC.md
 * → Device emulator).
 *
 * `/emulator` reads the emulator records saved in this browser and resolves
 * each one's dashboard Device name from the owner's Device list, keyed by
 * hardware id. These tests drive that matching directly with plain values: saved
 * records, paired/unpaired state, a renamed Device and an emulator with no
 * matching dashboard Device.
 */

import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  EmulatorChooser,
  EmulatorChooserCard,
} from '../app/emulator/emulator-chooser';
import { memoryStorage } from '../src/browser-device/core';
import {
  CHOOSER_FALLBACK_NAME,
  createNewEmulatorPath,
  loadEmulatorChoices,
  resolveEmulatorChoices,
  type DashboardDeviceName,
} from '../src/emulator/chooser';
import { createEmulator } from '../src/emulator/device';
import {
  createEmulatorRegistry,
  emulatorEntryState,
  isEmulatorHwId,
  type EmulatorRecord,
} from '../src/emulator/registry';
import { createFakeTimers } from './fake-timers';

/** A saved record as localStorage holds it, with overrides for the fields under test. */
function record(
  hwId: string,
  overrides: Partial<Omit<EmulatorRecord, 'hwId'>> = {},
): EmulatorRecord {
  return {
    hwId,
    createdAt: 1_000,
    token: null,
    deviceId: null,
    etag: null,
    ...overrides,
  };
}

describe('emulator chooser resolution', () => {
  it('resolves dashboard Device names by hardware id and reports paired state', () => {
    const records = [
      record('emu-alpha', {
        createdAt: 1_000,
        token: 'token-alpha',
        deviceId: 'device-alpha',
        etag: '"etag-alpha"',
      }),
      record('emu-beta', { createdAt: 2_000, token: null }),
    ];
    const devices: DashboardDeviceName[] = [
      { hwId: 'emu-beta', name: 'Kitchen' },
      { hwId: 'emu-alpha', name: 'Desk' },
      { hwId: 'display-profile', name: 'Browser display' },
      { hwId: null, name: 'Hardware without an id' },
    ];

    expect(resolveEmulatorChoices(records, devices)).toEqual([
      { hwId: 'emu-alpha', name: 'Desk', paired: true },
      { hwId: 'emu-beta', name: 'Kitchen', paired: false },
    ]);
  });

  it('uses the latest dashboard name when a Device is renamed', () => {
    const records = [record('emu-alpha', { token: 'token-alpha' })];
    const before: DashboardDeviceName[] = [{ hwId: 'emu-alpha', name: 'Desk' }];
    const after: DashboardDeviceName[] = [
      { hwId: 'emu-alpha', name: 'Kitchen' },
    ];

    expect(resolveEmulatorChoices(records, before)[0]?.name).toBe('Desk');
    expect(resolveEmulatorChoices(records, after)[0]?.name).toBe('Kitchen');
  });

  it('falls back cleanly when the dashboard Device is unknown or unnamed', () => {
    const records = [
      record('emu-unknown', { token: 'token-unknown' }),
      record('emu-blank', { token: null }),
      record('emu-spaced', { token: null }),
    ];
    const devices: DashboardDeviceName[] = [
      { hwId: 'emu-blank', name: '   ' },
      { hwId: 'emu-spaced', name: '  Office  ' },
    ];

    expect(resolveEmulatorChoices(records, devices)).toEqual([
      {
        hwId: 'emu-unknown',
        name: CHOOSER_FALLBACK_NAME,
        paired: true,
      },
      { hwId: 'emu-blank', name: CHOOSER_FALLBACK_NAME, paired: false },
      { hwId: 'emu-spaced', name: 'Office', paired: false },
    ]);
  });

  it('has an empty list when no emulator is saved in this browser', () => {
    expect(resolveEmulatorChoices([], [{ hwId: 'emu-a', name: 'Desk' }])).toEqual(
      [],
    );
  });

  it('reads saved records from browser storage before matching dashboard names', () => {
    const storage = memoryStorage();
    const registry = createEmulatorRegistry(storage, () => 1_000);
    registry.ensure('emu-alpha');
    registry.ensure('emu-beta');
    registry.storageFor('emu-alpha').set('token', 'token-alpha');

    expect(
      loadEmulatorChoices(storage, [
        { hwId: 'emu-beta', name: 'Kitchen' },
        { hwId: 'emu-alpha', name: 'Desk' },
      ]),
    ).toEqual([
      { hwId: 'emu-alpha', name: 'Desk', paired: true },
      { hwId: 'emu-beta', name: 'Kitchen', paired: false },
    ]);

    expect(loadEmulatorChoices(memoryStorage(), [])).toEqual([]);
  });
});

describe('new emulator navigation', () => {
  it('mints and saves a fresh tokenless emulator at its /emulator/<hwId> URL', () => {
    const storage = memoryStorage();
    const first = createNewEmulatorPath(storage);
    const second = createNewEmulatorPath(storage);

    const firstId = first.replace('/emulator/', '');
    const secondId = second.replace('/emulator/', '');
    expect(first).toMatch(/^\/emulator\/emu-/);
    expect(isEmulatorHwId(firstId)).toBe(true);
    expect(isEmulatorHwId(secondId)).toBe(true);
    expect(first).not.toBe(second);

    const registry = createEmulatorRegistry(storage);
    for (const hwId of [firstId, secondId]) {
      expect(registry.get(hwId)).toMatchObject({
        hwId,
        token: null,
        deviceId: null,
        etag: null,
      });
      expect(emulatorEntryState(storage, hwId)).toBe('stored');
    }
  });

  it('enters normal pairing at a URL created by New emulator', async () => {
    const storage = memoryStorage();
    const path = createNewEmulatorPath(storage);
    const hwId = path.replace('/emulator/', '');
    const requests: string[] = [];
    const timers = createFakeTimers();
    const emulator = createEmulator({
      storage,
      hwId,
      timers,
      fetch: async (input) => {
        requests.push(input);
        return new Response(
          JSON.stringify({ pairingCode: 'ABC234', expiresS: 900 }),
          {
            status: 202,
            headers: { 'content-type': 'application/json' },
          },
        );
      },
    });

    await emulator.start();

    expect(requests).toEqual(['/api/v1/devices/pair']);
    const state = emulator.getState();
    expect(state.phase).toBe('pairing');
    expect(state.hwId).toBe(hwId);
    expect(state.pairingCode).toBe('ABC234');
    emulator.stop();
  });
});

describe('emulator chooser server render', () => {
  it('is deterministic and never reads saved emulators during render', () => {
    const devices: DashboardDeviceName[] = [
      { hwId: 'emu-alpha', name: 'Desk' },
    ];
    const first = renderToString(<EmulatorChooser devices={devices} />);
    const second = renderToString(<EmulatorChooser devices={devices} />);

    expect(first).toBe(second);
    // Saved records live in localStorage, which the server does not have.
    expect(first).not.toContain('emu-');
    expect(first).not.toContain('Desk');
    expect(first).toContain('New emulator');
  });

  it('lists each saved emulator with its name, hwId, state and URL', () => {
    const html = renderToString(
      <EmulatorChooserCard
        choices={[
          { hwId: 'emu-alpha', name: 'Desk', paired: true },
          {
            hwId: 'emu-beta',
            name: CHOOSER_FALLBACK_NAME,
            paired: false,
          },
        ]}
        onNew={() => {}}
      />,
    );

    expect(html).toContain('Desk');
    expect(html).toContain('emu-alpha');
    expect(html).toContain('href="/emulator/emu-alpha"');
    expect(html).toContain('Paired');
    expect(html).toContain(CHOOSER_FALLBACK_NAME);
    expect(html).toContain('emu-beta');
    expect(html).toContain('href="/emulator/emu-beta"');
    expect(html).toContain('Unpaired');
  });

  it('explains when no emulator has been saved yet', () => {
    const html = renderToString(
      <EmulatorChooserCard choices={[]} onNew={() => {}} />,
    );

    expect(html).toContain('No saved emulators yet');
  });
});
