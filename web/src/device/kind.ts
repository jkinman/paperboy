/**
 * Device kind prefixes and classification (ADR 0011; ADR 0013 retires new
 * browser displays).
 *
 * Legacy browser displays and emulators are ordinary Devices to the server,
 * identified by their hardware-id and firmware prefixes because there is no
 * schema column for their kind. The server no longer mints `display-…` ids
 * (ADR 0013), but existing rows still classify, so the dashboard can label them
 * legacy and hide their fake telemetry. Keeping the prefixes and the
 * classification in one module stops pairing, dashboard presentation, the
 * shells and the emulator chooser from drifting apart.
 */

/** The prefix a browser display's hardware id carries. */
export const BROWSER_DISPLAY_HW_ID_PREFIX = 'display-';

/** The prefix the browser display firmware identity carries. */
export const BROWSER_DISPLAY_FW_PREFIX = 'display/';

/** The prefix an addressable emulator's hardware id carries. */
export const EMULATOR_HW_ID_PREFIX = 'emu-';

/** The prefix the emulator firmware identity carries. */
export const EMULATOR_FW_PREFIX = 'emulator/';

/** What kind of Device a row is: physical hardware, browser display or emulator. */
export type DeviceKind = 'hardware' | 'browser-display' | 'emulator';

/** The shape of an addressable emulator hardware id. */
const EMULATOR_HW_ID_PATTERN = new RegExp(
  `^${EMULATOR_HW_ID_PREFIX}[A-Za-z0-9-]{1,64}$`,
);

/** Whether `value` is a well-formed emulator hardware id. */
export function isEmulatorHwId(value: string): boolean {
  return EMULATOR_HW_ID_PATTERN.test(value);
}

/**
 * The kind a Device's hardware-id and firmware prefixes identify. The hardware
 * id wins (`display-`, `emu-`), falling back to the last status firmware
 * (`display/`, `emulator/`); anything else is hardware.
 */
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
