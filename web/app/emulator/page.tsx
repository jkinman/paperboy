/**
 * The emulator chooser (web/SPEC.md → Device emulator; ticket #103).
 *
 * Bare `/emulator` lists the emulators saved in this browser with their
 * dashboard Device name, hardware id and paired/unpaired state, and starts a
 * fresh emulator at `/emulator/<emu-hwId>` on demand. It sits behind the
 * dashboard sign-in (the dashboard proxy guards every page). The saved records
 * live in browser storage, so the chooser reads them on the client; this
 * protected server page supplies the owner's dashboard Device names.
 */

import { runtimeDeps } from '@/api/runtime';
import { DashboardShell } from '@/components/dashboard-shell';
import { listDevices } from '@/dashboard/devices';
import { isEmulatorHwId } from '@/emulator/registry';

import { EmulatorChooser } from './emulator-chooser';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Emulator · paperboy' };

export default async function EmulatorPage() {
  const { db, clock } = await runtimeDeps();
  const devices = await listDevices(db, clock.now());
  const names = devices.flatMap(({ hwId, name }) =>
    hwId !== null && isEmulatorHwId(hwId) ? [{ hwId, name }] : [],
  );

  return (
    <DashboardShell title="Emulator">
      <EmulatorChooser devices={names} />
    </DashboardShell>
  );
}
