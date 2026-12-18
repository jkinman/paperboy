/**
 * The device emulator's page (web/SPEC.md → Device emulator).
 *
 * The emulator itself — pairing in a tab, polling frames, refresh animations —
 * is a later ticket. The route exists now so it sits behind the dashboard
 * sign-in (#6) from the start.
 */

import { DashboardShell } from '@/components/dashboard-shell';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export const metadata = { title: 'Emulator · paperboy' };

export default function EmulatorPage() {
  return (
    <DashboardShell title="Emulator">
      <Card>
        <CardHeader>
          <CardTitle>Emulator</CardTitle>
          <CardDescription>
            A browser stand-in for the panel arrives in a later ticket.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            This route is behind sign-in already; the emulator will pair, poll
            frames and draw them here.
          </p>
        </CardContent>
      </Card>
    </DashboardShell>
  );
}
