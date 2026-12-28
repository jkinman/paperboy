export interface FirmwareRelease {
  readonly version: string;
  readonly sha256: string;
  readonly url: string;
}

export function firmwareUpdateFor(
  current: string | null | undefined,
  release: FirmwareRelease | null,
): FirmwareRelease | null {
  if (release === null || current === null || current === undefined) {
    return null;
  }
  return compareVersions(release.version, current) > 0 ? release : null;
}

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

function versionParts(version: string): number[] {
  const parts = version.match(/\d+/g);
  return parts === null ? [] : parts.map(Number);
}
