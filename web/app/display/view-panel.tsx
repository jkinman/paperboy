'use client';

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

export const VIEW_ALREADY_OPEN_MESSAGE =
  'This view is already open in another tab';
export const VIEW_PAUSED_MESSAGE =
  'This view is paused while another tab is active';
export const VIEW_REVOKED_MESSAGE =
  'This view link was revoked or the device was removed. Open it again from the Devices page.';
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
    session.getServerSnapshot,
  );

  useEffect(() => {
    void session.start();
    return () => session.close();
  }, [session]);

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
