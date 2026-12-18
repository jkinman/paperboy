/**
 * Stored layouts: the serialisable shape a layout takes at rest (web/SPEC.md →
 * Layout, → Schema → layouts).
 *
 * A rendered {@link import('../rendering').Layout} holds widget *functions*, so
 * it cannot be stored. What goes in the database is the same arrangement with
 * each widget named by a registry `type` and its per-instance `settings`; the
 * layout store turns these back into render layouts by looking the type up in
 * the widget registry.
 */

import type { QuantiseMode, WidgetBox } from '../rendering';

/** One widget placed on a stored layout, as JSON in the database. */
export interface StoredWidgetInstance {
  /** Identifies the instance within the layout. */
  readonly id: string;
  /** The widget registry key, e.g. `hello`. See `rendering/widgets`. */
  readonly type: string;
  /** Where it sits on the 800x480 panel. */
  readonly box: WidgetBox;
  /** Per-instance settings (e.g. which calendars, how many days). */
  readonly settings?: Readonly<Record<string, unknown>>;
  /** Defaults to `threshold`. */
  readonly quantise?: QuantiseMode;
}

/** A layout's content, the `name` plus its ordered widget instances. */
export interface StoredLayoutData {
  readonly name: string;
  readonly widgets: readonly StoredWidgetInstance[];
}
