/**
 * The Settings page (web/SPEC.md → Dashboard screens → Settings).
 *
 * One screen of the dashboard: timezone, units, weather location and weekly
 * budgets. It reads the stored settings and hands them to the form, whose save
 * runs in the `saveSettingsAction` server action; sources and widgets read the
 * same values through the settings store.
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
import { readSettings } from '@/settings/settings';

import { SettingsForm } from './settings-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Settings · paperboy' };

export default async function SettingsPage() {
  const { db } = await runtimeDeps();
  const settings = await readSettings(db);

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
    </DashboardShell>
  );
}
