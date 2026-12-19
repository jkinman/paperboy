import { DashboardShell } from '@/components/dashboard-shell';

import { EmulatorPanel } from './emulator-panel';

export const metadata = { title: 'Emulator · paperboy' };

export default function EmulatorPage() {
  return (
    <DashboardShell title="Emulator">
      <EmulatorPanel />
    </DashboardShell>
  );
}
