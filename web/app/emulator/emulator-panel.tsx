'use client';

/**
 * The emulator's panel (web/SPEC.md → Device emulator).
 *
 * A client component: it creates the device for the addressable id
 * ({@link createEmulator}) and renders what that device sees — its fake panel
 * (the pairing code it shows, or the frame it last decoded at 800×480), its
 * state, and the request log of every call it made. The device itself knows
 * nothing about React; this component is only the view onto it.
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH, type FrameWindow } from 'protocol';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { usePanelZoom } from '@/components/use-panel-zoom';
import {
  browserStorage,
  createEmulator,
  emulatorEntryState,
  FACTORY_RESET_HOLD_MS,
  type Emulator,
  type EmulatorFrame,
  type EmulatorState,
} from '@/emulator/device';
import {
  NON_FULL_REFRESH_LIMIT,
  refreshAnimation,
  shouldForceFull,
  type RefreshStep,
} from '@/emulator/refresh';
import { PANEL_ZOOMS, panelSize, zoomLabel } from '@/lib/panel-zoom';

/** The panel's grays: black, dark gray, light gray, white — as e-ink shows them. */
const PANEL_SHADES = [0x00, 0x55, 0xaa, 0xff] as const;

/** How much faster than real time the debug controls can run the tab. */
const SPEEDS = [1, 60, 600] as const;

export function EmulatorPanel({ hwId }: { readonly hwId: string }) {
  const emulator = useMemo(
    () =>
      createEmulator({
        fetch: (input, init) => fetch(input, init),
        storage: browserStorage(),
        hwId,
      }),
    [hwId],
  );
  const state = useSyncExternalStore(
    emulator.subscribe,
    emulator.getState,
    // The store's server snapshot is the storage-free state before the tab
    // starts, so the server render and the first client render agree; the
    // effect below then checks this browser's record and starts the device.
    emulator.getServerSnapshot,
  );
  // Read storage only after mount: the server cannot know whether this browser
  // has a record for the addressable id, so its first render stays neutral.
  const [entry, setEntry] = useState<'checking' | 'stored' | 'unstored'>(
    'checking',
  );
  const tab = useSyncExternalStore(
    emulator.subscribeTab,
    emulator.getTabState,
    emulator.getServerTabState,
  );

  useEffect(() => {
    if (emulatorEntryState(browserStorage(), hwId) === 'unstored') {
      setEntry('unstored');
    } else {
      setEntry('stored');
      void emulator.start();
    }
    return () => emulator.stop();
  }, [emulator, hwId]);

  const pairAgain = () => {
    setEntry('stored');
    void emulator.start();
  };

  if (entry === 'unstored') {
    return (
      <Card>
        <CardHeader>
          <CardTitle>This emulator is not stored in this browser</CardTitle>
          <CardDescription>
            This browser has no saved pairing for this emulator URL. Pair again
            to link the same device again; its name, rotation and settings stay
            as they are.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-start gap-4">
          <p className="font-mono text-sm text-muted-foreground">{hwId}</p>
          <Button type="button" onClick={pairAgain}>
            Pair again
          </Button>
        </CardContent>
      </Card>
    );
  }

  const waiting = tab.status === 'waiting';
  const paused = tab.status === 'passive';
  const blocked = waiting || paused;

  return (
    <>
      {blocked ? (
        <AlreadyOpen onTakeover={() => void emulator.takeover()} />
      ) : null}

      {waiting ? null : <Panel state={state} />}

      {blocked ? null : (
        <>
          <Keys emulator={emulator} />

          <Card>
            <CardHeader>
              <CardTitle>This emulator&apos;s device</CardTitle>
              <CardDescription>
                Each emulator URL keeps its own device id and token in this
                browser. Only one tab polls a given emulator id at a time.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
                <Fact label="State" value={state.phase} />
                <Fact label="Device" value={state.deviceId ?? '—'} />
                <Fact label="Hardware id" value={state.hwId} />
                <Fact
                  label="Next poll"
                  value={
                    state.nextPollSeconds === null
                      ? '—'
                      : `${state.nextPollSeconds} s`
                  }
                />
                <Fact label="Wakes" value={String(state.wakes)} />
                <Fact
                  label="Refreshes"
                  value={`${state.refreshCounts.full} full · ${state.refreshCounts.fast} fast · ${state.refreshCounts.partial} partial`}
                />
                <Fact
                  label="Since full"
                  value={
                    shouldForceFull(state.nonFullRefreshes)
                      ? `${state.nonFullRefreshes} → full`
                      : `${state.nonFullRefreshes}/${NON_FULL_REFRESH_LIMIT}`
                  }
                />
                <Fact
                  label="Failed attempts"
                  value={String(state.failedAttempts)}
                />
              </dl>
              {state.lastError === null ? null : (
                <p className="mt-4 text-sm text-destructive">
                  Last error: {state.lastError}
                </p>
              )}
            </CardContent>
          </Card>

          <Controls emulator={emulator} state={state} />

          <RequestLog state={state} />
        </>
      )}
    </>
  );
}

/**
 * Shown when another tab holds this emulator id's single active lease. The
 * waiting (and, after a takeover, the paused) tab can claim the lease here;
 * the other tab then pauses in turn.
 */
function AlreadyOpen({ onTakeover }: { readonly onTakeover: () => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>This emulator is already open in another tab</CardTitle>
        <CardDescription>
          Only one tab polls an emulator id at a time. Use this tab to take it
          over; the other tab will pause.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button type="button" onClick={onTakeover}>
          Use this tab
        </Button>
      </CardContent>
    </Card>
  );
}

/**
 * The panel's three keys (web/SPEC.md → Device emulator → buttons;
 * protocol/SPEC.md → Buttons). Key1 (`next`) and Key2 (`mode`) post to the
 * server and draw the frame it returns; Key3's short press asks for a full gray
 * frame, and holding it for ten seconds factory-resets the tab. The keyboard's
 * 1, 2 and 3 do exactly the same.
 */
function Keys({ emulator }: { readonly emulator: Emulator }) {
  const holdTimer = useRef<number | null>(null);

  const clearHold = () => {
    if (holdTimer.current !== null) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };

  const startKey3 = () => {
    clearHold();
    holdTimer.current = window.setTimeout(() => {
      holdTimer.current = null;
      void emulator.factoryReset();
    }, FACTORY_RESET_HOLD_MS);
  };

  const endKey3 = () => {
    const wasShort = holdTimer.current !== null;
    clearHold();
    if (wasShort) {
      void emulator.pressKey('full');
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return;
      }
      if (event.key === '1') {
        void emulator.pressKey('next');
      } else if (event.key === '2') {
        void emulator.pressKey('mode');
      } else if (event.key === '3') {
        startKey3();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === '3') {
        endKey3();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      clearHold();
    };
    // startKey3/endKey3 only touch refs and `emulator`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emulator]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Panel keys</CardTitle>
        <CardDescription>
          Key1 jumps to the next layout, Key2 toggles cycling and pinned, Key3
          forces a full refresh. Hold Key3 for ten seconds to factory-reset the
          tab, or use the keyboard&apos;s 1, 2 and 3.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void emulator.pressKey('next')}
        >
          Key1 · next
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void emulator.pressKey('mode')}
        >
          Key2 · mode
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onPointerDown={startKey3}
          onPointerUp={endKey3}
          onPointerLeave={endKey3}
          onPointerCancel={endKey3}
        >
          Key3 · full (hold to reset)
        </Button>
      </CardContent>
    </Card>
  );
}

/** The debugging controls: offline, speed and the fake battery voltage. */
function Controls({
  emulator,
  state,
}: {
  readonly emulator: Emulator;
  readonly state: EmulatorState;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Debug controls</CardTitle>
        <CardDescription>
          Exercise the offline backoff and status reports without waiting on the
          real clock. A report goes out every 15 minutes anyway; speed it up to
          see one in seconds.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={state.offline ? 'default' : 'outline'}
            onClick={() => void emulator.setOffline(!state.offline)}
          >
            {state.offline ? 'Come back online' : 'Go offline'}
          </Button>
          {state.offlineBadge ? (
            <span className="text-sm font-medium text-amber-700 dark:text-amber-400">
              offline badge drawn
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">
            Speed
          </span>
          {SPEEDS.map((speed) => (
            <Button
              key={speed}
              type="button"
              size="sm"
              variant={speed === state.speed ? 'default' : 'outline'}
              onClick={() => emulator.setSpeed(speed)}
            >
              {speed}×
            </Button>
          ))}
        </div>
        <label className="flex flex-wrap items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
          Battery (mV)
          <Input
            type="number"
            className="w-28"
            value={state.batteryMv}
            onChange={(event) =>
              emulator.setBatteryMv(Number(event.target.value))
            }
          />
        </label>
      </CardContent>
    </Card>
  );
}

/** The fake panel: the pairing code, or the last frame, fitted by default, with pixel zoom. */
function Panel({ state }: { readonly state: EmulatorState }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const speedRef = useRef(state.speed);
  useEffect(() => {
    speedRef.current = state.speed;
  }, [state.speed]);
  const [zoom, chooseZoom] = usePanelZoom();

  // Play each refresh as the real panel would: a full flashes black then white
  // before the frame appears, a fast flashes once, and a partial redraws only
  // its window. The steps scale with the debug speed, so a 60× tab does not
  // wait in real time. A 304 leaves the frame object untouched, so nothing is
  // replayed.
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
    const handles = refreshAnimation(frame.refresh, speedRef.current).steps.map(
      (step) =>
        window.setTimeout(() => {
          paintStep(canvas, step, frame);
        }, step.atMs),
    );
    return () => {
      for (const handle of handles) {
        window.clearTimeout(handle);
      }
    };
  }, [state.frame]);

  const size = zoom === 'fit' ? null : panelSize(zoom);
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Panel</CardTitle>
          <CardDescription>
            800×480 in the panel's four grays
            {state.frame ? ` · ${state.frame.format} · ${state.frame.refresh}` : ''}
          </CardDescription>
        </div>
        <div className="flex gap-1">
          {PANEL_ZOOMS.map((option) => (
            <Button
              key={String(option)}
              type="button"
              size="sm"
              variant={option === zoom ? 'default' : 'outline'}
              onClick={() => chooseZoom(option)}
            >
              {zoomLabel(option)}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        <div
          className={
            size === null
              ? 'relative overflow-hidden rounded-md border bg-white'
              : 'relative overflow-auto rounded-md border bg-white'
          }
        >
          <canvas
            ref={canvasRef}
            width={PANEL_WIDTH}
            height={PANEL_HEIGHT}
            style={{
              display: 'block',
              imageRendering: 'pixelated',
              ...(size === null
                ? {
                    width: '100%',
                    height: 'auto',
                    aspectRatio: `${PANEL_WIDTH} / ${PANEL_HEIGHT}`,
                  }
                : { width: size.width, height: size.height }),
            }}
          />
          {state.phase === 'pairing' ? <PairingCode state={state} /> : null}
          {state.offlineBadge ? <OfflineBadge /> : null}
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * The badge the device draws over the frame it kept when the server is
 * unreachable (protocol/SPEC.md → Offline behaviour). It is drawn locally, as a
 * partial refresh: no frame is fetched for it.
 */
function OfflineBadge() {
  return (
    <div className="absolute right-2 bottom-2 flex items-center gap-1.5 rounded border border-amber-500 bg-white/90 px-2 py-1 text-xs font-medium text-amber-700">
      <span className="size-2 rounded-full bg-amber-500" aria-hidden />
      offline
    </div>
  );
}

/** What the panel shows while the device waits to be paired. */
function PairingCode({ state }: { readonly state: EmulatorState }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white text-neutral-900">
      <span className="text-xs font-medium uppercase tracking-[0.2em] text-neutral-500">
        Pairing code
      </span>
      <span className="font-mono text-4xl tracking-[0.3em] sm:text-5xl">
        {state.pairingCode ?? '······'}
      </span>
      <span className="max-w-xs text-center text-xs text-neutral-500">
        Type this code on the Devices page to link this tab to the server.
      </span>
    </div>
  );
}

/** Every call the tab made: method, path, status and size. */
function RequestLog({ state }: { readonly state: EmulatorState }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Request log</CardTitle>
        <CardDescription>
          The public protocol calls this tab has made, newest first.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {state.log.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No calls yet. The device is starting…
          </p>
        ) : (
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">Method</th>
                  <th className="py-1 pr-3 font-medium">Path</th>
                  <th className="py-1 pr-3 font-medium">Status</th>
                  <th className="py-1 pr-3 font-medium">Retry</th>
                  <th className="py-1 text-right font-medium">Size</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {state.log.map((entry, index) => (
                  <tr key={`${index}-${entry.method}-${entry.path}`}>
                    <td className="py-1 pr-3">{entry.method}</td>
                    <td className="py-1 pr-3">{entry.path}</td>
                    <td
                      className={`py-1 pr-3 ${statusTone(entry.status)}`}
                    >
                      {entry.status === 0
                        ? (entry.note ?? 'failed')
                        : entry.status}
                    </td>
                    <td className="py-1 pr-3 text-muted-foreground">
                      {entry.retryInSeconds === undefined
                        ? '—'
                        : `${entry.retryInSeconds} s`}
                    </td>
                    <td className="py-1 text-right">
                      {formatBytes(entry.bytes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** One labelled value in the device's state list. */
function Fact({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="truncate font-mono" title={value}>
        {value}
      </dd>
    </div>
  );
}

/** The rectangle a refresh touches: a partial's window, or the whole panel. */
function regionOf(window: FrameWindow | undefined): FrameWindow {
  return window ?? { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT };
}

/** Paints one step of a refresh onto the canvas. */
function paintStep(
  canvas: HTMLCanvasElement,
  step: RefreshStep,
  frame: EmulatorFrame,
): void {
  const region = regionOf(step.region === 'window' ? frame.window : undefined);
  if (step.look === 'frame') {
    drawFrame(canvas, frame, region);
    return;
  }
  fillRegion(canvas, step.look === 'flash-black' ? 0x00 : 0xff, region);
}

/** Paints a decoded frame onto the canvas, whole or only a partial's window. */
function drawFrame(
  canvas: HTMLCanvasElement | null,
  frame: EmulatorFrame | null,
  window?: FrameWindow,
): void {
  if (canvas === null) {
    return;
  }
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }

  const region = regionOf(window);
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

/** A colour for the log's status, so a failure stands out. */
function statusTone(status: number): string {
  if (status >= 200 && status < 300) {
    return 'text-foreground';
  }
  if (status === 304) {
    return 'text-muted-foreground';
  }
  return 'text-destructive';
}

/** A response size as the log shows it: bytes, kB or MB. */
function formatBytes(bytes: number): string {
  if (bytes < 1000) {
    return `${bytes} B`;
  }
  if (bytes < 1_000_000) {
    return `${(bytes / 1000).toFixed(1)} kB`;
  }
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
