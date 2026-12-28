import { z } from 'zod';

export const PANEL_ID = 'uc8179-800x480';

export const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const PAIRING_CODE_LENGTH = 6;

export function isPairingCode(value: string): boolean {
  return (
    value.length === PAIRING_CODE_LENGTH &&
    [...value].every((character) => PAIRING_CODE_ALPHABET.includes(character))
  );
}

export const pairingCodeSchema = z.string().refine(isPairingCode, {
  message: 'a pairing code is six characters from the pairing alphabet',
});
export type PairingCode = z.infer<typeof pairingCodeSchema>;

export const pairRequestSchema = z.object({
  hwId: z.string().min(1),
  fw: z.string().min(1),
  panel: z.literal(PANEL_ID),
});
export type PairRequest = z.infer<typeof pairRequestSchema>;

export const pairPendingResponseSchema = z.object({
  pairingCode: pairingCodeSchema,
  expiresS: z.number().int().positive(),
});
export type PairPendingResponse = z.infer<typeof pairPendingResponseSchema>;

export const pairPairedResponseSchema = z.object({
  deviceId: z.string().min(1),
  token: z.string().min(1),
});
export type PairPairedResponse = z.infer<typeof pairPairedResponseSchema>;

export const pairResponseSchema = z.union([
  pairPendingResponseSchema,
  pairPairedResponseSchema,
]);
export type PairResponse = z.infer<typeof pairResponseSchema>;

export const refreshCountsSchema = z.object({
  full: z.number().int().nonnegative(),
  fast: z.number().int().nonnegative(),
  partial: z.number().int().nonnegative(),
});
export type RefreshCounts = z.infer<typeof refreshCountsSchema>;

export const statusSchema = z.object({
  fw: z.string().min(1),
  awakeMs: z.number().int().nonnegative(),
  wakes: z.number().int().nonnegative(),
  resetReason: z.string().min(1),
  rssi: z.number().int(),
  heapFree: z.number().int().nonnegative(),
  refreshCounts: refreshCountsSchema,
  batteryMv: z.number().int().nonnegative().optional(),
  lastError: z.string().optional(),
  log: z.array(z.string()).optional(),
});
export type Status = z.infer<typeof statusSchema>;

export const buttonKeySchema = z.enum(['next', 'mode']);
export type ButtonKey = z.infer<typeof buttonKeySchema>;

export const buttonRequestSchema = z.object({ key: buttonKeySchema });
export type ButtonRequest = z.infer<typeof buttonRequestSchema>;

export const FRAME_FORMATS = ['gray2', 'bw1'] as const;
export const frameFormatSchema = z.enum(FRAME_FORMATS);
export type FrameFormat = z.infer<typeof frameFormatSchema>;

export const REFRESH_KINDS = ['full', 'fast', 'partial'] as const;
export const refreshKindSchema = z.enum(REFRESH_KINDS);
export type RefreshKind = z.infer<typeof refreshKindSchema>;

export const HEADERS = {
  format: 'X-Paperboy-Format',
  refresh: 'X-Paperboy-Refresh',
  window: 'X-Paperboy-Window',
  next: 'X-Paperboy-Next',
  fw: 'X-Paperboy-Fw',
  sha256: 'X-Paperboy-Sha256',
} as const;
export type HeaderName = (typeof HEADERS)[keyof typeof HEADERS];
