/**
 * The Settings page (web/SPEC.md → Dashboard screens → Settings).
 *
 * One screen of the dashboard: timezone, units, weather location, weekly
 * budgets and quiet hours. It reads the stored settings and hands them to the
 * form, whose save runs in the `saveSettingsAction` server action; sources and
 * widgets read the same values through the settings store. Quiet hours are
 * server-rendered cards and forms beside the form, backed by the dashboard's
 * quiet-hours module and the Settings page's server actions.
 */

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
import { listLayoutOptions } from '@/dashboard/layouts';
import { listQuietHoursViews } from '@/dashboard/quiet-hours';
import { readSettings } from '@/settings/settings';

import { CalendarsSection } from './calendars';
import { QuietHoursSection } from './quiet-hours';
import { SettingsForm } from './settings-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Settings · paperboy' };

export default async function SettingsPage() {
  const { db } = await runtimeDeps();
  const [settings, quietHours, layouts, calendars] = await Promise.all([
    readSettings(db),
    listQuietHoursViews(db),
    listLayoutOptions(db),
    listCalendarLinkViews(db),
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

      <CalendarsSection
        calendars={calendars}
        envCount={appConfig().icsUrls.length}
      />

      <QuietHoursSection quietHours={quietHours} layouts={layouts} />
    </DashboardShell>
  );
}
