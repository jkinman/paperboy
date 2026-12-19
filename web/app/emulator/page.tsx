import { runtimeDeps } from '@/api/runtime';
import { DashboardShell } from '@/components/dashboard-shell';
import { listDevices } from '@/dashboard/devices';

import { EmulatorChooser } from './emulator-chooser';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Emulator · paperboy' };

export default async function EmulatorPage() {
  const { db, clock } = await runtimeDeps();
  const devices = await listDevices(db, clock.now());
  const names = devices.flatMap(({ hwId, name, kind }) =>
    hwId !== null && kind === 'emulator' ? [{ hwId, name }] : [],
  );

  return (
    <DashboardShell title="Emulator">
      <EmulatorChooser devices={names} />
    </DashboardShell>
  );
}
