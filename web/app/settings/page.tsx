import { runtimeDeps } from '@/api/runtime';
import { DashboardShell } from '@/components/dashboard-shell';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { listLayoutOptions } from '@/dashboard/layouts';
import { listQuietHoursViews } from '@/dashboard/quiet-hours';
import { readSettings } from '@/settings/settings';

import { QuietHoursSection } from './quiet-hours';
import { SettingsForm } from './settings-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Settings · paperboy' };

export default async function SettingsPage() {
  const { db } = await runtimeDeps();
  const [settings, quietHours, layouts] = await Promise.all([
    readSettings(db),
    listQuietHoursViews(db),
    listLayoutOptions(db),
  ]);

  return (
    <DashboardShell title="Settings">
      <Card>
        <CardHeader>
          <CardTitle>Display settings</CardTitle>
          <CardDescription>
            Timezone, units, weather location and weekly budgets. Sources and
            widgets read these.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SettingsForm settings={settings} />
        </CardContent>
      </Card>

      <QuietHoursSection quietHours={quietHours} layouts={layouts} />
    </DashboardShell>
  );
}
