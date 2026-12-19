/**
 * Bounds and parsing for a per-layout dwell override, in seconds (#115).
 *
 * Empty input clears the override back to the five-minute default; anything
 * unparseable or out of range also clears it. The Devices card's dwell form
 * uses these bounds, and the action parses the field through {@link parseDwell}.
 *
 * Mirrors the legacy rotation screen's rules so the device-owned layout list
 * does not depend on a module scheduled for removal in #116.
 */

export const MIN_DWELL_SECONDS = 10;
export const MAX_DWELL_SECONDS = 24 * 60 * 60;

export function parseDwell(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const seconds = Math.round(Number(trimmed));
  if (
    !Number.isFinite(seconds) ||
    seconds < MIN_DWELL_SECONDS ||
    seconds > MAX_DWELL_SECONDS
  ) {
    return null;
  }
  return seconds;
}
