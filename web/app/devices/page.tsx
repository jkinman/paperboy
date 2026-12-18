/**
 * The Devices page (web/SPEC.md → Dashboard screens → Devices).
 *
 * One screen of the dashboard: pair a device by typing the code off its panel,
 * and the list of devices already paired with the status each one last
 * reported (online or offline, last seen, RSSI, firmware, awake time, wakes,
 * reset reason, memory, battery, refresh counts and its recent log lines). It
 * reads the database directly through the dashboard's device module; the pair
 * form's work happens in the `pairDeviceAction` server action.
 */

import type { ReactNode } from 'react';
import type { Status } from 'protocol';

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
import { listLayoutOptions, type LayoutOption } from '@/dashboard/rotations';

import { DeviceControls } from './device-controls';
import { PairDeviceForm } from './pair-device-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Devices · paperboy' };

export default async function DevicesPage() {
  const { db, clock } = await runtimeDeps();
  const [devices, layouts] = await Promise.all([
    listDevices(db, clock.now()),
    listLayoutOptions(db),
  ]);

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
              <DeviceRow key={device.id} device={device} layouts={layouts} />
            ))}
          </ul>
        )}
      </section>
    </DashboardShell>
  );
}

/** One device: its identity, whether it is online, and its last status report. */
function DeviceRow({
  device,
  layouts,
}: {
  readonly device: DeviceSummary;
  readonly layouts: readonly LayoutOption[];
}) {
  const state =
    device.lastSeenAt === null ? 'never' : device.online ? 'online' : 'offline';

  return (
    <li>
      <Card>
        <CardContent className="flex flex-col gap-3 p-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium">{device.name}</span>
              <span className="text-sm text-muted-foreground">
                {device.hwId ?? 'no hardware id'}
              </span>
            </div>
            <div className="flex flex-col gap-1 text-sm sm:items-end">
              <StateBadge state={state} />
              <span className="text-muted-foreground">
                {device.lastSeenAt
                  ? `Last seen ${formatDateTime(device.lastSeenAt)}`
                  : 'Never connected'}
              </span>
            </div>
          </div>
          {device.status ? (
            <DeviceStatus status={device.status} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Paired {formatDay(device.createdAt)} · no status reported yet
            </p>
          )}
          <DeviceControls device={device} layouts={layouts} />
        </CardContent>
      </Card>
    </li>
  );
}

/** The small online / offline / never-connected pill. */
function StateBadge({
  state,
}: {
  readonly state: 'online' | 'offline' | 'never';
}) {
  if (state === 'online') {
    return (
      <span className="flex items-center gap-1.5 font-medium text-emerald-600 dark:text-emerald-400">
        <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
        Online
      </span>
    );
  }
  if (state === 'offline') {
    return (
      <span className="flex items-center gap-1.5 font-medium text-amber-600 dark:text-amber-400">
        <span className="size-2 rounded-full bg-amber-500" aria-hidden />
        Offline
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground">
      <span className="size-2 rounded-full bg-muted-foreground/50" aria-hidden />
      Never connected
    </span>
  );
}

/** The fields of a device's last status report, laid out for a phone. */
function DeviceStatus({ status }: { readonly status: Status }) {
  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
        <Field label="Firmware">{status.fw}</Field>
        <Field label="Signal">{status.rssi} dBm</Field>
        <Field label="Awake">{formatAwake(status.awakeMs)}</Field>
        <Field label="Wakes">{status.wakes}</Field>
        <Field label="Reset">{status.resetReason}</Field>
        <Field label="Heap free">{formatBytes(status.heapFree)}</Field>
        {status.batteryMv !== undefined ? (
          <Field label="Battery">{formatBattery(status.batteryMv)}</Field>
        ) : null}
        <Field label="Refreshes">
          {status.refreshCounts.full} full · {status.refreshCounts.fast} fast ·{' '}
          {status.refreshCounts.partial} partial
        </Field>
      </dl>
      {status.lastError ? (
        <p className="text-sm">
          <span className="text-muted-foreground">Last error: </span>
          <span className="text-amber-700 dark:text-amber-400">
            {status.lastError}
          </span>
        </p>
      ) : null}
      {status.log && status.log.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Recent log
          </span>
          <pre className="overflow-x-auto rounded-md bg-muted p-2 text-xs">
            {status.log.join('\n')}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

/** One labelled status field. */
function Field({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd>{children}</dd>
    </div>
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

/** How long a wake took: milliseconds below a second, seconds above. */
function formatAwake(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** Free heap, in kibibytes. */
function formatBytes(bytes: number): string {
  return `${Math.round(bytes / 1024)} KiB`;
}

/** Battery voltage, in volts. */
function formatBattery(mv: number): string {
  return `${(mv / 1000).toFixed(2)} V`;
}
