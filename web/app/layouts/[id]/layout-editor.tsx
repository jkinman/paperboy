'use client';

/**
 * The layout canvas (web/SPEC.md → Dashboard screens → Layout editor).
 *
 * The browser half of the editor: an 800×480 canvas that scales to the phone,
 * with the 4×3 grid drawn over it. A widget is dragged to move, or its
 * bottom-right corner dragged to resize; both snap through the same pure grid
 * module the server saves with, so the canvas shows exactly the placement that
 * will be stored, and an overlap is refused before it is sent. Every committed
 * change saves through the editor's server action and asks it for a fresh
 * preview, which is the real frame renderer's PNG — never a browser mock-up.
 *
 * The canvas holds the draft in React state between edits; the server is the
 * only thing that writes. Widget settings are per-instance JSON, edited raw
 * because no widget reads them yet.
 */

import * as React from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  GRID_CELL_HEIGHT,
  GRID_CELL_WIDTH,
  GRID_COLUMNS,
  GRID_ROWS,
  cellsToBox,
  findFreeSpot,
  moveWidget,
  overlaps,
  placeWidget,
  removeWidget,
  resizeWidget,
  setWidgetSettings,
  snapBox,
} from '@/dashboard/layout-grid';
import type { WidgetOption } from '@/dashboard/layouts';
import type { StoredWidgetInstance } from '@/layouts/types';
import type { WidgetBox } from '@/rendering/types';
import { cn } from '@/lib/utils';

import { previewLayoutAction, saveLayoutAction } from '../actions';

/** What a pointer drag is doing, captured when it starts. */
interface Drag {
  readonly id: string;
  readonly kind: 'move' | 'resize';
  readonly startX: number;
  readonly startY: number;
  readonly origin: WidgetBox;
  /** Panel pixels per CSS pixel, in each axis. */
  readonly scaleX: number;
  readonly scaleY: number;
}

export function LayoutEditor({
  layoutId,
  options,
  initialWidgets,
  initialPreview,
}: {
  readonly layoutId: string;
  readonly options: readonly WidgetOption[];
  readonly initialWidgets: readonly StoredWidgetInstance[];
  readonly initialPreview: string;
}) {
  const [widgets, setWidgets] = React.useState<StoredWidgetInstance[]>(() => [
    ...initialWidgets,
  ]);
  const [preview, setPreview] = React.useState(initialPreview);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [ghost, setGhost] = React.useState<WidgetBox | null>(null);
  const [addType, setAddType] = React.useState(options[0]?.type ?? '');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<string | null>(null);

  const canvasRef = React.useRef<HTMLDivElement>(null);
  const drag = React.useRef<Drag | null>(null);
  /** The latest commit's sequence, so a slow preview cannot overwrite a newer one. */
  const commitSeq = React.useRef(0);

  const labels = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const option of options) {
      map.set(option.type, option.label);
    }
    return map;
  }, [options]);

  const selected = widgets.find((widget) => widget.id === selectedId) ?? null;

  /** Saves the draft and re-renders the preview from the server. */
  async function commit(next: readonly StoredWidgetInstance[]) {
    const seq = (commitSeq.current += 1);
    setWidgets([...next]);
    setError(null);
    setBusy(true);
    try {
      const saved = await saveLayoutAction(layoutId, [...next]);
      if (seq !== commitSeq.current) {
        return;
      }
      if (!saved.ok) {
        setStatus(null);
        setError(saved.message);
        return;
      }
      const rendered = await previewLayoutAction([...next]);
      if (seq !== commitSeq.current) {
        return;
      }
      if (!rendered.ok) {
        setStatus(null);
        setError(rendered.message);
        return;
      }
      setPreview(rendered.png);
      setStatus(saved.message);
    } catch {
      if (seq === commitSeq.current) {
        setStatus(null);
        setError('The server could not save that change. Try again.');
      }
    } finally {
      if (seq === commitSeq.current) {
        setBusy(false);
      }
    }
  }

  /** The box a pointer event puts the dragged widget in, before snapping. */
  function rawBox(event: React.PointerEvent, moving: Drag): WidgetBox {
    const dx = (event.clientX - moving.startX) * moving.scaleX;
    const dy = (event.clientY - moving.startY) * moving.scaleY;
    if (moving.kind === 'resize') {
      return {
        x: moving.origin.x,
        y: moving.origin.y,
        w: moving.origin.w + dx,
        h: moving.origin.h + dy,
      };
    }
    return {
      x: moving.origin.x + dx,
      y: moving.origin.y + dy,
      w: moving.origin.w,
      h: moving.origin.h,
    };
  }

  function startDrag(event: React.PointerEvent, widget: StoredWidgetInstance) {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return;
    }
    const kind =
      (event.target as HTMLElement).dataset.resize === 'true' ? 'resize' : 'move';
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      id: widget.id,
      kind,
      startX: event.clientX,
      startY: event.clientY,
      origin: widget.box,
      scaleX: PANEL_WIDTH / rect.width,
      scaleY: PANEL_HEIGHT / rect.height,
    };
    setSelectedId(widget.id);
    setDragId(widget.id);
    setGhost(widget.box);
  }

  function onPointerMove(event: React.PointerEvent) {
    const moving = drag.current;
    if (moving === null) {
      return;
    }
    setGhost(snapBox(rawBox(event, moving)));
  }

  function onPointerUp(event: React.PointerEvent) {
    const moving = drag.current;
    drag.current = null;
    setDragId(null);
    setGhost(null);
    if (moving === null) {
      return;
    }
    const box = snapBox(rawBox(event, moving));
    const result =
      moving.kind === 'resize'
        ? resizeWidget(widgets, moving.id, box)
        : moveWidget(widgets, moving.id, box);
    if (!result.ok) {
      setError(
        result.reason === 'overlap'
          ? `That would overlap ${result.conflicts.join(', ')}.`
          : 'That widget is gone.',
      );
      return;
    }
    void commit(result.widgets);
  }

  function addWidget() {
    const option = options.find((candidate) => candidate.type === addType);
    if (option === undefined) {
      return;
    }
    const spot = findFreeSpot(widgets, option.defaultCols, option.defaultRows);
    if (spot === null) {
      setError('The panel is full — remove or shrink a widget first.');
      return;
    }
    const instance: StoredWidgetInstance = {
      id: newId(option.type),
      type: option.type,
      box: cellsToBox(spot),
    };
    const result = placeWidget(widgets, instance);
    if (!result.ok) {
      setError('That spot is taken.');
      return;
    }
    setSelectedId(instance.id);
    void commit(result.widgets);
  }

  function applySettings(
    id: string,
    settings: Readonly<Record<string, unknown>> | undefined,
  ) {
    void commit(setWidgetSettings(widgets, id, settings));
  }

  function remove(widget: StoredWidgetInstance) {
    setSelectedId(null);
    void commit(removeWidget(widgets, widget.id));
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="gap-1.5">
          <CardTitle>Canvas</CardTitle>
          <CardDescription>
            Add a widget, drag it to move, or drag its bottom-right corner to
            resize. It snaps to the 4×3 grid and cannot overlap another widget.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="add-widget">Add</Label>
              <select
                id="add-widget"
                value={addType}
                onChange={(event) => setAddType(event.target.value)}
                className="flex h-9 w-48 rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm"
              >
                {options.map((option) => (
                  <option key={option.type} value={option.type}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              onClick={addWidget}
              disabled={busy || options.length === 0}
            >
              Add widget
            </Button>
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {busy ? 'Saving…' : status}
            </span>
          </div>

          <div className="overflow-hidden rounded-md border bg-white">
            <div
              ref={canvasRef}
              className="relative aspect-[5/3] w-full touch-none select-none"
            >
              {Array.from({ length: GRID_COLUMNS - 1 }, (_, index) => (
                <div
                  key={`col-${index}`}
                  className="pointer-events-none absolute inset-y-0 border-l border-dashed border-black/15"
                  style={{ left: percent((index + 1) * GRID_CELL_WIDTH, PANEL_WIDTH) }}
                />
              ))}
              {Array.from({ length: GRID_ROWS - 1 }, (_, index) => (
                <div
                  key={`row-${index}`}
                  className="pointer-events-none absolute inset-x-0 border-t border-dashed border-black/15"
                  style={{ top: percent((index + 1) * GRID_CELL_HEIGHT, PANEL_HEIGHT) }}
                />
              ))}
              {widgets.map((widget) => {
                const box =
                  dragId === widget.id && ghost !== null ? ghost : widget.box;
                const isSelected = widget.id === selectedId;
                const conflict =
                  dragId === widget.id && ghost !== null
                    ? widgets.some(
                        (other) =>
                          other.id !== widget.id && overlaps(ghost, other.box),
                      )
                    : false;
                return (
                  <div
                    key={widget.id}
                    role="button"
                    tabIndex={0}
                    aria-label={labels.get(widget.type) ?? widget.type}
                    onPointerDown={(event) => startDrag(event, widget)}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    className={cn(
                      'absolute touch-none overflow-hidden rounded-sm border-2 bg-neutral-100',
                      conflict
                        ? 'border-destructive bg-destructive/10'
                        : isSelected
                          ? 'border-primary'
                          : 'border-neutral-400',
                    )}
                    style={{
                      left: percent(box.x, PANEL_WIDTH),
                      top: percent(box.y, PANEL_HEIGHT),
                      width: percent(box.w, PANEL_WIDTH),
                      height: percent(box.h, PANEL_HEIGHT),
                    }}
                  >
                    <span className="block truncate px-1 pt-0.5 text-[10px] font-medium leading-tight text-neutral-700">
                      {labels.get(widget.type) ?? widget.type}
                    </span>
                    <span
                      data-resize="true"
                      className="absolute bottom-0 right-0 size-4 cursor-se-resize rounded-tl-sm border-l border-t border-neutral-400 bg-white"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {selected === null ? (
        <p className="text-sm text-muted-foreground">
          Select a widget on the canvas to edit its settings or remove it.
        </p>
      ) : (
        <WidgetSettings
          key={selected.id}
          widget={selected}
          label={labels.get(selected.type) ?? selected.type}
          busy={busy}
          onApply={(settings) => applySettings(selected.id, settings)}
          onRemove={() => remove(selected)}
        />
      )}

      <Preview preview={preview} busy={busy} />

      {error === null ? null : (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

/** The live preview: the server's PNG at 1:1 and 2×, scrolling on a phone. */
function Preview({ preview, busy }: { readonly preview: string; readonly busy: boolean }) {
  const src = `data:image/png;base64,${preview}`;
  return (
    <Card>
      <CardHeader className="gap-1.5">
        <CardTitle>Preview</CardTitle>
        <CardDescription>
          The real server-rendered frame (Satori → PNG), not a browser mock-up.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">
            1:1 · {PANEL_WIDTH}×{PANEL_HEIGHT}
          </span>
          <div className="overflow-x-auto rounded-md border">
            {/* eslint-disable-next-line @next/next/no-img-element -- a data-URL panel PNG */}
            <img
              src={src}
              alt="Layout preview at 1:1"
              width={PANEL_WIDTH}
              height={PANEL_HEIGHT}
              className="block max-w-none"
              style={{ imageRendering: 'pixelated' }}
            />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">
            2× · {PANEL_WIDTH * 2}×{PANEL_HEIGHT * 2}
          </span>
          <div className="overflow-x-auto rounded-md border">
            {/* eslint-disable-next-line @next/next/no-img-element -- a data-URL panel PNG */}
            <img
              src={src}
              alt="Layout preview at 2x"
              width={PANEL_WIDTH * 2}
              height={PANEL_HEIGHT * 2}
              className="block max-w-none"
              style={{ imageRendering: 'pixelated' }}
            />
          </div>
        </div>
        {busy ? (
          <p className="text-sm text-muted-foreground">Rendering…</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** One selected widget's settings, edited as JSON, and its remove button. */
function WidgetSettings({
  widget,
  label,
  busy,
  onApply,
  onRemove,
}: {
  readonly widget: StoredWidgetInstance;
  readonly label: string;
  readonly busy: boolean;
  readonly onApply: (
    settings: Readonly<Record<string, unknown>> | undefined,
  ) => void;
  readonly onRemove: () => void;
}) {
  const [text, setText] = React.useState(() =>
    JSON.stringify(widget.settings ?? {}, null, 2),
  );
  const [parseError, setParseError] = React.useState<string | null>(null);

  function save() {
    const trimmed = text.trim();
    if (trimmed === '') {
      setParseError(null);
      onApply(undefined);
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      setParseError('That is not valid JSON.');
      return;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      setParseError('Settings must be a JSON object, e.g. { "days": 3 }.');
      return;
    }
    setParseError(null);
    onApply(parsed as Record<string, unknown>);
  }

  return (
    <Card>
      <CardHeader className="gap-1.5">
        <CardTitle>{label} settings</CardTitle>
        <CardDescription>
          Per-instance settings, stored as JSON on the widget. Box:{' '}
          {widget.box.x}, {widget.box.y} · {widget.box.w}×{widget.box.h}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Label htmlFor="widget-settings">Settings (JSON)</Label>
        <textarea
          id="widget-settings"
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          spellCheck={false}
          className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        {parseError === null ? null : (
          <p className="text-sm text-destructive">{parseError}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={save} disabled={busy}>
            Save settings
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onRemove}
            disabled={busy}
          >
            Remove widget
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** A grid coordinate as a CSS percentage. */
function percent(value: number, total: number): string {
  return `${(value / total) * 100}%`;
}

/** A fresh, unique widget id, namespaced by the widget type. */
function newId(type: string): string {
  const uuid =
    globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `${type}-${uuid.slice(0, 8)}`;
}
