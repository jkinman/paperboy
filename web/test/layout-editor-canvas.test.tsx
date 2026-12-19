/**
 * The layout canvas's remove control (web/SPEC.md → Dashboard screens → Layout
 * editor).
 *
 * Every widget on the canvas carries its own × button, so it can be removed
 * without first selecting it and finding a button below the canvas.
 */

import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { LayoutEditor } from '../app/layouts/[id]/layout-editor';
import { cellsToBox } from '../src/dashboard/layouts';
import type { StoredWidgetInstance } from '../src/layouts/types';

const OPTIONS = [
  {
    type: 'hello',
    label: 'Hello',
    defaultCols: 2,
    defaultRows: 1,
    settingsFields: [],
    settingsHelp: 'Hello has no settings.',
  },
  {
    type: 'calendar',
    label: 'Calendar',
    defaultCols: 2,
    defaultRows: 3,
    settingsFields: [],
    settingsHelp: 'Calendar has no settings.',
  },
] as const;

describe('the layout canvas', () => {
  it('renders an X remove button on every widget on the canvas', () => {
    const widgets: StoredWidgetInstance[] = [
      {
        id: 'hello-1',
        type: 'hello',
        box: cellsToBox({ col: 0, row: 0, cols: 2, rows: 1 }),
      },
      {
        id: 'calendar-1',
        type: 'calendar',
        box: cellsToBox({ col: 2, row: 0, cols: 2, rows: 3 }),
      },
    ];

    const html = renderToString(
      <LayoutEditor
        layoutId="home"
        options={OPTIONS}
        initialWidgets={widgets}
        initialPreview=""
      />,
    );

    expect(html.match(/aria-label="Remove Hello"/g)).toHaveLength(1);
    expect(html.match(/aria-label="Remove Calendar"/g)).toHaveLength(1);
    expect(html).toContain('press its × to remove it');
  });
});
