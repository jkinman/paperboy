'use client';

import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { usePanelZoom } from '@/components/use-panel-zoom';
import { drawFrame } from '@/display/paint';
import {
  browserStorage,
  createEmulator,
  type Emulator,
  type EmulatorState,
} from '@/emulator/device';
import { PANEL_ZOOMS, panelSize, zoomLabel } from '@/lib/panel-zoom';

export function EmulatorPanel() {
  const emulator = useMemo(
    () =>
      createEmulator({
        fetch: (input, init) => fetch(input, init),
        storage: browserStorage(),
      }),
    [],
  );
  const state = useSyncExternalStore(
    emulator.subscribe,
    emulator.getState,
    emulator.getServerSnapshot,
  );

  useEffect(() => {
    void emulator.start();
    return () => emulator.stop();
  }, [emulator]);

  return (
    <>
      <Panel state={state} />
      <Keys emulator={emulator} />
      <Status emulator={emulator} state={state} />
    </>
  );
}

function Keys({ emulator }: { readonly emulator: Emulator }) {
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
        void emulator.pressKey('full');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [emulator]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Panel keys</CardTitle>
        <CardDescription>
          Key1 jumps to the next layout, Key2 toggles cycling and pinned, Key3
          forces a full refresh, or use the keyboard&apos;s 1, 2 and 3.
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
          onClick={() => void emulator.pressKey('full')}
        >
          Key3 · full
        </Button>
      </CardContent>
    </Card>
  );
}

function Status({
  emulator,
  state,
}: {
  readonly emulator: Emulator;
  readonly state: EmulatorState;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>This emulator&apos;s device</CardTitle>
        <CardDescription>
          It pairs with a code and polls the real server for frames. Reset
          forgets the pairing and starts a new one.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
          <Fact label="State" value={state.phase} />
          <Fact label="Device" value={state.deviceId ?? '—'} />
          <Fact label="Hardware id" value={state.hwId || '—'} />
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
          <p className="text-sm text-destructive">
            Last error: {state.lastError}
          </p>
        )}
        <div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void emulator.reset()}
          >
            Reset emulator
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function Panel({ state }: { readonly state: EmulatorState }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoom, chooseZoom] = usePanelZoom();

  useEffect(() => {
    drawFrame(canvasRef.current, state.frame);
  }, [state.frame]);

  const size = zoom === 'fit' ? null : panelSize(zoom);
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Panel</CardTitle>
          <CardDescription>
            800×480 in the panel&apos;s four grays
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
        </div>
      </CardContent>
    </Card>
  );
}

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
        Type this code on the Devices page to link this emulator to the server.
      </span>
    </div>
  );
}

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
