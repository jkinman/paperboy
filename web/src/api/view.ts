import type { Db } from '../db/client';
import type { DeviceViewLinkRow } from '../db/schema';
import type { DeviceRecord } from '../device/devices';
import { findDeviceById } from '../device/devices';
import { bearerToken } from '../device/tokens';
import { findViewLinkByToken, touchViewLink } from '../device/view-links';
import {
  frameEtag,
  ifNoneMatchSatisfied,
  renderFullFrame,
} from '../frame/frame-service';
import type { ApiDeps } from './deps';
import { applyButtonPress, readButtonKey } from './button-press';
import { encodeFrame, nextPollSeconds, notModified } from './frame';
import { badRequest, unauthorized } from './responses';

interface AuthenticatedView {
  readonly link: DeviceViewLinkRow;
  readonly device: DeviceRecord;
}

export async function handleViewFrame(
  request: Request,
  deps: ApiDeps,
): Promise<Response> {
  const session = await authenticateView(request, deps.db);
  if (session === null) {
    return unauthorized('unknown view token');
  }

  const now = deps.clock.now();
  const nextSeconds = await nextPollSeconds(deps.db, now);
  await touchViewLink(deps.db, session.link.id, now);

  const inputs = await deps.frameInputs(session.device, now);
  const etag = frameEtag(inputs);
  if (ifNoneMatchSatisfied(request.headers.get('if-none-match'), etag)) {
    return notModified(etag, nextSeconds);
  }

  const frame = await renderFullFrame(inputs, now);
  return encodeFrame(frame, nextSeconds);
}

export async function handleViewButton(
  request: Request,
  deps: ApiDeps,
): Promise<Response> {
  const session = await authenticateView(request, deps.db);
  if (session === null) {
    return unauthorized('unknown view token');
  }

  const key = await readButtonKey(request);
  if (key === null) {
    return badRequest('the body must be {"key":"next"} or {"key":"mode"}');
  }

  const now = deps.clock.now();
  const updated = await applyButtonPress(deps.db, session.device, key, now);
  const inputs = await deps.frameInputs(updated, now);
  const frame = await renderFullFrame(inputs, now);
  return encodeFrame(frame, await nextPollSeconds(deps.db, now));
}

async function authenticateView(
  request: Request,
  db: Db,
): Promise<AuthenticatedView | null> {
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
