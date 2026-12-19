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

describe('the latest reading per gauge', () => {
  it('replaces the stored reading on every push', async () => {
    const api = await harness();

    await api.gauges.record([
      allowance({ at: new Date('2026-01-01T10:00:00.000Z'), used: 10 }),
    ]);
    expect((await api.gauges.read())[0]?.remaining).toBe(90);

    await api.gauges.record([
      allowance({ at: new Date('2026-01-01T10:01:00.000Z'), used: 24 }),
    ]);

    const gauges = await api.gauges.read();
    expect(gauges).toHaveLength(1);
    expect(gauges[0]?.remaining).toBe(76);
    expect(gauges[0]?.at.toISOString()).toBe('2026-01-01T10:01:00.000Z');
  });

  it('keeps one reading per gauge, not per push', async () => {
    const api = await harness();

    await api.gauges.record([
      allowance({ at: new Date('2026-01-01T10:00:00.000Z'), used: 10 }),
      balance({ at: new Date('2026-01-01T10:00:00.000Z'), balance: 12, topUp: 20 }),
    ]);
    expect(await api.gauges.read()).toHaveLength(2);
  });
});

describe('allowances', () => {
  it('show remaining against the limit and the reset from the reading', async () => {
    const api = await harness();

    await api.gauges.record([
      allowance({
        at: new Date('2026-01-01T02:00:00.000Z'),
        used: 32,
        resetsAt: new Date('2026-01-05T09:00:00.000Z'),
      }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.capacity).toBe(100);
    expect(gauge?.remaining).toBe(68);
    expect(gauge?.resetsAt?.toISOString()).toBe('2026-01-05T09:00:00.000Z');
  });
});

describe('balances', () => {
  it('measure a balance with a budget as an allowance resetting Monday in the settings timezone', async () => {
    const api = await harness();
    api.clock.set('2026-01-01T13:00:00.000Z');
    await api.settings.write({
      timezone: 'Europe/London',
      budgets: { openrouter: 20 },
    });

    await api.gauges.record([
      balance({ at: new Date('2026-01-01T12:00:00.000Z'), balance: 18, topUp: 20 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.kind).toBe('balance');
    expect(gauge?.capacity).toBe(20);
    expect(gauge?.remaining).toBe(18);
    expect(gauge?.resetsAt?.toISOString()).toBe('2026-01-05T00:00:00.000Z');
  });

  it('reset Monday at local midnight across a daylight-saving change', async () => {
    const api = await harness();
    api.clock.set('2026-06-01T12:00:00.000Z');
    await api.settings.write({
      timezone: 'Europe/London',
      budgets: { openrouter: 20 },
    });

    await api.gauges.record([
      balance({ at: new Date('2026-06-01T11:00:00.000Z'), balance: 20, topUp: 20 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.resetsAt?.toISOString()).toBe('2026-06-07T23:00:00.000Z');
  });

  it('measure a balance without a budget against its top-up, with no reset', async () => {
    const api = await harness();

    await api.gauges.record([
      balance({ at: new Date('2026-01-01T12:00:00.000Z'), balance: 15, topUp: 20 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.capacity).toBe(20);
    expect(gauge?.remaining).toBe(15);
    expect(gauge?.resetsAt).toBeNull();
  });

  it('never show more remaining than the gauge holds', async () => {
    const api = await harness();
    await api.settings.write({ budgets: { openrouter: 20 } });

    await api.gauges.record([
      balance({ at: new Date('2026-01-01T12:00:00.000Z'), balance: 30, topUp: 30 }),
    ]);

    const gauge = (await api.gauges.read())[0];
    expect(gauge?.capacity).toBe(20);
    expect(gauge?.remaining).toBe(20);
  });
});

describe('adding a provider', () => {
  it('needs only a new source emitting readings, with no model or widget change', async () => {
    const api = await harness();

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

    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });
    expect(second.status).toBe(200);
    expect(second.etag).not.toBe(first.etag);
  });
});
