'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { BrowserDeviceFrame as DisplayFrame } from '../browser-device/core';
import {
  DEFAULT_EINK_FLASH,
  browserEinkFlashStorage,
  framePaintPlan,
  readEinkFlash,
  scheduleRefresh,
  writeEinkFlash,
} from './flash';
import {
  browserInstallHintStorage,
  browserStandalone,
  readInstallHintDismissed,
  shouldShowInstallHint,
  writeInstallHintDismissed,
} from './install';
import {
  ageKeyStrip,
  hiddenKeyStrip,
  toggleKeyStrip,
  touchKeyStrip,
  type KeyStripState,
} from './key-strip';
import { drawFrame, paintStep } from './paint';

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

export function InactiveTab({
  message,
  onUseThisTab,
}: {
  readonly message: string;
  readonly onUseThisTab: () => void;
}) {
  return (
    <main className="fixed inset-0 flex touch-none flex-col items-center justify-center gap-4 overflow-hidden overscroll-none bg-black px-6 text-center text-white select-none">
      <p className="max-w-md text-lg font-medium">{message}</p>
      <button
        type="button"
        onClick={onUseThisTab}
        className="rounded-md bg-white px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black"
      >
        Use this tab
      </button>
    </main>
  );
}

export function useEinkFlash(): {
  readonly enabled: boolean;
  readonly enabledRef: RefObject<boolean>;
  toggle(): void;
} {
  const [enabled, setEnabled] = useState(DEFAULT_EINK_FLASH);
  const enabledRef = useRef(DEFAULT_EINK_FLASH);

  useEffect(() => {
    const stored = readEinkFlash(browserEinkFlashStorage());
    enabledRef.current = stored;
    setEnabled(stored);
  }, []);

  const toggle = useCallback(() => {
    const next = !enabledRef.current;
    enabledRef.current = next;
    setEnabled(next);
    writeEinkFlash(browserEinkFlashStorage(), next);
  }, []);

  return { enabled, enabledRef, toggle };
}

export function useFramePaint(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  frame: DisplayFrame | null,
  einkFlashRef: RefObject<boolean>,
): void {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    if (frame === null) {
      drawFrame(canvas, null);
      return;
    }
    const plan = framePaintPlan(frame, einkFlashRef.current);
    if (plan.mode === 'immediate') {
      drawFrame(canvas, frame, plan.region);
      return;
    }
    return scheduleRefresh(
      plan.animation,
      {
        setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
        clearTimeout: (handle) => window.clearTimeout(handle),
      },
      (step) => paintStep(canvas, step, frame),
    );
  }, [frame, canvasRef, einkFlashRef]);
}

export function useKeyStrip(paused = false): {
  readonly strip: KeyStripState;
  toggle(): void;
  touch(): void;
  hide(): void;
} {
  const [strip, setStrip] = useState<KeyStripState>(hiddenKeyStrip);

  useEffect(() => {
    if (!strip.visible || paused) {
      return;
    }
    const handle = window.setTimeout(() => {
      setStrip((current) => ageKeyStrip(current, current.remainingMs));
    }, strip.remainingMs);
    return () => window.clearTimeout(handle);
  }, [strip, paused]);

  const toggle = useCallback(() => {
    setStrip((current) => toggleKeyStrip(current));
  }, []);
  const touch = useCallback(() => {
    setStrip((current) => (current.visible ? touchKeyStrip(current) : current));
  }, []);
  const hide = useCallback(() => {
    setStrip(hiddenKeyStrip());
  }, []);

  return {
    strip,
    toggle,
    touch,
    hide,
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

export function EinkFlashButton({
  enabled,
  onToggle,
}: {
  readonly enabled: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      className={`min-w-24 rounded-lg border px-3 py-2 text-sm font-medium tracking-wide uppercase active:bg-white/20 ${
        enabled ? 'border-sky-400 bg-sky-500/25' : 'border-white/25'
      }`}
      onClick={onToggle}
    >
      E-ink flash {enabled ? 'on' : 'off'}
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
      shouldShowInstallHint({
        standalone: browserStandalone(),
        dismissed: readInstallHintDismissed(browserInstallHintStorage()),
      }),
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
          writeInstallHintDismissed(browserInstallHintStorage());
          setVisible(false);
        }}
      >
        ×
      </button>
    </div>
  );
}
