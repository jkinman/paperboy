import { afterEach, describe, expect, it } from 'vitest';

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

describe('GET /api/v1/frame', () => {
  it('serves the hello frame as a full gray2 body to the seeded dev token', async () => {
    const api = await harness();

    const frame = await api.device().getFrame();

    expect(frame.status).toBe(200);
    expect(frame.headers.get('x-paperboy-format')).toBe('gray2');
    expect(frame.headers.get('x-paperboy-refresh')).toBe('full');
    expect(frame.headers.get('x-paperboy-next')).toBe('60');
    // A full 800x480 gray2 body is 4 pixels per byte: 96,000 bytes decoded.
    expect(frame.body).toHaveLength(96_000);
    expect(frame.gray2).toHaveLength(800 * 480);
  });

  it('rejects a request with no bearer token', async () => {
    const api = await harness();

    const response = await api.request('/api/v1/frame');

    expect(response.status).toBe(401);
  });

  it('rejects a request with an unknown token', async () => {
    const api = await harness();

    const frame = await api.device({ token: 'a-forged-token' }).getFrame();

    expect(frame.status).toBe(401);
  });

  it('gzips the body when that is smaller, decoding to the exact panel size', async () => {
    const api = await harness();

    const frame = await api.device().getFrame();

    // The hello frame is mostly flat, so gzip shrinks it on the wire...
    expect(frame.headers.get('content-encoding')).toBe('gzip');
    expect(frame.rawBody.length).toBeLessThan(96_000);
    // ...and the decoded body is still exactly what the panel expects.
    expect(frame.body).toHaveLength(96_000);
  });

  it('renders the same frame whatever the clock says', async () => {
    const api = await harness({ now: '2026-06-01T09:00:00.000Z' });

    const first = await api.device().getFrame();
    api.clock.advance(7 * 60 * 60 * 1000);
    const second = await api.device().getFrame();

    expect(second.gray2).toEqual(first.gray2);
  });
});
