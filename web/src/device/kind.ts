export const BROWSER_DISPLAY_HW_ID_PREFIX = 'display-';

export const BROWSER_DISPLAY_FW_PREFIX = 'display/';

export const EMULATOR_HW_ID_PREFIX = 'emu-';

export const EMULATOR_FW_PREFIX = 'emulator/';

export type DeviceKind = 'hardware' | 'browser-display' | 'emulator';

const EMULATOR_HW_ID_PATTERN = new RegExp(
  `^${EMULATOR_HW_ID_PREFIX}[A-Za-z0-9-]{1,64}$`,
);

export function isEmulatorHwId(value: string): boolean {
  return EMULATOR_HW_ID_PATTERN.test(value);
}

export function deviceKind(
  hwId: string | null | undefined,
  firmware?: string,
): DeviceKind {
  if (hwId?.startsWith(BROWSER_DISPLAY_HW_ID_PREFIX)) {
    return 'browser-display';
  }
  if (hwId?.startsWith(EMULATOR_HW_ID_PREFIX)) {
    return 'emulator';
  }
  if (firmware?.startsWith(BROWSER_DISPLAY_FW_PREFIX)) {
    return 'browser-display';
  }
  if (firmware?.startsWith(EMULATOR_FW_PREFIX)) {
    return 'emulator';
  }
  return 'hardware';
}
