import { describe, expect, it } from 'vitest';

import {
  HEADERS,
  buttonRequestSchema,
  pairRequestSchema,
  pairResponseSchema,
  statusSchema,
} from '../src/index';

describe('pair', () => {
  it('accepts the request a device posts', () => {
    const result = pairRequestSchema.safeParse({
      hwId: 'e0:5a:1b:2c:3d:4e',
      fw: '0.1.0',
      panel: 'uc8179-800x480',
    });

    expect(result.success).toBe(true);
  });

  it('rejects an unknown panel', () => {
    const result = pairRequestSchema.safeParse({
      hwId: 'e0:5a:1b:2c:3d:4e',
      fw: '0.1.0',
      panel: 'some-other-panel',
    });

    expect(result.success).toBe(false);
  });

  it('accepts the 202 body that carries a pairing code', () => {
    const result = pairResponseSchema.safeParse({
      pairingCode: 'ABC234',
      expiresS: 900,
    });

    expect(result.success).toBe(true);
  });

  it('accepts the 200 body that carries the device credentials', () => {
    const result = pairResponseSchema.safeParse({
      deviceId: 'dev_01H',
      token: 'b3f1c0',
    });

    expect(result.success).toBe(true);
  });

  it('rejects a pairing code that is not six characters', () => {
    const result = pairResponseSchema.safeParse({
      pairingCode: 'ABC23',
      expiresS: 900,
    });

    expect(result.success).toBe(false);
  });
});

describe('status', () => {
  const report = {
    fw: '0.1.0',
    awakeMs: 2_400,
    wakes: 17,
    resetReason: 'ESP_RST_DEEPSLEEP',
    rssi: -62,
    heapFree: 120_000,
    refreshCounts: { full: 3, fast: 5, partial: 40 },
  };

  it('accepts a full status report', () => {
    expect(statusSchema.safeParse(report).success).toBe(true);
  });

  it('accepts an optional lastError', () => {
    const result = statusSchema.safeParse({
      ...report,
      lastError: 'EINVAL frame length',
    });

    expect(result.success).toBe(true);
  });

  it('rejects a report missing a refresh counter', () => {
    const result = statusSchema.safeParse({
      ...report,
      refreshCounts: { full: 3, fast: 5 },
    });

    expect(result.success).toBe(false);
  });

  it('accepts optional batteryMv and log lines', () => {
    const result = statusSchema.safeParse({
      ...report,
      batteryMv: 3_720,
      log: ['wifi up 812ms', 'frame 304'],
    });

    expect(result.success).toBe(true);
  });

  it('rejects a report missing awakeMs', () => {
    const { awakeMs: _awakeMs, ...incomplete } = report;
    expect(statusSchema.safeParse(incomplete).success).toBe(false);
  });

  it('rejects a report missing resetReason', () => {
    const { resetReason: _resetReason, ...incomplete } = report;
    expect(statusSchema.safeParse(incomplete).success).toBe(false);
  });
});

describe('button', () => {
  it('accepts next', () => {
    expect(buttonRequestSchema.safeParse({ key: 'next' }).success).toBe(true);
  });

  it('accepts mode', () => {
    expect(buttonRequestSchema.safeParse({ key: 'mode' }).success).toBe(true);
  });

  it('rejects a key that is not part of protocol v1', () => {
    expect(buttonRequestSchema.safeParse({ key: 'reset' }).success).toBe(false);
  });
});

describe('headers', () => {
  it('names every X-Paperboy header in protocol v1', () => {
    expect(HEADERS.format).toBe('X-Paperboy-Format');
    expect(HEADERS.refresh).toBe('X-Paperboy-Refresh');
    expect(HEADERS.window).toBe('X-Paperboy-Window');
    expect(HEADERS.next).toBe('X-Paperboy-Next');
    expect(HEADERS.fw).toBe('X-Paperboy-Fw');
    expect(HEADERS.sha256).toBe('X-Paperboy-Sha256');
  });

  it('has no header missing the X-Paperboy- prefix', () => {
    for (const name of Object.values(HEADERS)) {
      expect(name.startsWith('X-Paperboy-')).toBe(true);
    }
  });
});
