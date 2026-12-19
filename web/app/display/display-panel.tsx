'use client';

/**
 * The browser display's panel (web/SPEC.md → Browser display; tickets #98,
 * #101 keys, #102 E-ink flash, #105 single-tab guard, #106 wake lock and
 * resume).
 *
 * A public client component: it creates the profile's tab-coordinated session
 * ({@link createDisplaySession}) and renders what that Device sees full-screen
 * — the pairing code or the current Frame at 800×480, fitted at 5:3, centered
 * and letterboxed on black. Only the active tab polls and draws; a waiting or
 * paused tab shows the "already open" message with **Use this tab**. Frames
 * repaint quietly and immediately by default: a full or fast Refresh draws the
 * whole panel, a partial Refresh only its window. An **E-ink flash** toggle in
 * the key strip plays the emulator's refresh animation at 1× when on; its
 * preference is remembered in the browser profile. Tapping the panel toggles a
 * small auto-hiding key strip (Next, Mode, Full, E-ink flash); holding Full for
 * ten seconds factory-resets it. This component is the thin view onto the
 * shared core; the device knows nothing about React, the strip/hold timings are
 * the pure policies in `@/display/key-strip`, and the flash policy is in
 * `@/display/flash`.
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH, type FrameWindow } from 'protocol';

import {
  OFFLINE_BADGE_AFTER_FAILURES,
  displayStorage,
  type DisplayFrame,
  type DisplayState,
} from '@/display/device';
import {
  DEFAULT_EINK_FLASH,
  browserEinkFlashStorage,
  framePaintPlan,
  readEinkFlash,
  scheduleRefresh,
  stepRegion,
  writeEinkFlash,
} from '@/display/flash';
import {
  browserInstallHintStorage,
  browserStandalone,
  readInstallHintDismissed,
  shouldShowInstallHint,
  writeInstallHintDismissed,
} from '@/display/install';
import {
  FULL_HOLD_RESET_MS,
  advanceFullHold,
  ageKeyStrip,
  fullHoldProgress,
  hiddenKeyStrip,
  idleFullHold,
  releaseFullHold,
  startFullHold as beginFullHold,
  touchKeyStrip,
  toggleKeyStrip,
  type FullHoldState,
  type KeyStripState,
} from '@/display/key-strip';
import {
  createDisplaySession,
  type DisplaySession,
} from '@/display/session';
import { createDisplayWakeLock } from '@/display/wake-lock';
import type { RefreshStep } from '@/emulator/refresh';

/** The message a waiting tab shows (web/SPEC.md → Browser display → Identity). */
export const DISPLAY_ALREADY_OPEN_MESSAGE =
  'This browser display is already open in another tab';
/** The message a tab paused by a takeover shows. */
export const DISPLAY_PAUSED_MESSAGE =
  'This browser display is paused while another tab is active';

/** The panel's grays: black, dark gray, light gray, white — as e-ink shows them. */
const PANEL_SHADES = [0x00, 0x55, 0xaa, 0xff] as const;

/** How often the held Full button advances its visible reset progress, in ms. */
const HOLD_TICK_MS = 100;

export function DisplayPanel() {
  const session = useMemo(
    () =>
      createDisplaySession({
        fetch: (input, init) => fetch(input, init),
        storage: displayStorage(),
      }),
    [],
  );
  const state = useSyncExternalStore(
    session.subscribe,
    session.getState,
    // The server snapshot is storage-free and deterministic: no hardware id is
    // minted and no credential is read until the effect below starts the device.
    session.getServerSnapshot,
  );

  useEffect(() => {
    void session.start();
    return () => session.stop();
  }, [session]);

  // Keep the panel awake while active and visible, releasing the lock during
  // quiet-hours sleep or when hidden; returning to view wakes and polls at
  // once. Missing or refused Wake Lock support is silent.
  useEffect(() => {
    const wakeLock = createDisplayWakeLock(session);
    return () => wakeLock.close();
  }, [session]);

  if (state.tabStatus === 'waiting' || state.tabStatus === 'passive') {
    return (
      <InactiveDisplay
        passive={state.tabStatus === 'passive'}
        onUseThisTab={() => {
          void session.takeover();
        }}
      />
    );
  }
  return <Stage session={session} state={state.display} />;
}

/**
 * What a non-active `/display` tab shows: why it is not running, and the
 * **Use this tab** action that takes the lease over from the other tab.
 */
export function InactiveDisplay({
  passive,
  onUseThisTab,
}: {
  readonly passive: boolean;
  readonly onUseThisTab: () => void;
}) {
  return (
    <main className="fixed inset-0 flex touch-none flex-col items-center justify-center gap-4 overflow-hidden overscroll-none bg-black px-6 text-center text-white select-none">
      <p className="max-w-md text-lg font-medium">
        {passive ? DISPLAY_PAUSED_MESSAGE : DISPLAY_ALREADY_OPEN_MESSAGE}
      </p>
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

/** The black full-viewport stage with the 5:3 panel centered in it. */
function Stage({
  session,
  state,
}: {
  readonly session: DisplaySession;
  readonly state: DisplayState;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Read only after mount so the server render and first client render agree.
  const [origin, setOrigin] = useState<string | null>(null);
  const [strip, setStrip] = useState<KeyStripState>(hiddenKeyStrip);
  const [hold, setHold] = useState<FullHoldState>(idleFullHold);
  const [einkFlash, setEinkFlash] = useState(DEFAULT_EINK_FLASH);
  const einkFlashRef = useRef(DEFAULT_EINK_FLASH);
  const holdRef = useRef(hold);
  const holdTicker = useRef<number | null>(null);
  const lastHoldTick = useRef(0);
  const resetFired = useRef(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  // Read the persisted E-ink flash preference only after mount so the server
  // render and first client render agree (off, quiet repaint).
  useEffect(() => {
    const enabled = readEinkFlash(browserEinkFlashStorage());
    einkFlashRef.current = enabled;
    setEinkFlash(enabled);
  }, []);

  // Paint a new Frame when one arrives. Quiet repaint (the default) draws it
  // immediately, whole panel for full/fast and only its window for partial.
  // With E-ink flash on, the existing refresh animation plays at 1×. A 304
  // leaves the frame object untouched, so nothing is replayed, and the cleanup
  // cancels pending animation steps when the Frame is replaced or the panel
  // unmounts, so no stale step paints.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    const frame = state.frame;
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
  }, [state.frame]);

  // Auto-hide the strip after five seconds without interaction. A held Full
  // pauses the countdown so its reset progress stays visible for the full 10 s.
  useEffect(() => {
    if (!strip.visible || hold.phase === 'holding') {
      return;
    }
    const handle = window.setTimeout(() => {
      setStrip((current) => ageKeyStrip(current, current.remainingMs));
    }, strip.remainingMs);
    return () => window.clearTimeout(handle);
  }, [strip, hold.phase]);

  // Completing the ten-second Full hold triggers the factory reset once and
  // hides the strip so the returned pairing screen stays clean. The hold is
  // reset immediately too: the Full button unmounts with the strip, so its
  // pointer-up may never arrive.
  useEffect(() => {
    if (hold.phase !== 'reset') {
      resetFired.current = false;
      return;
    }
    if (resetFired.current) {
      return;
    }
    resetFired.current = true;
    setStrip(hiddenKeyStrip());
    holdRef.current = idleFullHold();
    setHold(holdRef.current);
    void session.factoryReset();
  }, [hold.phase, session]);

  useEffect(
    () => () => {
      if (holdTicker.current !== null) {
        window.clearInterval(holdTicker.current);
        holdTicker.current = null;
      }
    },
    [],
  );

  const applyHold = (next: FullHoldState) => {
    holdRef.current = next;
    setHold(next);
  };

  const stopHoldTicker = () => {
    if (holdTicker.current !== null) {
      window.clearInterval(holdTicker.current);
      holdTicker.current = null;
    }
  };

  const startFullHold = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setStrip((current) => touchKeyStrip(current));
    stopHoldTicker();
    lastHoldTick.current = Date.now();
    applyHold(beginFullHold());
    holdTicker.current = window.setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastHoldTick.current;
      lastHoldTick.current = now;
      const current = holdRef.current;
      if (current.phase !== 'holding') {
        stopHoldTicker();
        return;
      }
      const next = advanceFullHold(current, elapsed);
      applyHold(next);
      if (next.phase === 'reset') {
        stopHoldTicker();
      }
    }, HOLD_TICK_MS);
  };

  const endFullHold = (event?: ReactPointerEvent<HTMLButtonElement>) => {
    event?.preventDefault();
    event?.stopPropagation();
    stopHoldTicker();
    const released = releaseFullHold(holdRef.current);
    applyHold(released.state);
    setStrip((current) =>
      current.visible ? touchKeyStrip(current) : current,
    );
    if (released.shortPress) {
      void session.pressKey('full');
    }
  };

  const pressKey = (key: 'next' | 'mode') => {
    setStrip((current) =>
      current.visible ? touchKeyStrip(current) : current,
    );
    if (state.offline || state.failedAttempts >= OFFLINE_BADGE_AFTER_FAILURES) {
      return;
    }
    void session.pressKey(key);
  };

  const toggleEinkFlash = () => {
    const next = !einkFlashRef.current;
    einkFlashRef.current = next;
    setEinkFlash(next);
    writeEinkFlash(browserEinkFlashStorage(), next);
    setStrip((current) =>
      current.visible ? touchKeyStrip(current) : current,
    );
  };

  const keysBlocked =
    state.offline || state.failedAttempts >= OFFLINE_BADGE_AFTER_FAILURES;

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
        onClick={() => {
          if (holdRef.current.phase === 'idle') {
            setStrip((current) => toggleKeyStrip(current));
          }
        }}
      >
        <canvas
          ref={canvasRef}
          width={PANEL_WIDTH}
          height={PANEL_HEIGHT}
          draggable={false}
          style={{
            display: 'block',
            width: '100%',
            height: '100%',
            imageRendering: 'pixelated',
          }}
        />
        {state.phase === 'pairing' ? (
          <Pairing state={state} origin={origin} />
        ) : null}
        {state.offlineBadge ? <OfflineBadge /> : null}
        {strip.visible ? (
          <KeyStrip
            hold={hold}
            keysBlocked={keysBlocked}
            einkFlash={einkFlash}
            onNext={() => pressKey('next')}
            onMode={() => pressKey('mode')}
            onFullDown={startFullHold}
            onFullUp={endFullHold}
            onToggleEinkFlash={toggleEinkFlash}
          />
        ) : null}
      </div>
      <InstallHint />
    </main>
  );
}

/**
 * The touch key strip: Next (Key1), Mode (Key2), Full (Key3 short press; hold
 * ten seconds to factory-reset) and the E-ink flash toggle. Next/Mode are
 * disabled while offline or after three failed attempts; Full and the local
 * E-ink flash preference stay available. Holding Full shows a reset progress
 * bar, and releasing early cancels the reset.
 */
function KeyStrip({
  hold,
  keysBlocked,
  einkFlash,
  onNext,
  onMode,
  onFullDown,
  onFullUp,
  onToggleEinkFlash,
}: {
  readonly hold: FullHoldState;
  readonly keysBlocked: boolean;
  readonly einkFlash: boolean;
  readonly onNext: () => void;
  readonly onMode: () => void;
  readonly onFullDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  readonly onFullUp: (event?: ReactPointerEvent<HTMLButtonElement>) => void;
  readonly onToggleEinkFlash: () => void;
}) {
  const progress = fullHoldProgress(hold);
  const secondsLeft = Math.max(
    0,
    Math.ceil((FULL_HOLD_RESET_MS - hold.elapsedMs) / 1000),
  );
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
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={keysBlocked}
          className="min-w-16 rounded-lg border border-white/25 px-3 py-2 text-sm font-medium tracking-wide uppercase active:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
          onClick={onNext}
        >
          Next
        </button>
        <button
          type="button"
          disabled={keysBlocked}
          className="min-w-16 rounded-lg border border-white/25 px-3 py-2 text-sm font-medium tracking-wide uppercase active:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40"
          onClick={onMode}
        >
          Mode
        </button>
        <button
          type="button"
          className="relative min-w-16 touch-none overflow-hidden rounded-lg border border-white/25 px-3 py-2 text-sm font-medium tracking-wide uppercase select-none active:bg-white/20"
          onPointerDown={onFullDown}
          onPointerUp={(event) => onFullUp(event)}
          onPointerLeave={(event) => onFullUp(event)}
          onPointerCancel={(event) => onFullUp(event)}
          onContextMenu={(event) => event.preventDefault()}
        >
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 bg-red-500/50"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
          <span className="relative">Full</span>
        </button>
        <button
          type="button"
          role="switch"
          aria-checked={einkFlash}
          className={`min-w-24 rounded-lg border px-3 py-2 text-sm font-medium tracking-wide uppercase active:bg-white/20 ${
            einkFlash
              ? 'border-sky-400 bg-sky-500/25'
              : 'border-white/25'
          }`}
          onClick={onToggleEinkFlash}
        >
          E-ink flash {einkFlash ? 'on' : 'off'}
        </button>
      </div>
      {hold.phase === 'holding' ? (
        <div
          role="status"
          aria-live="polite"
          className="flex w-full items-center gap-2 text-xs text-white/90"
        >
          <span className="flex-1">
            {progress >= 0.5
              ? 'Keep holding to factory reset'
              : 'Hold to factory reset'}
          </span>
          <span className="font-mono">{secondsLeft} s</span>
          <span className="h-1.5 w-20 overflow-hidden rounded bg-white/20">
            <span
              className="block h-full bg-red-400"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The dismissible Add to Home Screen hint for normal browser tabs. Detection
 * and the local dismissal preference are read only after mount, so the server
 * render and first client render agree and installed standalone launches never
 * see the hint.
 */
function InstallHint() {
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

/** What the panel shows while the browser display waits to be paired. */
function Pairing({
  state,
  origin,
}: {
  readonly state: DisplayState;
  readonly origin: string | null;
}) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white px-6 text-center text-neutral-900">
      <span className="text-xs font-medium tracking-[0.2em] text-neutral-500 uppercase">
        Pairing code
      </span>
      <span className="font-mono text-4xl tracking-[0.3em] sm:text-5xl">
        {state.pairingCode ?? '······'}
      </span>
      <span className="text-sm text-neutral-700">
        Type this code on the Devices page at
      </span>
      <span className="font-mono text-base break-all sm:text-lg">
        {origin === null ? '/devices' : `${origin}/devices`}
      </span>
    </div>
  );
}

/**
 * The badge the device draws over the Frame it kept when the server is
 * unreachable (protocol/SPEC.md → Offline behaviour): a local partial refresh,
 * so no Frame is fetched for it and the retained Frame stays underneath.
 */
function OfflineBadge() {
  return (
    <div className="pointer-events-none absolute right-3 bottom-3 flex items-center gap-2 rounded border border-amber-500 bg-white/90 px-2 py-1 text-xs font-medium text-amber-700">
      <span className="size-2 rounded-full bg-amber-500" aria-hidden />
      Offline
    </div>
  );
}

/** Paints one step of a refresh onto the canvas. */
function paintStep(
  canvas: HTMLCanvasElement,
  step: RefreshStep,
  frame: DisplayFrame,
): void {
  const region = stepRegion(step, frame);
  if (step.look === 'frame') {
    drawFrame(canvas, frame, region);
    return;
  }
  fillRegion(canvas, step.look === 'flash-black' ? 0x00 : 0xff, region);
}

/** Fills one rectangle with a solid gray, for a refresh's flash. */
function fillRegion(
  canvas: HTMLCanvasElement,
  shade: number,
  region: FrameWindow,
): void {
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }
  context.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
  context.fillRect(region.x, region.y, region.w, region.h);
}

/** Paints a decoded Frame onto the canvas, whole or only the Refresh's window. */
function drawFrame(
  canvas: HTMLCanvasElement,
  frame: DisplayFrame | null,
  window?: FrameWindow,
): void {
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }

  const region = window ?? {
    x: 0,
    y: 0,
    w: PANEL_WIDTH,
    h: PANEL_HEIGHT,
  };
  const image = context.createImageData(region.w, region.h);
  if (frame === null) {
    image.data.fill(0xff);
  } else {
    for (let row = 0; row < region.h; row += 1) {
      for (let column = 0; column < region.w; column += 1) {
        const level =
          frame.pixels[(region.y + row) * PANEL_WIDTH + region.x + column];
        const shade = PANEL_SHADES[level] ?? 0xff;
        const offset = (row * region.w + column) * 4;
        image.data[offset] = shade;
        image.data[offset + 1] = shade;
        image.data[offset + 2] = shade;
        image.data[offset + 3] = 0xff;
      }
    }
  }
  context.putImageData(image, region.x, region.y);
}
