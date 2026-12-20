'use client';

import {
  useEffect,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { BrowserDeviceFrame as DisplayFrame } from '../browser-device/core';
import { browserLocalStorage } from '../lib/browser-storage';
import { drawFrame } from './paint';

export const KEY_STRIP_HIDE_MS = 5_000;
export const INSTALL_HINT_DISMISSED_KEY =
  'paperboy.display.installHintDismissed';

export function PanelStage({
  onTap,
  children,
}: {
  readonly onTap?: () => void;
  readonly children: ReactNode;
}) {
  return (
    <main
      className="fixed inset-0 flex touch-none items-center justify-center overflow-hidden overscroll-none bg-black select-none"
      style={{
        overscrollBehavior: 'none',
        touchAction: 'none',
        WebkitTapHighlightColor: 'transparent',
        WebkitTouchCallout: 'none',
        WebkitUserSelect: 'none',
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        className="relative"
        style={{
          width: `min(100vw, calc(100dvh * ${PANEL_WIDTH} / ${PANEL_HEIGHT}))`,
          aspectRatio: `${PANEL_WIDTH} / ${PANEL_HEIGHT}`,
          maxWidth: '100vw',
          maxHeight: '100dvh',
        }}
        onClick={onTap}
      >
        {children}
      </div>
      <InstallHint />
    </main>
  );
}

export function useFramePaint(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  frame: DisplayFrame | null,
): void {
  useEffect(() => {
    drawFrame(canvasRef.current, frame);
  }, [frame, canvasRef]);
}

export function useKeyStrip(): {
  readonly visible: boolean;
  toggle(): void;
} {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!visible) {
      return;
    }
    const handle = window.setTimeout(() => {
      setVisible(false);
    }, KEY_STRIP_HIDE_MS);
    return () => window.clearTimeout(handle);
  }, [visible]);

  return {
    visible,
    toggle: () => setVisible((current) => !current),
  };
}

export function KeyStripShell({ children }: { readonly children: ReactNode }) {
  const stopBubble = (event: { stopPropagation(): void }) => {
    event.stopPropagation();
  };

  return (
    <div
      className="absolute bottom-3 left-1/2 flex -translate-x-1/2 touch-none flex-col items-center gap-2 rounded-xl border border-white/20 bg-black/85 px-3 py-2 text-white shadow-lg backdrop-blur-sm select-none"
      style={{ touchAction: 'none', WebkitTouchCallout: 'none' }}
      onClick={stopBubble}
      onPointerDown={stopBubble}
    >
      {children}
    </div>
  );
}

export function StripButton({
  disabled,
  onClick,
  children,
}: {
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className="min-w-16 rounded-lg border border-white/25 px-3 py-2 text-sm font-medium tracking-wide uppercase active:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function OfflineBadge() {
  return (
    <div className="pointer-events-none absolute right-3 bottom-3 flex items-center gap-2 rounded border border-amber-500 bg-white/90 px-2 py-1 text-xs font-medium text-amber-700">
      <span className="size-2 rounded-full bg-amber-500" aria-hidden />
      Offline
    </div>
  );
}

export function InstallHint() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(
      !browserStandalone() && !readDismissed(browserLocalStorage()),
    );
  }, []);

  if (!visible) {
    return null;
  }

  return (
    <div
      className="absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/20 bg-black/85 px-3 py-1.5 text-xs text-white shadow-lg"
      role="status"
    >
      <span>Add to Home Screen for full-screen</span>
      <button
        type="button"
        aria-label="Dismiss Add to Home Screen hint"
        className="rounded-full px-1 text-sm leading-none text-white/70 hover:text-white"
        onClick={() => {
          writeDismissed(browserLocalStorage());
          setVisible(false);
        }}
      >
        ×
      </button>
    </div>
  );
}

interface InstallHintStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function readDismissed(storage: InstallHintStorage | null): boolean {
  if (storage === null) {
    return false;
  }
  try {
    return storage.getItem(INSTALL_HINT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(storage: InstallHintStorage | null): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(INSTALL_HINT_DISMISSED_KEY, '1');
  } catch {
  }
}

function browserStandalone(): boolean {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(display-mode: standalone)').matches) {
        return true;
      }
    } catch {
    }
  }
  return (
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { readonly standalone?: boolean }).standalone ===
      true
  );
}
