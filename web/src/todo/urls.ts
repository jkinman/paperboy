import type { Db } from '../db/client';
import { listLayouts } from '../layouts';
import { normaliseTodoUrl } from './links';

export async function listTodoUrls(db: Db): Promise<string[]> {
  const layouts = await listLayouts(db);
  const urls = new Set<string>();
  for (const layout of layouts) {
    for (const widget of layout.widgets) {
      if (widget.type !== 'todo') {
        continue;
      }
      const raw = widget.settings?.url;
      if (typeof raw !== 'string') {
        continue;
      }
      const normalised = normaliseTodoUrl(raw);
      if (normalised !== null) {
        urls.add(normalised.url);
      }
    }
  }
  return [...urls];
}
