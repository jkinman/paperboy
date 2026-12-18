/**
 * The dashboard's overview page (web/SPEC.md → Dashboard screens).
 *
 * The root is the first screen behind sign-in; from here the owner reaches the
 * Devices page and, shortly, the emulator. Later tickets add sources, schedules,
 * reporters and settings alongside them.
 */

import Link from 'next/link';

import { DashboardShell } from '@/components/dashboard-shell';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

export default function DashboardHome() {
  return (
    <DashboardShell title="Overview">
      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/devices" className="block">
          <Card className="h-full transition-colors hover:border-foreground/30">
            <CardHeader>
              <CardTitle>Devices</CardTitle>
              <CardDescription>
                Pair a device by code and see the ones already connected.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
        <Link href="/emulator" className="block">
          <Card className="h-full transition-colors hover:border-foreground/30">
            <CardHeader>
              <CardTitle>Emulator</CardTitle>
              <CardDescription>
                A browser stand-in for the panel, for testing without hardware.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
        <Link href="/layouts" className="block">
          <Card className="h-full transition-colors hover:border-foreground/30">
            <CardHeader>
              <CardTitle>Layouts</CardTitle>
              <CardDescription>
                Arrange widgets on the panel grid and see the real frame.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
        <Link href="/rotations" className="block">
          <Card className="h-full transition-colors hover:border-foreground/30">
            <CardHeader>
              <CardTitle>Rotations</CardTitle>
              <CardDescription>
                Order layouts into rotations and set how long each stays up.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
        <Link href="/schedules" className="block">
          <Card className="h-full transition-colors hover:border-foreground/30">
            <CardHeader>
              <CardTitle>Schedules</CardTitle>
              <CardDescription>
                Choose a rotation by time and day, and set quiet hours with a
                night layout.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>
    </DashboardShell>
  );
}
