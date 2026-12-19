/**
 * The emulator entry page (web/SPEC.md → Device emulator).
 *
 * Bare `/emulator` starts a fresh addressable emulator and navigates to its
 * `/emulator/<emu-hwId>` URL, preserving the one-click flow until the chooser
 * arrives. It sits behind the dashboard sign-in (the dashboard proxy guards
 * every page). The device's behaviour lives in `@/emulator/device`; the panel
 * renders it.
 */

import { DashboardShell } from '@/components/dashboard-shell';

import { NewEmulatorRedirect } from './new-emulator';

export const metadata = { title: 'Emulator · paperboy' };

export default function EmulatorPage() {
  return (
    <DashboardShell title="Emulator">
      <NewEmulatorRedirect />
    </DashboardShell>
  );
}
