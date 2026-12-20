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
