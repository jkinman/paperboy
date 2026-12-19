/**
 * One addressable emulator (web/SPEC.md → Device emulator; ticket #99).
 *
 * Each emulator lives at `/emulator/<emu-hwId>`. The id shape is checked here;
 * an invalid id is not found. The panel is given the id to resolve in the
 * browser, where it resumes that id's saved record or pairs it. Behind the
 * dashboard sign-in like the rest of `/emulator`.
 */

import { notFound } from 'next/navigation';

import { DashboardShell } from '@/components/dashboard-shell';
import { isEmulatorHwId } from '@/emulator/registry';

import { EmulatorPanel } from '../emulator-panel';

export const metadata = { title: 'Emulator · paperboy' };

export default async function EmulatorDevicePage({
  params,
}: {
  readonly params: Promise<{ readonly hwId: string }>;
}) {
  const { hwId } = await params;
  if (!isEmulatorHwId(hwId)) {
    notFound();
  }

  return (
    <DashboardShell title="Emulator">
      <EmulatorPanel hwId={hwId} />
    </DashboardShell>
  );
}
