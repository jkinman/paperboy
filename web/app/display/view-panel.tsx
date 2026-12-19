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
  KeyStripShell,
  OfflineBadge,
  PanelStage,
  StripButton,
  useFramePaint,
  useKeyStrip,
} from '@/display/panel-parts';
import { clearViewToken, resolveViewName, resolveViewToken } from '@/display/view-token';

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
    let sentinel: WakeLockSentinel | null = null;
    let active = true;

    async function acquire(): Promise<void> {
      const api: WakeLock | undefined = navigator.wakeLock;
      if (!active || api === undefined || document.visibilityState !== 'visible') {
        return;
      }
      try {
        const next = await api.request('screen');
        if (active) {
          sentinel = next;
        } else {
          await next.release();
        }
      } catch {
      }
    }

    function onVisibilityChange(): void {
      if (document.visibilityState === 'visible') {
        void acquire();
        void view.wake();
      }
    }

    void acquire();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      const held = sentinel;
      sentinel = null;
      if (held !== null) {
        void held.release().catch(() => {});
      }
    };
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
  const { visible, toggle } = useKeyStrip();

  useFramePaint(canvasRef, state.frame);

  const pressKey = (key: 'next' | 'mode' | 'full') => {
    void view.pressKey(key);
  };

  const keysBlocked = state.offlineBadge;

  return (
    <PanelStage onTap={toggle}>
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
      {visible ? (
        <KeyStrip
          keysBlocked={keysBlocked}
          onNext={() => pressKey('next')}
          onMode={() => pressKey('mode')}
          onFull={() => pressKey('full')}
        />
      ) : null}
    </PanelStage>
  );
}

function KeyStrip({
  keysBlocked,
  onNext,
  onMode,
  onFull,
}: {
  readonly keysBlocked: boolean;
  readonly onNext: () => void;
  readonly onMode: () => void;
  readonly onFull: () => void;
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
      </div>
    </KeyStripShell>
  );
}
