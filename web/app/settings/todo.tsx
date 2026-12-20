import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { TodoLinkView } from '@/todo';

import { removeTodoAction } from './actions';
import { AddTodoForm } from './todo-form';

export function TodoSection({
  links,
}: {
  readonly links: readonly TodoLinkView[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>To-do lists</CardTitle>
        <CardDescription>
          Paste a Google Doc or Sheet link. Paperboy reads it and turns it into a
          to-do list on the display. In Docs or Sheets, click Share → General
          access → Anyone with the link (Viewer) so Paperboy can read it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <AddTodoForm />
        {links.length === 0 ? (
          <p className="text-sm text-muted-foreground">No links added yet.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-md border">
            {links.map((link) => (
              <li
                key={link.id}
                className="flex items-center justify-between gap-4 px-4 py-3"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="font-medium">{link.name}</span>
                  <span className="truncate font-mono text-xs text-muted-foreground">
                    {link.maskedUrl}
                  </span>
                </div>
                <form action={removeTodoAction.bind(null, link.id)}>
                  <Button type="submit" variant="outline" size="sm">
                    Remove
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
