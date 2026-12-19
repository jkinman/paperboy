import { notFound } from 'next/navigation';

import { DashboardShell } from '@/components/dashboard-shell';
import { isEmulatorHwId } from '@/emulator/registry';

import { EmulatorPanel } from '../emulator-panel';

export const metadata = { title: 'Emulator · paperboy' };

export default async function EmulatorDevicePage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly hwId: string }>;
  readonly searchParams: Promise<{ readonly resume?: string | string[] }>;
}) {
  const [{ hwId }, query] = await Promise.all([params, searchParams]);
  if (!isEmulatorHwId(hwId)) {
    notFound();
  }

  return (
    <DashboardShell title="Emulator">
      <EmulatorPanel hwId={hwId} resumeOnOpen={query.resume === '1'} />
    </DashboardShell>
  );
}
