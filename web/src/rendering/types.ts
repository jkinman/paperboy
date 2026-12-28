import type { ReactNode } from 'react';

import type { BadgeMode } from './badge';

export interface WidgetSize {
  readonly width: number;
  readonly height: number;
}

export type WidgetData = Readonly<Record<string, unknown>>;

export type Widget = (
  data: WidgetData,
  size: WidgetSize,
  settings?: Readonly<Record<string, unknown>>,
) => ReactNode;

export type QuantiseMode = 'threshold' | 'dither';

export interface WidgetBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface WidgetInstance {
  readonly id: string;
  readonly widget: Widget;
  readonly type?: string;
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly box: WidgetBox;
  readonly quantise?: QuantiseMode;
}

export interface Layout {
  readonly id: string;
  readonly widgets: readonly WidgetInstance[];
}

export interface RenderOptions {
  readonly width?: number;
  readonly height?: number;
  readonly background?: string;
  readonly badge?: BadgeMode | null;
}

export interface RenderedFrame {
  readonly png: Uint8Array;
  readonly gray2: Uint8Array;
  readonly bw1: Uint8Array;
}
