/**
 * Firmware releases (protocol/SPEC.md → Endpoints → `GET /firmware`, → Frame
 * response headers → `X-Paperboy-Fw`; ADR 0009).
 *
 * The server owns one firmware release the owner has registered: a version, the
 * SHA-256 of its image and the URL the device downloads from. This module is the
 * whole of the update decision: given the version a device reports, which
 * release (if any) is newer. `GET /firmware` answers with it and the frame
 * handler advertises its version in `X-Paperboy-Fw`, so the device only checks
 * for an update when there is one to get.
 *
 * Per-device firmware channels (stable/beta) are a follow-up; until then every
 * device is on the stable channel and sees the one release.
 */

/** A registered firmware release: the version, its image's SHA-256 and its URL. */
export interface FirmwareRelease {
  /** The version the panel stores and reports back, e.g. `0.3.0`. */
  readonly version: string;
  /** The hex SHA-256 of the image at {@link url}, sent as `X-Paperboy-Sha256`. */
  readonly sha256: string;
  /** Where the device downloads the image from. */
  readonly url: string;
}

/**
 * The release a device running `current` should be offered, or null when there
 * is nothing newer. A device whose version the server does not know (it has not
 * reported one yet) is never nagged: the server only updates a device it knows
 * is behind. The release comes from the server's registration; the device's
 * version is what it reported in `POST /status` (or passed as `?v=` to
 * `GET /firmware`).
 */
export function firmwareUpdateFor(
  current: string | null | undefined,
  release: FirmwareRelease | null,
): FirmwareRelease | null {
  if (release === null || current === null || current === undefined) {
    return null;
  }
  return compareVersions(release.version, current) > 0 ? release : null;
}

/**
 * Compares two versions by their numeric components, so `0.10.0` is newer than
 * `0.9.0` (a string compare would not be). Missing components read as zero, so
 * `0.3` equals `0.3.0`; a leading `v` is ignored. Returns a positive number when
 * `a` is newer than `b`, a negative one when older, and zero when equal.
 */
export function compareVersions(a: string, b: string): number {
  const left = versionParts(a);
  const right = versionParts(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const x = left[i] ?? 0;
    const y = right[i] ?? 0;
    if (x !== y) {
      return x < y ? -1 : 1;
    }
  }
  return 0;
}

/** The integer components of a version, e.g. `v0.3.0` → `[0, 3, 0]`. */
function versionParts(version: string): number[] {
  const parts = version.match(/\d+/g);
  return parts === null ? [] : parts.map(Number);
}
