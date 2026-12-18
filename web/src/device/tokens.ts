/**
 * Device tokens (protocol/SPEC.md → Lifecycle, web/SPEC.md → Other decisions).
 *
 * Devices authenticate with `Authorization: Bearer <token>`. The server stores
 * only a hash of the token, so a database leak can't be replayed against the
 * API: every lookup hashes the presented token and matches on the hash.
 */

import { createHash } from 'node:crypto';

/** The hex SHA-256 hash stored in place of a device token. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * The bearer token from an `Authorization` header, or null when absent or
 * malformed. An empty token counts as absent.
 */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer[ \t]+(\S.*)$/i.exec(header?.trim() ?? '');
  return match === null ? null : match[1];
}
