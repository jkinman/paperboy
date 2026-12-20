import type { ApiDeps } from '../api/deps';
import { refreshSourceNow } from '../sources/refresh';
import { addTodoLink, removeTodoLink } from '../todo';
import { TODO_SOURCE_ID } from '../todo/constants';
import type { FetchText } from '../todo/source';

export interface TodoFormResult {
  readonly ok: boolean;
  readonly message: string;
}

type TodoDeps = Pick<ApiDeps, 'db' | 'clock' | 'sources' | 'fetchers'>;

export async function addTodoFromForm(
  deps: TodoDeps,
  formData: FormData,
  fetchText: FetchText,
): Promise<TodoFormResult> {
  const added = await addTodoLink(
    deps.db,
    {
      url: String(formData.get('url') ?? ''),
      name: String(formData.get('name') ?? ''),
    },
    fetchText,
    deps.clock.now(),
  );
  if (!added.ok) {
    return added;
  }
  const refreshed = await refreshTodo(deps);
  return refreshed.status === 'failed'
    ? {
        ok: false,
        message: `${added.message} The list could not refresh yet: ${refreshed.error ?? 'unknown error'}`,
      }
    : { ok: true, message: `${added.message} It is on the display from the next refresh.` };
}

export async function removeTodo(deps: TodoDeps, id: string): Promise<void> {
  if (await removeTodoLink(deps.db, id)) {
    await refreshTodo(deps);
  }
}

function refreshTodo(deps: TodoDeps) {
  return refreshSourceNow({
    db: deps.db,
    now: deps.clock.now(),
    sources: deps.sources,
    fetchers: deps.fetchers,
    id: TODO_SOURCE_ID,
  });
}
