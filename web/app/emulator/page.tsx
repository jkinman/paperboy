/**
 * The emulator's page (web/SPEC.md → Device emulator).
 *
 * A browser device for working without the hardware: it pairs with a code, keeps
 * its token per tab and draws the frames the server sends. It sits behind the
 * dashboard sign-in (the dashboard proxy guards every page). The device's
 * behaviour lives in `@/emulator/device`; the panel renders it.
 */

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
