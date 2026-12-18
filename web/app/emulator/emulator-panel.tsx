'use client';

/**
 * The emulator's panel (web/SPEC.md → Device emulator).
 *
 * A client component: it creates one tab's device ({@link createEmulator}) and
 * renders what that device sees — its fake panel (the pairing code it shows, or
 * the frame it last decoded at 800×480), its state, and the request log of every
 * call it made. The device itself knows nothing about React; this component is
 * only the view onto it.
 */

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  createEmulator,
  tabStorage,
  type EmulatorFrame,
  type EmulatorState,
} from '@/emulator/device';

/** The panel's grays: black, dark gray, light gray, white — as e-ink shows them. */
const PANEL_SHADES = [0x00, 0x55, 0xaa, 0xff] as const;

/** The pixel zooms offered for the 800×480 panel. */
const ZOOMS = [1, 2] as const;

export function EmulatorPanel() {
  const emulator = useMemo(
    () =>
      createEmulator({
        fetch: (input, init) => fetch(input, init),
        storage: tabStorage(),
      }),
    [],
  );
  const state = useSyncExternalStore(
    emulator.subscribe,
    emulator.getState,
    emulator.getState,
  );

  useEffect(() => {
    void emulator.start();
    return () => emulator.stop();
  }, [emulator]);

  return (
    <>
      <Panel state={state} />

      <Card>
        <CardHeader>
          <CardTitle>This tab's device</CardTitle>
          <CardDescription>
            Each tab is its own device, with its own token, so two tabs can be
            paired as two units.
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
          </dl>
          {state.lastError === null ? null : (
            <p className="mt-4 text-sm text-destructive">
              Last error: {state.lastError}
            </p>
          )}
        </CardContent>
      </Card>

      <RequestLog state={state} />
    </>
  );
}

/** The fake panel: the pairing code, or the last frame, with pixel zoom. */
function Panel({ state }: { readonly state: EmulatorState }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState<number>(ZOOMS[0]);

  useEffect(() => {
    drawFrame(canvasRef.current, state.frame);
  }, [state.frame]);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Panel</CardTitle>
          <CardDescription>
            800×480 in the panel's four grays
            {state.frame ? ` · ${state.frame.format} · ${state.frame.refresh}` : ''}
          </CardDescription>
        </div>
        <div className="flex gap-1">
          {ZOOMS.map((option) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={option === zoom ? 'default' : 'outline'}
              onClick={() => setZoom(option)}
            >
              {option}×
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        <div className="relative overflow-auto rounded-md border bg-white">
          <canvas
            ref={canvasRef}
            width={PANEL_WIDTH}
            height={PANEL_HEIGHT}
            style={{
              display: 'block',
              width: PANEL_WIDTH * zoom,
              height: PANEL_HEIGHT * zoom,
              imageRendering: 'pixelated',
            }}
          />
          {state.phase === 'pairing' ? <PairingCode state={state} /> : null}
        </div>
      </CardContent>
    </Card>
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
                      {entry.status}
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

/** Paints a decoded frame onto the canvas, one pixel per panel pixel. */
function drawFrame(
  canvas: HTMLCanvasElement | null,
  frame: EmulatorFrame | null,
): void {
  if (canvas === null) {
    return;
  }
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }

  const image = context.createImageData(PANEL_WIDTH, PANEL_HEIGHT);
  if (frame === null) {
    image.data.fill(0xff);
  } else {
    for (let pixel = 0; pixel < frame.pixels.length; pixel += 1) {
      const shade = PANEL_SHADES[frame.pixels[pixel]] ?? 0xff;
      const offset = pixel * 4;
      image.data[offset] = shade;
      image.data[offset + 1] = shade;
      image.data[offset + 2] = shade;
      image.data[offset + 3] = 0xff;
    }
  }
  context.putImageData(image, 0, 0);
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
