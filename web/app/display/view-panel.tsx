'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import { realTimers } from '@/browser-device/core';
import {
  createBrowserView,
  type BrowserView,
  type BrowserViewState,
} from '@/browser-device/view';
import { browserLocalStorage } from '@/lib/browser-storage';
import {
  EinkFlashButton,
  KeyStripShell,
  OfflineBadge,
  PanelStage,
  StripButton,
  useEinkFlash,
  useFramePaint,
  useKeyStrip,
} from '@/display/panel-parts';
import { clearViewToken, resolveViewName, resolveViewToken } from '@/display/view-token';
import { createDisplayWakeLock } from '@/display/wake-lock';

export const VIEW_REVOKED_MESSAGE =
  'This view link was revoked or the device was removed. Open it again from the Devices page.';
export const VIEW_MISSING_MESSAGE =
  'This browser has no view link for this device. Open it from the Devices page.';

export function ViewPanel({ deviceId }: { readonly deviceId: string }) {
  const view = useMemo(
    () =>
      createBrowserView({
        timers: realTimers,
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
    view.subscribe,
    view.getState,
    view.getServerSnapshot,
  );

  useEffect(() => {
    void view.start();
    return () => view.stop();
  }, [view]);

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

  useEffect(() => {
    const wakeLock = createDisplayWakeLock(view);
    return () => wakeLock.close();
  }, [view]);

  if (state.status === 'revoked') {
    return <RevokedView />;
  }
  if (state.status === 'missing') {
    return <MissingLinkView />;
  }
  return <ViewStage view={view} state={state} />;
}

export function RevokedView() {
  return (
    <main className="fixed inset-0 flex touch-none flex-col items-center justify-center gap-3 overflow-hidden overscroll-none bg-black px-6 text-center text-white select-none">
      <p className="max-w-md text-lg font-medium">{VIEW_REVOKED_MESSAGE}</p>
    </main>
  );
}

export function MissingLinkView() {
  return (
    <main className="fixed inset-0 flex touch-none flex-col items-center justify-center gap-3 overflow-hidden overscroll-none bg-black px-6 text-center text-white select-none">
      <p className="max-w-md text-lg font-medium">{VIEW_MISSING_MESSAGE}</p>
    </main>
  );
}

function ViewStage({
  view,
  state,
}: {
  readonly view: BrowserView;
  readonly state: BrowserViewState;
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
    void view.pressKey(key);
  };

  const toggleFlash = () => {
    toggleEinkFlash();
    touchStrip();
  };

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
