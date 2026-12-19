'use server';

/**
 * The Schedules screen's server actions (web/SPEC.md → Dashboard screens →
 * Schedules).
 *
 * Each action is a thin wrapper: it reads the form, parses the window fields and
 * calls the dashboard's real schedules module against the app's database and
 * clock, then revalidates the page. The work itself is in
 * `src/dashboard/schedules.ts`, so tests drive that directly and then poll as a
 * device. Quiet-hours actions live on the Settings screen.
 */

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import {
  createSchedule,
  parseDays,
  parseTimeOfDay,
  removeSchedule,
} from '@/dashboard/schedules';

/** Creates a schedule from the new-schedule form. */
export async function createScheduleAction(formData: FormData): Promise<void> {
  const name = String(formData.get('name') ?? '').trim();
  const rotationId = String(formData.get('rotationId') ?? '').trim();
  const startMinute = parseTimeOfDay(String(formData.get('startMinute') ?? ''));
  const endMinute = parseTimeOfDay(String(formData.get('endMinute') ?? ''));
  const days = parseDays(formData.getAll('days').map((value) => String(value)));

  if (
    name !== '' &&
    rotationId !== '' &&
    startMinute !== null &&
    endMinute !== null &&
    days !== 0
  ) {
    const { db, clock } = await runtimeDeps();
    await createSchedule(
      db,
      { name, rotationId, days, startMinute, endMinute },
      clock.now(),
    );
  }
  revalidatePath('/schedules');
}

/** Deletes a schedule. */
export async function removeScheduleAction(id: string): Promise<void> {
  const { db } = await runtimeDeps();
  await removeSchedule(db, id);
  revalidatePath('/schedules');
}
