/**
 * The JSON responses every device, ingest and cron route returns (web/SPEC.md →
 * APIs; protocol/SPEC.md → Endpoints).
 *
 * Each route answers with one of a handful of shapes, so they live in one place:
 * a `401` with a reason and the `www-authenticate` challenge, a `400` for a body
 * the route cannot accept, and a plain JSON body. Copying them per route let the
 * challenge header drift, so there is exactly one definition of each.
 */

/** `401`: the caller is not authorised, with a reason the caller can log. */
export function unauthorized(reason: string): Response {
  return new Response(JSON.stringify({ error: 'unauthorized', reason }), {
    status: 401,
    headers: {
      'content-type': 'application/json',
      'www-authenticate': 'Bearer',
    },
  });
}

/** `400`: the request body is malformed or fails its schema, with a reason. */
export function badRequest(reason: string): Response {
  return json(400, { error: 'invalid_request', reason });
}

/** A JSON response carrying `body` with HTTP `status`. */
export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** The parsed JSON body, or `undefined` when the request has no valid JSON. */
export async function readJson(request: Request): Promise<unknown> {
  try {
    return (await request.json()) as unknown;
  } catch {
    return undefined;
  }
}
