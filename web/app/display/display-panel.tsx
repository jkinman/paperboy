'use client';

/**
 * The browser display's panel (web/SPEC.md → Browser display; tickets #98,
 * #105).
 *
 * A public client component: it creates the profile's tab-coordinated session
 * ({@link createDisplaySession}) and renders what that Device sees full-screen
 * — the pairing code or the current Frame at 800×480, fitted at 5:3, centered
 * and letterboxed on black. Only the active tab polls and draws; a waiting or
 * paused tab shows the "already open" message with **Use this tab**. Frames
 * repaint quietly and immediately: a full or fast Refresh draws the whole panel,
 * a partial Refresh only its window. This component is the thin view onto the
 * shared core; the device knows nothing about React.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH, type FrameWindow } from 'protocol';

import {
  displayStorage,
  type DisplayFrame,
  type DisplayState,
} from '@/display/device';
import {
  browserInstallHintStorage,
  browserStandalone,
  readInstallHintDismissed,
  shouldShowInstallHint,
  writeInstallHintDismissed,
} from '@/display/install';
import { repaintRegion } from '@/display/paint';
import { createDisplaySession } from '@/display/session';

/** The message a waiting tab shows (web/SPEC.md → Browser display → Identity). */
export const DISPLAY_ALREADY_OPEN_MESSAGE =
  'This browser display is already open in another tab';
/** The message a tab paused by a takeover shows. */
export const DISPLAY_PAUSED_MESSAGE =
  'This browser display is paused while another tab is active';

/** The panel's grays: black, dark gray, light gray, white — as e-ink shows them. */
const PANEL_SHADES = [0x00, 0x55, 0xaa, 0xff] as const;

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
  return <Stage state={state.display} />;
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
function Stage({ state }: { readonly state: DisplayState }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Read only after mount so the server render and first client render agree.
  const [origin, setOrigin] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  // Quiet repaint: draw the Frame immediately, whole panel for full/fast and
  // only its window for partial. A 304 leaves the frame object untouched, so
  // nothing is repainted.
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
    drawFrame(canvas, frame, repaintRegion(frame));
  }, [state.frame]);

  return (
    <main
      className="fixed inset-0 flex touch-none items-center justify-center overflow-hidden overscroll-none bg-black select-none"
      style={{ overscrollBehavior: 'none' }}
    >
      <div
        className="relative"
        style={{
          width: `min(100vw, calc(100dvh * ${PANEL_WIDTH} / ${PANEL_HEIGHT}))`,
          aspectRatio: `${PANEL_WIDTH} / ${PANEL_HEIGHT}`,
          maxWidth: '100vw',
          maxHeight: '100dvh',
        }}
      >
        <canvas
          ref={canvasRef}
          width={PANEL_WIDTH}
          height={PANEL_HEIGHT}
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
      </div>
      <InstallHint />
    </main>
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
