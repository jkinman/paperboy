/**
 * The `protocol` package: the device↔server contract of protocol v1, shared by
 * the server, the emulator and the reporter.
 *
 * - {@link ./schemas}: zod schemas for every request and response body, the
 *   `X-Paperboy-*` header names and the format/refresh enums.
 * - {@link ./frame-codec}: `gray2` and `bw1` pack and unpack.
 */

export * from './frame-codec';
export * from './schemas';
