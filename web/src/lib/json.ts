/**
 * Decoding a JSON text column (web/SPEC.md → Schema).
 *
 * Drizzle stores a JSON column as text; reading one back must tolerate a row
 * written outside this module (or a legacy value), so a missing or malformed
 * value decodes to `null` rather than throwing mid-read. Each caller then
 * validates the shape it expects.
 */

/** Parses a stored JSON value, mapping a missing or malformed one to `null`. */
export function decodeJson(text: string | null): unknown {
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
