import type { QuantiseMode, WidgetBox } from '../rendering';

export interface StoredWidgetInstance {
  readonly id: string;
  readonly type: string;
  readonly box: WidgetBox;
  readonly settings?: Readonly<Record<string, unknown>>;
  readonly quantise?: QuantiseMode;
}

export interface StoredLayoutData {
  readonly name: string;
  readonly widgets: readonly StoredWidgetInstance[];
}
