/**
 * Device pairing (ticket #5, protocol/SPEC.md → Lifecycle → Pair).
 *
 * Every test acts as two parties through the API seam: a device posting to
 * `POST /api/v1/devices/pair`, and the owner invoking the dashboard's claim (or
 * remove) action, exactly as web/SPEC.md's Testing Decisions describe. The
 * device then polls `GET /frame` to prove the token it was handed works.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { hashToken } from '../src/device/tokens';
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

/** A fresh unit asking to pair, with firmware and the only panel v1 allows. */
const A_DEVICE = {
  hwId: 'hw-00aa11bb',
  fw: '0.1.0',
  panel: 'uc8179-800x480',
} as const;

/** Waits for the device's pairing code, failing the test if it is paired. */
async function waitForCode(api: ApiHarness): Promise<string> {
  const attempt = await api.pair(A_DEVICE);
  expect(attempt.status).toBe(202);
  expect(attempt.pairingCode).toBeDefined();
  return attempt.pairingCode!;
}

describe('POST /api/v1/devices/pair', () => {
  it('shows a waiting device a six-character code that expires in 15 minutes', async () => {
    const api = await harness();

    const attempt = await api.pair(A_DEVICE);

    expect(attempt.status).toBe(202);
    expect(attempt.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(attempt.expiresS).toBe(900);
  });

  it('returns the same code when the waiting device posts again', async () => {
    const api = await harness();
    const first = await waitForCode(api);

    api.clock.advance(5_000);
    const second = await api.pair(A_DEVICE);

    expect(second.status).toBe(202);
    expect(second.pairingCode).toBe(first);
    // The wait is against the original code's clock, not a fresh 15 minutes.
    expect(second.expiresS).toBe(895);
  });

  it('gives each hwId its own code', async () => {
    const api = await harness();

    const first = await waitForCode(api);
    const other = await api.pair({ ...A_DEVICE, hwId: 'hw-cc33dd44' });

    expect(other.status).toBe(202);
    expect(other.pairingCode).not.toBe(first);
  });

  it('hands the device a working token on its next post once the code is claimed', async () => {
    const api = await harness();
    const code = await waitForCode(api);

    expect(await api.dashboard.claim(code)).toEqual({ ok: true });

    const paired = await api.pair(A_DEVICE);
    expect(paired.status).toBe(200);
    expect(paired.deviceId).toBeTruthy();
    expect(paired.token).toBeTruthy();

    // The token is what every later request authenticates with.
    const frame = await api.device({ token: paired.token! }).getFrame();
    expect(frame.status).toBe(200);
  });

  it('delivers the token once: a device that already paired is not handed it again', async () => {
    const api = await harness();
    const code = await waitForCode(api);
    await api.dashboard.claim(code);
    const paired = await api.pair(A_DEVICE);

    // A post after collection is a fresh pairing request, not a re-delivery.
    const later = await api.pair(A_DEVICE);

    expect(later.status).toBe(202);
    expect(later.token).toBeUndefined();
    // The first token still authenticates the device that holds it.
    expect(
      (await api.device({ token: paired.token! }).getFrame()).status,
    ).toBe(200);
  });

  it('stores only a hash of the token', async () => {
    const api = await harness();
    const code = await waitForCode(api);
    await api.dashboard.claim(code);
    const { token } = await api.pair(A_DEVICE);

    const record = await api.deviceRecord(token!);

    expect(record).not.toBeNull();
    expect(record!.tokenHash).toBe(hashToken(token!));
    expect(record!.tokenHash).not.toBe(token);
  });

  it('cannot claim an expired code, and the device gets a fresh one next post', async () => {
    const api = await harness();
    const expired = await waitForCode(api);

    api.clock.advance(15 * 60 * 1000 + 1_000);

    expect(await api.dashboard.claim(expired)).toEqual({
      ok: false,
      reason: 'expired',
    });

    const fresh = await waitForCode(api);
    expect(fresh).not.toBe(expired);

    // The fresh code is a real one: claiming it pairs the device.
    expect(await api.dashboard.claim(fresh)).toEqual({ ok: true });
    expect((await api.pair(A_DEVICE)).status).toBe(200);
  });

  it('reports an unknown code as unclaimable', async () => {
    const api = await harness();

    expect(await api.dashboard.claim('ZZZZZZ')).toEqual({
      ok: false,
      reason: 'unknown',
    });
  });

  it('refuses a code that has already been claimed', async () => {
    const api = await harness();
    const code = await waitForCode(api);
    await api.dashboard.claim(code);

    expect(await api.dashboard.claim(code)).toEqual({
      ok: false,
      reason: 'claimed',
    });
  });

  it('rejects a malformed pairing request with 400', async () => {
    const api = await harness();

    const response = await api.request('/api/v1/devices/pair', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hwId: '', fw: '0.1.0', panel: 'not-a-panel' }),
    });

    expect(response.status).toBe(400);
  });

  it('rejects a body that is not JSON with 400', async () => {
    const api = await harness();

    const response = await api.request('/api/v1/devices/pair', {
      method: 'POST',
      body: 'not json at all',
    });

    expect(response.status).toBe(400);
  });

  it('gets 401 with the token of a device the owner removed', async () => {
    const api = await harness();
    const code = await waitForCode(api);
    await api.dashboard.claim(code);
    const paired = await api.pair(A_DEVICE);
    expect(
      (await api.device({ token: paired.token! }).getFrame()).status,
    ).toBe(200);

    expect(await api.dashboard.remove(paired.deviceId!)).toBe(true);

    expect(
      (await api.device({ token: paired.token! }).getFrame()).status,
    ).toBe(401);
  });

  it('lets a removed device pair again from scratch', async () => {
    const api = await harness();
    const code = await waitForCode(api);
    await api.dashboard.claim(code);
    const first = await api.pair(A_DEVICE);
    await api.dashboard.remove(first.deviceId!);

    // The removed unit is back to pairing: a new code, a new claim, a new token.
    const secondCode = await waitForCode(api);
    expect(await api.dashboard.claim(secondCode)).toEqual({ ok: true });
    const second = await api.pair(A_DEVICE);

    expect(second.status).toBe(200);
    expect(second.deviceId).not.toBe(first.deviceId);
    expect(second.token).not.toBe(first.token);
    expect(
      (await api.device({ token: second.token! }).getFrame()).status,
    ).toBe(200);
  });
});
