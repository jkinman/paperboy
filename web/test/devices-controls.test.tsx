import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DeviceControls } from '../app/devices/device-controls';
import type { DeviceSummary } from '../src/dashboard/devices';

function summary(overrides: Partial<DeviceSummary> = {}): DeviceSummary {
  return {
    id: 'dev',
    name: 'Desk',
    hwId: 'dev',
    kind: 'hardware',
    kindLabel: null,
    showsHardwareTelemetry: true,
    emulatorHref: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    lastSeenAt: null,
    nextPollSeconds: 60,
    mode: 'pinned',
    dwellSeconds: 300,
    activeLayoutId: null,
    layouts: [],
    badge: true,
    status: null,
    lastStatusAt: null,
    online: false,
    thumbnail: null,
    viewLinks: [],
    ...overrides,
  };
}

const layoutOptions = [
  { id: 'home', name: 'Home' },
  { id: 'work', name: 'Work' },
  { id: 'extra', name: 'Extra' },
];

describe('Devices card controls', () => {
  it('lists the device layouts in order with one dwell input and an Add layout picker', () => {
    const html = renderToString(
      <DeviceControls
        device={summary({
          layouts: [
            {
              layoutId: 'work',
              layoutName: 'Work',
              position: 0,
            },
            {
              layoutId: 'home',
              layoutName: 'Home',
              position: 1,
            },
          ],
        })}
        layouts={layoutOptions}
      />,
    );

    expect(html.indexOf('Work')).toBeLessThan(html.indexOf('Home'));
    expect(html).toContain('Current');
    expect(html).not.toContain('Show now');
    expect(html.match(/name="dwellSeconds"/g)).toHaveLength(1);
    expect(html).toContain('value="300"');
    expect(html).toContain('Add layout');
    expect(html).not.toContain("Rotation's first");
    expect(html).not.toMatch(/rotation/i);
    expect(html).toMatch(/<option value="extra"[^>]*>Extra<\/option>/);
    expect(html).not.toContain('<option value="work"');
    expect(html).not.toContain('<option value="home"');
  });

  it('says there are no layouts yet and that the device shows Hello', () => {
    const html = renderToString(
      <DeviceControls device={summary()} layouts={layoutOptions} />,
    );

    expect(html).toContain('No layouts yet');
    expect(html).toContain('Hello');
    expect(html).not.toContain('Show now');
    expect(html).toContain('Add layout');
    expect(html).not.toContain("Rotation's first");
  });

  it('explains when every layout is already on the device', () => {
    const html = renderToString(
      <DeviceControls
        device={summary({
          layouts: [
            {
              layoutId: 'home',
              layoutName: 'Home',
              position: 0,
            },
          ],
        })}
        layouts={[{ id: 'home', name: 'Home' }]}
      />,
    );

    expect(html).toContain('All layouts are already on this device');
  });
});
