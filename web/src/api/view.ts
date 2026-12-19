/**
 * `GET /api/v1/view/frame` and `POST /api/v1/view/button` (ADR 0013,
 * web/SPEC.md → View links).
 *
 * A view link lets a browser read one Device's current frame and press its
 * Next/Mode keys, without being that Device. Both endpoints authenticate with
 * `Authorization: Bearer <view token>` and answer `401` for a missing, unknown
 * or revoked token, or a removed Device.
 *
 * The frame path is deliberately read-only about the Device's own state: it
 * renders the Device's current inputs as a full `gray2` frame and never calls
 * `frameFor`, `storeFrame`, `recordFrameSent`, `recordDevicePoll`,
 * `recordDeviceStatus` or `clearForceFull`. That per-device frame and poll
 * state is what the real unit's refresh planning diffs against, so a second
 * poller must not disturb it (ADR 0013). `next` and `mode` change the Device
 * exactly as `POST /api/v1/button` does, so the hardware follows on its next
 * poll; a poll records only the link's `lastUsedAt`.
 */

import { buttonRequestSchema } from 'protocol';

import type { Db } from '../db/client';
import type { DeviceViewLinkRow } from '../db/schema';
import type { DeviceRecord } from '../device/devices';
import { findDeviceById } from '../device/devices';
import { pressNextLayout, toggleDeviceMode } from '../device/playback';
import { bearerToken } from '../device/tokens';
import { findViewLinkByToken, touchViewLink } from '../device/view-links';
import {
  frameEtag,
  ifNoneMatchSatisfied,
  renderFullFrame,
} from '../frame/frame-service';
import type { ApiDeps } from './deps';
import { encodeFrame, nextPollSeconds, notModified } from './frame';
import { badRequest, readJson, unauthorized } from './responses';

/** A view link resolved to the Device it may read and press keys for. */
interface ViewSession {
  readonly link: DeviceViewLinkRow;
  readonly device: DeviceRecord;
}

/** Answers the read-only frame poll for a view: a full `gray2` frame or `304`. */
export async function handleViewFrame(
  request: Request,
  deps: ApiDeps,
): Promise<Response> {
  const session = await authenticateView(request, deps.db);
  if (session === null) {
    return unauthorized('unknown view token');
  }

  const now = deps.clock.now();
  // The interval a poll would tell a device: quiet hours still sleep a view, so
  // it wakes at the same time the real unit does.
  const nextSeconds = await nextPollSeconds(deps.db, now);
  // The only write a view poll makes (ADR 0013).
  await touchViewLink(deps.db, session.link.id, now);

  const inputs = await deps.frameInputs(session.device, now);
  const etag = frameEtag(inputs);
  if (ifNoneMatchSatisfied(request.headers.get('if-none-match'), etag)) {
    // Nothing changed: no rendering, no body, and the Device is untouched.
    return notModified(etag, nextSeconds);
  }

  const frame = await renderFullFrame(inputs, now);
  return encodeFrame(frame, nextSeconds);
}

/** Applies a view's Next/Mode press to the Device and returns its new frame. */
export async function handleViewButton(
  request: Request,
  deps: ApiDeps,
): Promise<Response> {
  const session = await authenticateView(request, deps.db);
  if (session === null) {
    return unauthorized('unknown view token');
  }

  const body = await readJson(request);
  const parsed = buttonRequestSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest('the body must be {"key":"next"} or {"key":"mode"}');
  }

  const now = deps.clock.now();
  if (parsed.data.key === 'next') {
    await pressNextLayout(deps.db, session.device, now);
  } else {
    await toggleDeviceMode(deps.db, session.device, now);
  }

  // Re-read the Device: the press changed its layout or mode, and the frame's
  // inputs (its layout and its badge) come from that row. Unlike a device
  // press, this records no poll and no sent frame — the key press's own change
  // is the only state it writes.
  const updated =
    (await findDeviceById(deps.db, session.device.id)) ?? session.device;
  const inputs = await deps.frameInputs(updated, now);
  const frame = await renderFullFrame(inputs, now);
  return encodeFrame(frame, await nextPollSeconds(deps.db, now));
}

/**
 * Resolves the view token to its link and Device, or null when the token is
 * missing, unknown, revoked or the Device is gone. A view token never resolves
 * here as a Device token, and a Device token never resolves as a view link.
 */
async function authenticateView(
  request: Request,
  db: Db,
): Promise<ViewSession | null> {
  const token = bearerToken(request.headers.get('authorization'));
  if (token === null) {
    return null;
  }
  const link = await findViewLinkByToken(db, token);
  if (link === null) {
    return null;
  }
  const device = await findDeviceById(db, link.deviceId);
  return device === null ? null : { link, device };
}
