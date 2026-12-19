'use client';

/**
 * The view panel at `/display/<deviceId>` (ticket #129, ADR 0013, web/SPEC.md →
 * View links).
 *
 * A public client component: it creates the Device's tab-coordinated view
 * session ({@link createViewSession}, guarded per Device id) and renders the
 * Device's current frame full-screen at 800×480, fitted at 5:3, centered and
 * letterboxed on black. Only the active tab polls and draws; a waiting or
 * paused tab shows the "already open" message with **Use this tab**. The token
 * is read from the `#k=` fragment (kept in the URL) or, on a reload without it,
 * from `localStorage` keyed by Device id; a revoked link shows the revoked
 * screen. Frames redraw quietly by default; an **E-ink flash** toggle plays the
 * emulator's refresh animation. Tapping the panel toggles an auto-hiding key
 * strip (Next, Mode, Full, E-ink flash): Next and Mode change the real Device,
 * Full re-fetches the current frame locally. The shared panel parts (stage,
 * canvas paint, key strip, E-ink flash, install hint) live in
 * `@/display/panel-parts`.
 */

import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import { browserLocalStorage } from '@/lib/browser-storage';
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
  createViewSession,
  type ViewSession,
  type ViewSessionState,
} from '@/display/view-session';
import { clearViewToken, resolveViewName, resolveViewToken } from '@/display/view-token';
import { createDisplayWakeLock } from '@/display/wake-lock';

/** The message a waiting view tab shows. */
export const VIEW_ALREADY_OPEN_MESSAGE =
  'This view is already open in another tab';
/** The message a view tab paused by a takeover shows. */
export const VIEW_PAUSED_MESSAGE =
  'This view is paused while another tab is active';
/** The message the revoked-link screen shows (ticket #129). */
export const VIEW_REVOKED_MESSAGE =
  'This view link was revoked or the device was removed. Open it again from the Devices page.';
/** The message the missing-link screen shows: no link was ever stored here. */
export const VIEW_MISSING_MESSAGE =
  'This browser has no view link for this device. Open it from the Devices page.';

export function ViewPanel({ deviceId }: { readonly deviceId: string }) {
  const session = useMemo(
    () =>
      createViewSession({
        deviceId,
        fetch: (input, init) => fetch(input, init),
        resolveToken: () =>
          resolveViewToken({
            storage: browserLocalStorage(),
            deviceId,
            fragment: window.location.hash,
          }),
        onRevoked: () => clearViewToken(browserLocalStorage(), deviceId),
      }),
    [deviceId],
  );
  const state = useSyncExternalStore(
    session.subscribe,
    session.getState,
    // The server snapshot is storage-free and deterministic: no token is read
    // and no frame fetched until the effect below starts the view.
    session.getServerSnapshot,
  );

  useEffect(() => {
    void session.start();
    return () => session.close();
  }, [session]);

  // Title the tab with the Device's name when this browser knows it: the
  // fragment's on an Open in browser launch (saved beside the token), or the
  // remembered one on a later reload.
  useEffect(() => {
    const name = resolveViewName({
      storage: browserLocalStorage(),
      deviceId,
      fragment: window.location.hash,
    });
    if (name !== null) {
      document.title = name;
    }
  }, [deviceId]);

  // Keep the panel awake while active and visible, releasing the lock during a
  // quiet-hours sleep or when hidden; returning to view wakes and polls at
  // once. Missing or refused Wake Lock support is silent.
  useEffect(() => {
    const wakeLock = createDisplayWakeLock(session);
    return () => wakeLock.close();
  }, [session]);

  if (state.tabStatus === 'waiting' || state.tabStatus === 'passive') {
    return (
      <InactiveTab
        message={
          state.tabStatus === 'passive'
            ? VIEW_PAUSED_MESSAGE
            : VIEW_ALREADY_OPEN_MESSAGE
        }
        onUseThisTab={() => {
          void session.takeover();
        }}
      />
    );
  }
  if (state.display.status === 'revoked') {
    return <RevokedView />;
  }
  if (state.display.status === 'missing') {
    return <MissingLinkView />;
  }
  return <ViewStage session={session} state={state.display} />;
}

/** The revoked screen: the stored token is cleared, so only the Devices page helps. */
export function RevokedView() {
  return (
    <main className="fixed inset-0 flex touch-none flex-col items-center justify-center gap-3 overflow-hidden overscroll-none bg-black px-6 text-center text-white select-none">
      <p className="max-w-md text-lg font-medium">{VIEW_REVOKED_MESSAGE}</p>
    </main>
  );
}

/**
 * The missing-link screen: this browser never had a view link for the Device,
 * so nothing was cleared and only the Devices page helps.
 */
export function MissingLinkView() {
  return (
    <main className="fixed inset-0 flex touch-none flex-col items-center justify-center gap-3 overflow-hidden overscroll-none bg-black px-6 text-center text-white select-none">
      <p className="max-w-md text-lg font-medium">{VIEW_MISSING_MESSAGE}</p>
    </main>
  );
}

/** The black full-viewport stage with the 5:3 panel centered in it. */
function ViewStage({
  session,
  state,
}: {
  readonly session: ViewSession;
  readonly state: ViewSessionState['display'];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const {
    enabled: einkFlash,
    enabledRef,
    toggle: toggleEinkFlash,
  } = useEinkFlash();
  const { strip, toggle: toggleStrip, touch: touchStrip } = useKeyStrip();

  useFramePaint(canvasRef, state.frame, enabledRef);

  const pressKey = (key: 'next' | 'mode' | 'full') => {
    touchStrip();
    void session.pressKey(key);
  };

  const toggleFlash = () => {
    toggleEinkFlash();
    touchStrip();
  };

  // Next and Mode change the real Device but do nothing while offline; Full is
  // local and always works (the core enforces the first part too).
  const keysBlocked = state.offlineBadge;

  return (
    <PanelStage onTap={toggleStrip}>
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
      {state.offlineBadge ? <OfflineBadge /> : null}
      {strip.visible ? (
        <KeyStrip
          keysBlocked={keysBlocked}
          einkFlash={einkFlash}
          onNext={() => pressKey('next')}
          onMode={() => pressKey('mode')}
          onFull={() => pressKey('full')}
          onToggleEinkFlash={toggleFlash}
        />
      ) : null}
    </PanelStage>
  );
}

/**
 * The view's key strip: Next, Mode, Full and the E-ink flash toggle. Next and
 * Mode are disabled while offline; Full and the local E-ink flash preference
 * stay available. There is no hold-to-reset: a view has nothing to reset.
 */
function KeyStrip({
  keysBlocked,
  einkFlash,
  onNext,
  onMode,
  onFull,
  onToggleEinkFlash,
}: {
  readonly keysBlocked: boolean;
  readonly einkFlash: boolean;
  readonly onNext: () => void;
  readonly onMode: () => void;
  readonly onFull: () => void;
  readonly onToggleEinkFlash: () => void;
}) {
  return (
    <KeyStripShell>
      <div className="flex items-center gap-2">
        <StripButton disabled={keysBlocked} onClick={onNext}>
          Next
        </StripButton>
        <StripButton disabled={keysBlocked} onClick={onMode}>
          Mode
        </StripButton>
        <StripButton onClick={onFull}>Full</StripButton>
        <EinkFlashButton enabled={einkFlash} onToggle={onToggleEinkFlash} />
      </div>
    </KeyStripShell>
  );
}
