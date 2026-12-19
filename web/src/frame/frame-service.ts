import { createHash } from 'node:crypto';

import { eq } from 'drizzle-orm';
import {
  PANEL_WIDTH,
  type FrameFormat,
  type FrameWindow,
  type RefreshKind,
} from 'protocol';

import type { Db } from '../db/client';
import { frames, type DeviceMode } from '../db/schema';
import {
  helloLayout,
  render,
  type Layout,
  type RenderedFrame,
  type WidgetData,
} from '../rendering';
import { planRefresh, type RefreshPlan } from './refresh-planner';

const BW1_ROW_BYTES = PANEL_WIDTH / 8;

export interface FrameInputs {
  readonly layout: Layout;
  readonly data: WidgetData;
  readonly badge: boolean;
  readonly mode: DeviceMode;
  readonly attention: boolean;
  readonly format: FrameFormat;
}

export interface Frame {
  readonly etag: string;
  readonly format: FrameFormat;
  readonly refresh: RefreshKind;
  readonly body: Uint8Array;
  readonly png: Uint8Array;
  readonly renderedAt: Date;
  readonly window?: FrameWindow;
  readonly layoutId: string | null;
  readonly lastFullAt: Date | null;
  readonly gray2: Uint8Array | null;
}

export interface FrameForOptions {
  readonly forceFull?: boolean;
}

export function defaultFrameInputs(): FrameInputs {
  return {
    layout: helloLayout,
    data: {},
    badge: false,
    mode: 'pinned',
    attention: false,
    format: 'gray2',
  };
}

export async function frameFor(
  db: Db,
  deviceId: string,
  inputs: FrameInputs,
  now: Date,
  options: FrameForOptions = {},
): Promise<Frame> {
  const forceFull = options.forceFull === true;
  const etag = frameEtag(inputs);
  const previous = await lastFrame(db, deviceId);

  if (!forceFull && previous !== null && previous.etag === etag) {
    return previous;
  }

  const rendered = await render(inputs.layout, inputs.data, {
    badge: inputs.badge ? inputs.mode : null,
  });
  const plan: RefreshPlan =
    previous === null
      ? { kind: 'full' }
      : planRefresh({
          forceFull,
          previous,
          layoutId: inputs.layout.id,
          nextGray2: rendered.gray2,
          now,
        });

  if (plan.kind === 'none') {
    if (previous === null) {
      throw new Error('the refresh planner chose `none` with no previous frame');
    }
    const frame: Frame = {
      ...previous,
      etag,
      renderedAt: now,
      layoutId: inputs.layout.id,
      gray2: rendered.gray2,
    };
    await storeFrame(db, deviceId, frame, now);
    return frame;
  }

  const frame = buildFrame(plan, etag, rendered, inputs, previous, now);
  await storeFrame(db, deviceId, frame, now);
  return frame;
}

export async function renderFullFrame(
  inputs: FrameInputs,
  now: Date,
): Promise<Frame> {
  const rendered = await render(inputs.layout, inputs.data, {
    badge: inputs.badge ? inputs.mode : null,
  });
  return fullFrame(frameEtag(inputs), inputs, rendered, now);
}

export async function lastFrame(
  db: Db,
  deviceId: string,
): Promise<Frame | null> {
  const rows = await db
    .select()
    .from(frames)
    .where(eq(frames.deviceId, deviceId))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  return {
    etag: row.etag,
    format: row.format as FrameFormat,
    refresh: row.refresh as RefreshKind,
    body: new Uint8Array(row.body),
    png: new Uint8Array(row.png),
    renderedAt: row.renderedAt,
    window: row.window === null ? undefined : parseWindow(row.window),
    layoutId: row.layoutId,
    lastFullAt: row.lastFullAt,
    gray2: row.gray2 === null ? null : new Uint8Array(row.gray2),
  };
}

export async function recordFrameSent(
  db: Db,
  deviceId: string,
  at: Date,
): Promise<void> {
  await db.update(frames).set({ sentAt: at }).where(eq(frames.deviceId, deviceId));
}

export function sliceBw1Window(
  packed: Uint8Array,
  window: FrameWindow,
): Uint8Array {
  const bytesPerRow = window.w / 8;
  const firstColumn = window.x / 8;
  const sliced = new Uint8Array(bytesPerRow * window.h);
  for (let row = 0; row < window.h; row += 1) {
    const source = (window.y + row) * BW1_ROW_BYTES + firstColumn;
    sliced.set(packed.subarray(source, source + bytesPerRow), row * bytesPerRow);
  }
  return sliced;
}

export function frameInputHash(inputs: FrameInputs): string {
  return createHash('sha256').update(canonicalise(inputs)).digest('hex');
}

export function frameEtag(inputs: FrameInputs): string {
  return `"${frameInputHash(inputs)}"`;
}

export function ifNoneMatchSatisfied(
  header: string | null,
  etag: string,
): boolean {
  if (header === null) {
    return false;
  }
  const current = stripWeak(etag);
  return header.split(',').some((candidate) => {
    const value = candidate.trim();
    return value === '*' || stripWeak(value) === current;
  });
}

function fullFrame(
  etag: string,
  inputs: FrameInputs,
  rendered: RenderedFrame,
  now: Date,
): Frame {
  return {
    etag,
    format: 'gray2',
    refresh: 'full',
    body: rendered.gray2,
    png: rendered.png,
    renderedAt: now,
    layoutId: inputs.layout.id,
    lastFullAt: now,
    gray2: rendered.gray2,
  };
}

function buildFrame(
  plan: Exclude<RefreshPlan, { kind: 'none' }>,
  etag: string,
  rendered: RenderedFrame,
  inputs: FrameInputs,
  previous: Frame | null,
  now: Date,
): Frame {
  const common = {
    etag,
    png: rendered.png,
    renderedAt: now,
    layoutId: inputs.layout.id,
    gray2: rendered.gray2,
  } as const;

  if (plan.kind === 'full') {
    return fullFrame(etag, inputs, rendered, now);
  }

  const lastFullAt = previous?.lastFullAt ?? now;
  if (plan.kind === 'fast') {
    return {
      ...common,
      format: 'bw1',
      refresh: 'fast',
      body: rendered.bw1,
      lastFullAt,
    };
  }

  return {
    ...common,
    format: 'bw1',
    refresh: 'partial',
    body: sliceBw1Window(rendered.bw1, plan.window),
    window: plan.window,
    lastFullAt,
  };
}

function canonicalise(inputs: FrameInputs): string {
  return JSON.stringify({
    layout: {
      id: inputs.layout.id,
      widgets: inputs.layout.widgets.map((instance) => ({
        id: instance.id,
        type: instance.type,
        settings: instance.settings,
        box: instance.box,
        quantise: instance.quantise ?? 'threshold',
      })),
    },
    data: inputs.data,
    badge: inputs.badge ? inputs.mode : false,
    attention: inputs.attention,
    format: inputs.format,
  });
}

async function storeFrame(
  db: Db,
  deviceId: string,
  frame: Frame,
  now: Date,
): Promise<void> {
  const values = {
    deviceId,
    etag: frame.etag,
    format: frame.format,
    refresh: frame.refresh,
    body: Buffer.from(frame.body),
    png: Buffer.from(frame.png),
    renderedAt: now,
    sentAt: now,
    layoutId: frame.layoutId,
    lastFullAt: frame.lastFullAt,
    window: frame.window === undefined ? null : formatWindow(frame.window),
    gray2: frame.gray2 === null ? null : Buffer.from(frame.gray2),
  };
  await db
    .insert(frames)
    .values(values)
    .onConflictDoUpdate({ target: frames.deviceId, set: values });
}

function formatWindow(window: FrameWindow): string {
  return `${window.x},${window.y},${window.w},${window.h}`;
}

function parseWindow(value: string): FrameWindow {
  const [x, y, w, h] = value.split(',').map(Number);
  return { x, y, w, h };
}

function stripWeak(etag: string): string {
  return etag.startsWith('W/') ? etag.slice(2) : etag;
}
