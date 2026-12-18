/**
 * The production frame-inputs provider (web/SPEC.md → Modules → Frame service,
 * → Device state machine).
 *
 * A poll asks a device's state machine which layout it should draw; this maps
 * that answer onto the frame service's inputs. The badge (#17), the source data
 * (#19) and `?full=1` handling (#11) layer onto these same inputs later.
 */

import type { Db } from '../db/client';
import { resolveDeviceLayout } from '../device/rotation';
import type { FrameInputs } from '../frame/frame-service';
import type { FrameInputsProvider } from './deps';

/** The provider the real server (and the test harness) resolves frames with. */
export function createDeviceFrameInputs(db: Db): FrameInputsProvider {
  return async (device, now): Promise<FrameInputs> => {
    const resolved = await resolveDeviceLayout(db, device, now);
    return {
      layout: resolved.layout,
      data: {},
      badge: false,
      attention: false,
      format: 'gray2',
    };
  };
}
