import { runtimeDeps } from '@/api/runtime';
import { listCalendarLinkViews } from '@/calendar';
import { appConfig } from '@/config';
import { DashboardShell } from '@/components/dashboard-shell';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { readSettings } from '@/settings/settings';

import { CalendarsSection } from './calendars';
import { SettingsForm } from './settings-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Settings · paperboy' };

export default async function SettingsPage() {
  const { db } = await runtimeDeps();
  const [settings, calendars] = await Promise.all([
    readSettings(db),
    listCalendarLinkViews(db),
  ]);

  return (
    <DashboardShell title="Settings">
      <Card>
        <CardHeader>
          <CardTitle>Display settings</CardTitle>
          <CardDescription>
            Timezone, units, weather location, weekly budgets and quiet hours.
            Sources and widgets read these.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SettingsForm settings={settings} />
        </CardContent>
      </Card>
      <CalendarsSection
        calendars={calendars}
        envCount={appConfig().icsUrls.length}
      />
    </DashboardShell>
  );
}
