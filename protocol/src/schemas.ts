/**
 * Protocol v1 request and response bodies, and the `X-Paperboy-*` header names
 * (see protocol/SPEC.md). Shared by the server, the emulator and the reporter,
 * so the three cannot drift.
 */

import { z } from 'zod';

/** The only panel protocol v1 supports. */
export const PANEL_ID = 'uc8179-800x480';

/**
 * The characters a pairing code is drawn from: A–Z and 2–9 without `I`, `O`,
 * `0` or `1`. The owner reads the code off a 4-gray panel and types it on a
 * phone, so the ambiguous characters are dropped; 32 characters also divide a
 * byte evenly, so generating a code has no modulo bias.
 */
export const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** How many characters a pairing code has, as the panel shows it. */
export const PAIRING_CODE_LENGTH = 6;

/** Whether `value` is a well-formed pairing code: right length, right alphabet. */
export function isPairingCode(value: string): boolean {
  return (
    value.length === PAIRING_CODE_LENGTH &&
    [...value].every((character) => PAIRING_CODE_ALPHABET.includes(character))
  );
}

/** A six-character code the device shows on the panel for the user to type in. */
export const pairingCodeSchema = z.string().refine(isPairingCode, {
  message: 'a pairing code is six characters from the pairing alphabet',
});
export type PairingCode = z.infer<typeof pairingCodeSchema>;

/** `POST /api/v1/devices/pair` request body. */
export const pairRequestSchema = z.object({
  hwId: z.string().min(1),
  fw: z.string().min(1),
  panel: z.literal(PANEL_ID),
});
export type PairRequest = z.infer<typeof pairRequestSchema>;

/** `202` while the pairing code is waiting to be claimed. */
export const pairPendingResponseSchema = z.object({
  pairingCode: pairingCodeSchema,
  expiresS: z.number().int().positive(),
});
export type PairPendingResponse = z.infer<typeof pairPendingResponseSchema>;

/** `200` once the code has been claimed: the device stores these in NVS. */
export const pairPairedResponseSchema = z.object({
  deviceId: z.string().min(1),
  token: z.string().min(1),
});
export type PairPairedResponse = z.infer<typeof pairPairedResponseSchema>;

/** `POST /api/v1/devices/pair` response body: pending or paired. */
export const pairResponseSchema = z.union([
  pairPendingResponseSchema,
  pairPairedResponseSchema,
]);
export type PairResponse = z.infer<typeof pairResponseSchema>;

/** How many refreshes of each kind a device has done. */
export const refreshCountsSchema = z.object({
  full: z.number().int().nonnegative(),
  fast: z.number().int().nonnegative(),
  partial: z.number().int().nonnegative(),
});
export type RefreshCounts = z.infer<typeof refreshCountsSchema>;

/** `POST /api/v1/status` request body. */
export const statusSchema = z.object({
  fw: z.string().min(1),
  /** How long this wake took, from wake to sleep, in milliseconds. */
  awakeMs: z.number().int().nonnegative(),
  /** Wakes since the last power-on. */
  wakes: z.number().int().nonnegative(),
  /** From `esp_reset_reason` (catches crashes and brownouts). */
  resetReason: z.string().min(1),
  rssi: z.number().int(),
  heapFree: z.number().int().nonnegative(),
  refreshCounts: refreshCountsSchema,
  /** Battery voltage in millivolts. */
  batteryMv: z.number().int().nonnegative().optional(),
  lastError: z.string().optional(),
  /** Recent device log lines, cleared once reported. */
  log: z.array(z.string()).optional(),
});
export type Status = z.infer<typeof statusSchema>;

/** The two keys the protocol sends to the server. */
export const buttonKeySchema = z.enum(['next', 'mode']);
export type ButtonKey = z.infer<typeof buttonKeySchema>;

/** `POST /api/v1/button` request body. */
export const buttonRequestSchema = z.object({ key: buttonKeySchema });
export type ButtonRequest = z.infer<typeof buttonRequestSchema>;

/** Frame body formats, as sent in `X-Paperboy-Format`. */
export const FRAME_FORMATS = ['gray2', 'bw1'] as const;
export const frameFormatSchema = z.enum(FRAME_FORMATS);
export type FrameFormat = z.infer<typeof frameFormatSchema>;

/** Refresh kinds, as sent in `X-Paperboy-Refresh`. */
export const REFRESH_KINDS = ['full', 'fast', 'partial'] as const;
export const refreshKindSchema = z.enum(REFRESH_KINDS);
export type RefreshKind = z.infer<typeof refreshKindSchema>;

/** Every `X-Paperboy-*` header name in protocol v1. */
export const HEADERS = {
  format: 'X-Paperboy-Format',
  refresh: 'X-Paperboy-Refresh',
  window: 'X-Paperboy-Window',
  next: 'X-Paperboy-Next',
  fw: 'X-Paperboy-Fw',
  sha256: 'X-Paperboy-Sha256',
} as const;
export type HeaderName = (typeof HEADERS)[keyof typeof HEADERS];
