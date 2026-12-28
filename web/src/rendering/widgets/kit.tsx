import type { ReactNode } from 'react';

import { DISPLAY_FAMILY } from '../fonts';
import { clamp } from '../../lib/clamp';
import type { WidgetSize } from '../types';

export const INK = '#000000';
export const DARK = '#555555';
export const LIGHT = '#aaaaaa';
export const PAPER = '#ffffff';

export const DISPLAY = DISPLAY_FAMILY;

export const BAND_HEIGHT = 30;

export const ellipsis = {
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
} as const;

export function gutter(size: WidgetSize): number {
  return size.width <= 200 ? 12 : 16;
}

export function bodyHeight(size: WidgetSize): number {
  return size.height - BAND_HEIGHT;
}

export function Band({
  label,
  meta,
  size,
}: {
  label: string;
  meta?: string | null;
  size: WidgetSize;
}) {
  const narrow = size.width <= 200;
  return (
    <div
      style={{
        display: 'flex',
        flexShrink: 0,
        height: BAND_HEIGHT,
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        padding: `0 ${gutter(size)}px`,
        backgroundColor: INK,
        color: PAPER,
        fontSize: narrow ? 12 : 13,
        fontWeight: 800,
        letterSpacing: narrow ? 1.1 : 1.6,
        textTransform: 'uppercase',
      }}
    >
      <span style={{ ...ellipsis, flexShrink: 0, maxWidth: meta ? '65%' : '100%' }}>{label}</span>
      {meta ? (
        <span style={{ ...ellipsis, flexShrink: 1, minWidth: 0, fontWeight: 600 }}>{meta}</span>
      ) : null}
    </div>
  );
}

export function Panel({
  label,
  meta,
  size,
  padding,
  children,
}: {
  label: string;
  meta?: string | null;
  size: WidgetSize;
  padding?: string;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: size.width,
        height: size.height,
        backgroundColor: PAPER,
        color: INK,
        overflow: 'hidden',
      }}
    >
      <Band label={label} meta={meta} size={size} />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flexGrow: 1,
          minHeight: 0,
          padding: padding ?? `10px ${gutter(size)}px`,
          overflow: 'hidden',
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function EmptyPanel({
  label,
  message,
  size,
}: {
  label: string;
  message: string;
  size: WidgetSize;
}) {
  return (
    <Panel label={label} size={size}>
      <div
        style={{
          display: 'flex',
          flexGrow: 1,
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          fontSize: size.width <= 200 ? (message.length > 60 ? 12 : 16) : message.length > 60 && size.height <= 160 ? 17 : 20,
          fontWeight: 600,
          color: DARK,
        }}
      >
        {message}
      </div>
    </Panel>
  );
}

export function Pill({
  children,
  inverse = true,
  small = false,
}: {
  children: ReactNode;
  inverse?: boolean;
  small?: boolean;
}) {
  return (
    <span
      style={{
        display: 'flex',
        flexShrink: 0,
        alignItems: 'center',
        padding: small ? '0 5px' : '1px 7px',
        borderRadius: 4,
        border: `2px solid ${INK}`,
        backgroundColor: inverse ? INK : PAPER,
        color: inverse ? PAPER : INK,
        fontSize: small ? 10 : 11,
        fontWeight: 800,
        letterSpacing: 1,
        textTransform: 'uppercase',
        lineHeight: 1.3,
      }}
    >
      {children}
    </span>
  );
}

export function SegmentBar({
  fraction,
  segments,
  height,
  weekLeft = null,
}: {
  fraction: number;
  segments: number;
  height: number;
  weekLeft?: number | null;
}) {
  const filled = Math.round(clamp(fraction, 0, 1) * segments);
  const gap = segments > 12 ? 3 : 2;
  return (
    <div style={{ display: 'flex', position: 'relative', flexGrow: 1, gap, height }}>
      {Array.from({ length: segments }, (_, index) => (
        <div
          key={index}
          style={{
            display: 'flex',
            flexGrow: 1,
            flexBasis: 0,
            height,
            backgroundColor: index < filled ? INK : LIGHT,
          }}
        />
      ))}
      {weekLeft === null ? null : <WeekChevron left={weekLeft} height={chevronHeight(height)} />}
    </div>
  );
}

export function chevronHeight(barHeight: number): number {
  return Math.round(clamp(barHeight * 0.6, 9, 20));
}

function WeekChevron({ left, height }: { left: number; height: number }) {
  const width = Math.round(height * 1.5);
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 3 2"
      style={{ position: 'absolute', top: -height - 1, left: `${clamp(left, 0, 100)}%`, marginLeft: -width / 2 }}
    >
      <polygon points="0,0 3,0 1.5,2" fill={INK} />
    </svg>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <span
      style={{
        display: 'flex',
        fontSize: 11,
        fontWeight: 800,
        letterSpacing: 1.5,
        textTransform: 'uppercase',
      }}
    >
      {children}
    </span>
  );
}
