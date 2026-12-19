/**
 * The public types of the frame renderer (web/SPEC.md → Frame renderer).
 *
 * A layout is a list of widget instances positioned on the 800x480 panel. A
 * widget is a pure function of `(data, size)` that never fetches, so rendering
 * is fast, deterministic and testable.
 */

import type { ReactNode } from 'react';

import type { BadgeMode } from './badge';

/** The laid-out size of a widget, in panel pixels. */
export interface WidgetSize {
  readonly width: number;
  readonly height: number;
}

/** Source data a widget renders from. Widgets never fetch. */
export type WidgetData = Readonly<Record<string, unknown>>;

/**
 * A widget: a pure function of `(data, size, settings)` returning JSX within
 * Satori's subset. `settings` is the instance's typed per-widget configuration.
 */
export type Widget = (
  data: WidgetData,
  size: WidgetSize,
  settings?: Readonly<Record<string, unknown>>,
) => ReactNode;

/**
 * How a region is quantised to the panel's 4 grays: `threshold` (hard edges)
 * for text and UI, `dither` for charts and images.
 */
export type QuantiseMode = 'threshold' | 'dither';

/** A widget's position and size on the panel, in pixels. */
export interface WidgetBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** One placed widget on a layout. */
export interface WidgetInstance {
  readonly id: string;
  readonly widget: Widget;
  /**
   * The widget registry key this instance was resolved from, when it came from
   * a stored layout. Part of the frame's identity: swapping a widget's type
   * must change the frame's `ETag`, even if its box is unchanged (#16).
   */
  readonly type?: string;
  /**
   * The per-instance settings the stored layout carried, when it came from one.
   * Part of the frame's identity: a settings-only edit must change the `ETag`
   * (#16). Passed to the widget as its third argument.
   */
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly box: WidgetBox;
  /** Defaults to `threshold`. */
  readonly quantise?: QuantiseMode;
}

/** An arrangement of widgets that fills the panel. */
export interface Layout {
  readonly id: string;
  readonly widgets: readonly WidgetInstance[];
}

/** Overrides for tests and previews. The panel defaults are the real ones. */
export interface RenderOptions {
  readonly width?: number;
  readonly height?: number;
  readonly background?: string;
  /**
   * The cycling/pinned badge to draw over the layout (#17), or null/undefined
   * for none. The frame service passes the device's mode when its badge is on.
   */
  readonly badge?: BadgeMode | null;
}

/** What the frame renderer produces: a reviewable PNG and the packed panel bodies. */
export interface RenderedFrame {
  /** The quantised frame as a grayscale PNG, for human review and the dashboard preview. */
  readonly png: Uint8Array;
  /** The packed 4-gray `gray2` body (96,000 bytes at 800x480). */
  readonly gray2: Uint8Array;
  /** The packed 1-bit `bw1` body (48,000 bytes at 800x480). */
  readonly bw1: Uint8Array;
}
