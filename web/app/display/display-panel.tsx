'use client';

/**
 * The browser display's panel (web/SPEC.md → Browser display; tickets #98,
 * #101 keys, #102 E-ink flash, #105 single-tab guard, #106 wake lock and
 * #129 shared parts).
 *
 * A public client component: it creates the profile's tab-coordinated session
 * ({@link createDisplaySession}) and renders what that Device sees full-screen
 * — the pairing code or the current Frame at 800×480, fitted at 5:3, centered
 * and letterboxed on black. Only the active tab polls and draws; a waiting or
 * paused tab shows the "already open" message with **Use this tab**. Frames
 * redraw quietly and immediately by default: a full or fast Refresh draws the
 * whole panel, a partial Refresh only its window. An **E-ink flash** toggle in
 * the key strip plays the emulator's refresh animation at 1× when on; its
 * preference is remembered in the browser profile. Tapping the panel toggles a
 * small auto-hiding key strip (Next, Mode, Full, E-ink flash); holding Full for
 * ten seconds factory-resets it. This component is the thin view onto the
 * shared core; the device knows nothing about React, and the shared panel parts
 * (stage, canvas paint, key strip, E-ink flash, install hint) live in
 * `@/display/panel-parts`.
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import {
  OFFLINE_BADGE_AFTER_FAILURES,
  displayStorage,
  type DisplayState,
} from '@/display/device';
import {
  EinkFlashButton,
  InactiveTab,
  KeyStripShell,
  OfflineBadge,
  PanelStage,
  StripButton,
  useEinkFlash,
  useFramePaint,
  useKeyStrip,
} from '@/display/panel-parts';
import {
  FULL_HOLD_RESET_MS,
  advanceFullHold,
  fullHoldProgress,
  idleFullHold,
  releaseFullHold,
  startFullHold as beginFullHold,
  type FullHoldState,
} from '@/display/key-strip';
import {
  createDisplaySession,
  type DisplaySession,
} from '@/display/session';
import { createDisplayWakeLock } from '@/display/wake-lock';

/** The message a waiting tab shows (web/SPEC.md → Browser display → Identity). */
export const DISPLAY_ALREADY_OPEN_MESSAGE =
  'This browser display is already open in another tab';
/** The message a tab paused by a takeover shows. */
export const DISPLAY_PAUSED_MESSAGE =
  'This browser display is paused while another tab is active';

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
    return () => session.close();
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
    <InactiveTab
      message={passive ? DISPLAY_PAUSED_MESSAGE : DISPLAY_ALREADY_OPEN_MESSAGE}
      onUseThisTab={onUseThisTab}
    />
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
  const [hold, setHold] = useState<FullHoldState>(idleFullHold);
  const {
    enabled: einkFlash,
    enabledRef,
    toggle: toggleEinkFlash,
  } = useEinkFlash();
  const {
    strip,
    toggle: toggleStrip,
    touch: touchStrip,
    hide: hideStrip,
  } = useKeyStrip(hold.phase === 'holding');
  const holdRef = useRef(hold);
  const holdTicker = useRef<number | null>(null);
  const lastHoldTick = useRef(0);
  const resetFired = useRef(false);

  useFramePaint(canvasRef, state.frame, enabledRef);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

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
    hideStrip();
    holdRef.current = idleFullHold();
    setHold(holdRef.current);
    void session.factoryReset();
  }, [hold.phase, session, hideStrip]);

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
    touchStrip();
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
    touchStrip();
    if (released.shortPress) {
      void session.pressKey('full');
    }
  };

  const pressKey = (key: 'next' | 'mode') => {
    touchStrip();
    if (state.offline || state.failedAttempts >= OFFLINE_BADGE_AFTER_FAILURES) {
      return;
    }
    void session.pressKey(key);
  };

  const toggleFlash = () => {
    toggleEinkFlash();
    touchStrip();
  };

  const keysBlocked =
    state.offline || state.failedAttempts >= OFFLINE_BADGE_AFTER_FAILURES;

  return (
    <PanelStage
      onTap={() => {
        if (holdRef.current.phase === 'idle') {
          toggleStrip();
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
          onToggleEinkFlash={toggleFlash}
        />
      ) : null}
    </PanelStage>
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

  return (
    <KeyStripShell>
      <div className="flex items-center gap-2">
        <StripButton disabled={keysBlocked} onClick={onNext}>
          Next
        </StripButton>
        <StripButton disabled={keysBlocked} onClick={onMode}>
          Mode
        </StripButton>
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
        <EinkFlashButton enabled={einkFlash} onToggle={onToggleEinkFlash} />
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
    </KeyStripShell>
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
