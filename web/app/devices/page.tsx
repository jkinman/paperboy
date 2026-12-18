/**
 * The Devices page (web/SPEC.md → Dashboard screens → Devices).
 *
 * One screen of the dashboard: pair a device by typing the code off its panel,
 * and the list of devices already paired. It reads the database directly
 * through the dashboard's device module; the pair form's work happens in the
 * `pairDeviceAction` server action.
 */

import { DashboardShell } from '@/components/dashboard-shell';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { runtimeDeps } from '@/api/runtime';
import { listDevices, type DeviceSummary } from '@/dashboard/devices';

import { PairDeviceForm } from './pair-device-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Devices · paperboy' };

export default async function DevicesPage() {
  const { db } = await runtimeDeps();
  const devices = await listDevices(db);

  return (
    <DashboardShell title="Devices">
      <Card>
        <CardHeader>
          <CardTitle>Pair a device</CardTitle>
          <CardDescription>
            Type the code the device is showing to link it to this server.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PairDeviceForm />
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">
          Paired devices ({devices.length})
        </h2>
        {devices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No devices yet. Pair one above.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {devices.map((device) => (
              <DeviceRow key={device.id} device={device} />
            ))}
          </ul>
        )}
      </section>
    </DashboardShell>
  );
}

/** One device: its name, when it was paired and when it last polled. */
function DeviceRow({ device }: { readonly device: DeviceSummary }) {
  return (
    <li>
      <Card>
        <CardContent className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-0.5">
            <span className="font-medium">{device.name}</span>
            <span className="text-sm text-muted-foreground">
              {device.hwId ?? 'no hardware id'}
            </span>
          </div>
          <div className="flex flex-col gap-0.5 text-sm text-muted-foreground sm:items-end">
            <span>Paired {formatDay(device.createdAt)}</span>
            <span>
              {device.lastSeenAt
                ? `Last seen ${formatDateTime(device.lastSeenAt)}`
                : 'Never connected'}
            </span>
          </div>
        </CardContent>
      </Card>
    </li>
  );
}

/** `YYYY-MM-DD`, from the stored instant (UTC, so it is deterministic). */
function formatDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD HH:MM UTC`, from the stored instant. */
function formatDateTime(at: Date): string {
  return `${at.toISOString().slice(0, 10)} ${at.toISOString().slice(11, 16)} UTC`;
}
