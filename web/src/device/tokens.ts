import { createHash } from 'node:crypto';

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function bearerToken(header: string | null): string | null {
  const match = /^Bearer[ \t]+(\S.*)$/i.exec(header?.trim() ?? '');
  return match === null ? null : match[1];
}
