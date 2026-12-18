/**
 * The usage/gauge model (web/SPEC.md → Modules → Usage/gauge model; ticket #23).
 *
 * Everything is observed through one seam: the gauge module's public read/write,
 * which the API test harness exposes as `api.gauges {...}`. A test records
 * readings the way a provider's source would and reads the gauges the widget
 * would see, so the storage rules (coalescing, pruning) and the arithmetic
 * (remaining, burn rate, projection, warning) are asserted as behaviour, never
 * as internals. The clock and the settings are injected, so nothing here reads
 * the wall clock or the network.
 */

import { afterEach, describe, expect, it } from 'vitest';

import type { AllowanceReading, BalanceReading, Reading } from '../src/gauges';
import { createApiHarness, type ApiHarness } from './api-harness';

const open: ApiHarness[] = [];

async function harness(
  options?: Parameters<typeof createApiHarness>[0],
): Promise<ApiHarness> {
  const api = await createApiHarness(options);
  open.push(api);
  return api;
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

/** A Claude-style weekly allowance reading. */
function allowance(
  overrides: Partial<AllowanceReading> & Pick<AllowanceReading, 'at'>,
): AllowanceReading {
  return {
    kind: 'allowance',
    provider: 'anthropic',
    window: 'week',
    label: 'Weekly',
    limit: 100,
    used: 0,
    resetsAt: new Date('2026-01-05T09:00:00.000Z'),
    ...overrides,
  };
}

/** An OpenRouter-style prepaid balance reading. */
function balance(
  overrides: Partial<BalanceReading> & Pick<BalanceReading, 'at'>,
): BalanceReading {
  return {
    kind: 'balance',
    provider: 'openrouter',
    window: 'balance',
    label: 'Balance',
    balance: 0,
    topUp: 0,
    resetsAt: null,
    ...overrides,
  };
}

describe('readings', () => {
  it('coalesces readings closer than five minutes into one per gauge', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T12:00:00.000Z');

    // Two readings four minutes apart are one stored reading: the latest value
    // and instant win.
    await api.gauges.record([
      allowance({ at: new Date('2026-01-01T10:00:00.000Z'), used: 10 }),
      allowance({ at: new Date('2026-01-01T10:04:00.000Z'), used: 12 }),
    ]);
    const first = await api.gauges.readings('anthropic.week');
    expect(first).toHaveLength(1);
    expect(first[0]?.at.toISOString()).toBe('2026-01-01T10:04:00.000Z');
    expect((first[0] as AllowanceReading).used).toBe(12);

    // A reading one minute later still coalesces...
    await api.gauges.record([
      allowance({ at: new Date('2026-01-01T10:05:00.000Z'), used: 14 }),
    ]);
    expect(await api.gauges.readings('anthropic.week')).toHaveLength(1);

    // ...but five minutes after the stored one starts a new reading.
    await api.gauges.record([
      allowance({ at: new Date('2026-01-01T10:10:00.000Z'), used: 16 }),
    ]);
    const second = await api.gauges.readings('anthropic.week');
    expect(second.map((reading) => reading.at.toISOString())).toEqual([
      '2026-01-01T10:05:00.000Z',
      '2026-01-01T10:10:00.000Z',
    ]);
  });

  it('prunes readings older than ninety days', async () => {
    const api = await harness();
    api.clock.set('2026-04-15T00:00:00.000Z');

    await api.gauges.record([
      allowance({ at: new Date('2026-01-14T00:00:00.000Z'), used: 1 }), // 91 days old
      allowance({ at: new Date('2026-01-16T00:00:00.000Z'), used: 2 }), // 89 days old
      allowance({ at: new Date('2026-04-15T00:00:00.000Z'), used: 3 }),
    ]);

    const kept = await api.gauges.readings('anthropic.week');
    expect(kept.map((reading) => reading.at.toISOString())).toEqual([
      '2026-01-16T00:00:00.000Z',
      '2026-04-15T00:00:00.000Z',
    ]);
  });
});

describe('burn rate and projection', () => {
  it('computes them from recent readings and warns when empty lands before the reset', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T03:00:00.000Z');

    await api.gauges.record([
      allowance({ at: new Date('2026-01-01T00:00:00.000Z'), used: 20 }), // remaining 80
      allowance({ at: new Date('2026-01-01T02:00:00.000Z'), used: 32 }), // remaining 68
    ]);

    const gauge = (await api.gauges.read()).find(
      (candidate) => candidate.id === 'anthropic.week',
    );
    // 12 units over 2 hours is 6 an hour; 68 remaining lasts 11h20m.
    expect(gauge?.capacity).toBe(100);
    expect(gauge?.remaining).toBe(68);
    expect(gauge?.burnRate).toBeCloseTo(6, 10);
    expect(gauge?.projection?.toISOString()).toBe('2026-01-01T13:20:00.000Z');
    expect(gauge?.resetsAt?.toISOString()).toBe('2026-01-05T09:00:00.000Z');
    expect(gauge?.warning).toBe(true);
  });

  it('does not warn when the projection lands after the reset', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T03:00:00.000Z');

    await api.gauges.record([
      allowance({ at: new Date('2026-01-01T00:00:00.000Z'), used: 20 }), // remaining 80
      allowance({ at: new Date('2026-01-01T02:00:00.000Z'), used: 21 }), // remaining 79
    ]);

    const gauge = (await api.gauges.read())[0];
    // Half a unit an hour: 158 hours from the last reading, past the reset.
    expect(gauge?.burnRate).toBeCloseTo(0.5, 10);
    expect(gauge?.projection?.toISOString()).toBe('2026-01-07T16:00:00.000Z');
    expect(gauge?.warning).toBe(false);
  });

  it('ignores readings from a previous reset window', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T03:00:00.000Z');

    await api.gauges.record([
      // The old window ended at 01:00; its drop to 5 must not skew the rate.
      allowance({
        at: new Date('2026-01-01T00:30:00.000Z'),
        used: 95,
        resetsAt: new Date('2026-01-01T01:00:00.000Z'),
      }),
      allowance({
        at: new Date('2026-01-01T01:30:00.000Z'),
        used: 10,
        resetsAt: new Date('2026-01-08T01:00:00.000Z'),
      }),
      allowance({
        at: new Date('2026-01-01T02:30:00.000Z'),
        used: 16,
        resetsAt: new Date('2026-01-08T01:00:00.000Z'),
      }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.remaining).toBe(84);
    expect(gauge?.burnRate).toBeCloseTo(6, 10);
  });
});

describe('balances', () => {
  it('measures a balance with a budget as an allowance resetting Monday in the settings timezone', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T13:00:00.000Z');
    await api.settings.write({
      timezone: 'Europe/London',
      budgets: { openrouter: 20 },
    });

    await api.gauges.record([
      balance({ at: new Date('2026-01-01T00:00:00.000Z'), balance: 20, topUp: 20 }),
      balance({ at: new Date('2026-01-01T12:00:00.000Z'), balance: 18, topUp: 20 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.kind).toBe('balance');
    expect(gauge?.capacity).toBe(20);
    expect(gauge?.remaining).toBe(18);
    // 2 over 12h is 1/6 an hour; 18 lasts 108h, past Monday's reset.
    expect(gauge?.burnRate).toBeCloseTo(1 / 6, 10);
    expect(gauge?.projection?.toISOString()).toBe('2026-01-06T00:00:00.000Z');
    expect(gauge?.resetsAt?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
    expect(gauge?.warning).toBe(false);
  });

  it('resets Monday at local midnight across a daylight-saving change', async () => {
    const api = await harness();
    api.clock.set('2026-06-01T12:00:00.000Z'); // a Monday, British Summer Time
    await api.settings.write({
      timezone: 'Europe/London',
      budgets: { openrouter: 20 },
    });

    await api.gauges.record([
      balance({ at: new Date('2026-06-01T11:00:00.000Z'), balance: 20, topUp: 20 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    // Next Monday 00:00 London is 23:00Z the day before, not midnight UTC.
    expect(gauge?.resetsAt?.toISOString()).toBe('2026-06-07T23:00:00.000Z');
  });

  it('measures a balance without a budget against the last top-up, with no reset', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T13:00:00.000Z');

    await api.gauges.record([
      balance({ at: new Date('2026-01-01T00:00:00.000Z'), balance: 20, topUp: 20 }),
      balance({ at: new Date('2026-01-01T12:00:00.000Z'), balance: 15, topUp: 20 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.capacity).toBe(20);
    expect(gauge?.remaining).toBe(15);
    expect(gauge?.resetsAt).toBeNull();
    expect(gauge?.warning).toBe(false);
  });

  it('reads the last top-up from the history, not the key cap, when a rise is seen', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T13:00:00.000Z');

    await api.gauges.record([
      // The source's `topUp` is the key's cap (100), but the only top-up the
      // history shows is to 20: the gauge is measured against that.
      balance({ at: new Date('2026-01-01T00:00:00.000Z'), balance: 5, topUp: 100 }),
      balance({ at: new Date('2026-01-01T06:00:00.000Z'), balance: 20, topUp: 100 }),
      balance({ at: new Date('2026-01-01T12:00:00.000Z'), balance: 15, topUp: 100 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.capacity).toBe(20);
    expect(gauge?.remaining).toBe(15);
  });

  it('falls back to the source cap when the history never rises', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T13:00:00.000Z');

    await api.gauges.record([
      // Nothing in the history was a top-up, so the key's cap is the only size
      // the gauge can use.
      balance({ at: new Date('2026-01-01T00:00:00.000Z'), balance: 40, topUp: 100 }),
      balance({ at: new Date('2026-01-01T12:00:00.000Z'), balance: 30, topUp: 100 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.capacity).toBe(100);
    expect(gauge?.remaining).toBe(30);
  });

  it('never shows more remaining than the gauge holds', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T13:00:00.000Z');
    await api.settings.write({ budgets: { openrouter: 20 } });

    await api.gauges.record([
      // Topped up over the budget: the gauge reads full, not over.
      balance({ at: new Date('2026-01-01T12:00:00.000Z'), balance: 30, topUp: 30 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.capacity).toBe(20);
    expect(gauge?.remaining).toBe(20);
  });

  it('measures the burn rate from after the last top-up', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T19:00:00.000Z');

    await api.gauges.record([
      balance({ at: new Date('2026-01-01T00:00:00.000Z'), balance: 10, topUp: 20 }),
      // A top-up raises the balance; the drop before it must not count.
      balance({ at: new Date('2026-01-01T06:00:00.000Z'), balance: 20, topUp: 20 }),
      balance({ at: new Date('2026-01-01T18:00:00.000Z'), balance: 18, topUp: 20 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    // 2 over the 12 hours since the top-up is 1/6 an hour.
    expect(gauge?.burnRate).toBeCloseTo(1 / 6, 10);
    expect(gauge?.projection?.toISOString()).toBe('2026-01-06T06:00:00.000Z');
  });
});

describe('adding a provider', () => {
  it('needs only a new source emitting readings, with no model or widget change', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T13:00:00.000Z');

    const xai: Reading = allowance({
      provider: 'xai',
      window: 'week',
      label: 'Weekly',
      at: new Date('2026-01-01T12:00:00.000Z'),
      used: 40,
    });
    await api.gauges.record([
      xai,
      balance({ at: new Date('2026-01-01T12:00:00.000Z'), balance: 12, topUp: 20 }),
    ]);

    const gauges = await api.gauges.read();
    expect(gauges.map((gauge) => gauge.id)).toEqual([
      'openrouter.balance',
      'xai.week',
    ]);
    expect(gauges[0]?.remaining).toBe(12);
    expect(gauges[1]?.remaining).toBe(60);
  });

  it('has no gauges before any reading arrives', async () => {
    const api = await harness();
    expect(await api.gauges.read()).toEqual([]);
  });

  it('reaches the device as a new frame on the next poll', async () => {
    const api = await harness();

    const first = await api.device().getFrame();
    expect(first.status).toBe(200);

    api.clock.advance(60_000);
    await api.gauges.record([
      allowance({ at: api.clock.now(), used: 20 }),
    ]);

    // A new reading changes the frame's inputs, so the poll is not a 304.
    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });
    expect(second.status).toBe(200);
    expect(second.etag).not.toBe(first.etag);
  });
});
