import type { ApiDeps } from '../api/deps';
import {
  addCalendarLink,
  CALENDAR_SOURCE_ID,
  removeCalendarLink,
} from '../calendar';
import type { FetchIcs } from '../calendar/source';
import { refreshSourceNow } from '../sources/refresh';

export interface CalendarFormResult {
  readonly ok: boolean;
  readonly message: string;
}

type CalendarDeps = Pick<ApiDeps, 'db' | 'clock' | 'sources' | 'fetchers'>;

export async function addCalendarFromForm(
  deps: CalendarDeps,
  formData: FormData,
  fetchIcs: FetchIcs,
): Promise<CalendarFormResult> {
  const added = await addCalendarLink(
    deps.db,
    {
      url: String(formData.get('url') ?? ''),
      name: String(formData.get('name') ?? ''),
    },
    fetchIcs,
    deps.clock.now(),
  );
  if (!added.ok) {
    return added;
  }
  const refreshed = await refreshCalendar(deps);
  return refreshed.status === 'failed'
    ? {
        ok: false,
        message: `${added.message} The calendar could not refresh yet: ${refreshed.error ?? 'unknown error'}`,
      }
    : { ok: true, message: `${added.message} It is on the display from the next refresh.` };
}

export async function removeCalendar(deps: CalendarDeps, id: string): Promise<void> {
  if (await removeCalendarLink(deps.db, id)) {
    await refreshCalendar(deps);
  }
}

function refreshCalendar(deps: CalendarDeps) {
  return refreshSourceNow({
    db: deps.db,
    now: deps.clock.now(),
    sources: deps.sources,
    fetchers: deps.fetchers,
    id: CALENDAR_SOURCE_ID,
  });
}
