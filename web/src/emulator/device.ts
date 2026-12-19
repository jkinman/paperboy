import {
  createBrowserDevice,
  realTimers,
  type BrowserDevice,
  type BrowserDeviceConnectionOptions,
  type BrowserDeviceFetch,
  type BrowserDeviceFrame,
  type BrowserDeviceKey,
  type BrowserDevicePhase,
  type BrowserDeviceState,
  type BrowserDeviceStorage,
  type BrowserDeviceTimers,
} from '../browser-device/core';
import { EMULATOR_FW_PREFIX } from '../device/kind';
import {
  createTabGuard,
  type TabGuard,
  type TabGuardState,
  type TabLeaseTransport,
} from '../lib/tab-guard';
import {
  createEmulatorRegistry,
  EMULATOR_CREDENTIAL_KEYS,
} from './registry';

export * from '../browser-device/core';
export { browserStorage, emulatorEntryState } from './registry';

export const EMULATOR_FW = `${EMULATOR_FW_PREFIX}0.1.0`;

export type EmulatorFetch = BrowserDeviceFetch;

export type EmulatorStorage = BrowserDeviceStorage;

export type EmulatorTimers = BrowserDeviceTimers;

export type EmulatorPhase = BrowserDevicePhase;

export type EmulatorKey = BrowserDeviceKey;

export type EmulatorFrame = BrowserDeviceFrame;

export type EmulatorState = BrowserDeviceState;

export interface EmulatorOptions extends BrowserDeviceConnectionOptions {
  readonly hwId: string;
  readonly fw?: string;
  readonly offline?: boolean;
  readonly batteryMv?: number;
  readonly speed?: number;
  readonly tabTransport?: TabLeaseTransport;
  readonly tabId?: string;
}

export function emulatorTabScope(hwId: string): string {
  return `emulator/${hwId}`;
}

export interface Emulator extends BrowserDevice {
  getTabState(): TabGuardState;
  getServerTabState(): TabGuardState;
  subscribeTab(listener: (state: TabGuardState) => void): () => void;
  takeover(): Promise<void>;
}

const SERVER_TAB_STATE: TabGuardState = { status: 'idle', holderId: null };

export function createEmulator(options: EmulatorOptions): Emulator {
  const { storage, hwId } = options;
  const timers = options.timers ?? realTimers;
  const registry = createEmulatorRegistry(storage);
  const device = createBrowserDevice({
    fetch: options.fetch,
    storage: registry.storageFor(hwId),
    storageKeys: EMULATOR_CREDENTIAL_KEYS,
    timers,
    fw: options.fw ?? EMULATOR_FW,
    resolveHwId: () => {
      registry.ensure(hwId);
      return hwId;
    },
    reportBattery: true,
    batteryMv: options.batteryMv,
    offline: options.offline,
    speed: options.speed,
  });

  let guard: TabGuard | null = null;
  let tabState: TabGuardState = SERVER_TAB_STATE;
  const tabListeners = new Set<(state: TabGuardState) => void>();
  let wanted = false;
  let polling = false;
  let activation: Promise<void> = Promise.resolve();

  function updateTabState(next: TabGuardState): void {
    if (next.status === tabState.status && next.holderId === tabState.holderId) {
      return;
    }
    tabState = next;
    for (const listener of [...tabListeners]) {
      listener(tabState);
    }
  }

  function begin(): void {
    if (!wanted || polling || guard === null) {
      return;
    }
    if (guard.getState().status !== 'active') {
      return;
    }
    polling = true;
    activation = device.start();
    void activation.catch(() => {});
  }

  function ensureGuard(): TabGuard {
    if (guard !== null) {
      return guard;
    }
    const created = createTabGuard({
      scope: emulatorTabScope(hwId),
      ...(options.tabId === undefined ? {} : { tabId: options.tabId }),
      ...(options.tabTransport === undefined
        ? {}
        : { transport: options.tabTransport }),
    });
    created.subscribe((state) => {
      updateTabState(state);
      if (state.status === 'active') {
        begin();
      } else if (polling) {
        polling = false;
        device.stop();
      }
    });
    guard = created;
    return created;
  }

  async function start(): Promise<void> {
    const current = ensureGuard();
    if (!wanted) {
      wanted = true;
      current.acquire();
    }
    if (current.getState().status === 'active') {
      begin();
      await activation;
    }
  }

  function stop(): void {
    wanted = false;
    polling = false;
    device.stop();
    const current = guard;
    guard = null;
    current?.close();
  }

  async function takeover(): Promise<void> {
    const current = ensureGuard();
    wanted = true;
    current.takeover();
    if (current.getState().status === 'active') {
      begin();
      await activation;
    }
  }

  return {
    start,
    stop,
    wake: async () => {
      if (guard?.getState().status !== 'active') {
        return;
      }
      await device.wake();
    },
    setOffline: (offline) => device.setOffline(offline),
    setBatteryMv: (millivolts) => device.setBatteryMv(millivolts),
    setSpeed: (speed) => device.setSpeed(speed),
    pressKey: async (key) => {
      if (guard?.getState().status !== 'active') {
        return;
      }
      await device.pressKey(key);
    },
    factoryReset: async () => {
      if (guard?.getState().status !== 'active') {
        return;
      }
      await device.factoryReset();
    },
    getState: device.getState,
    getServerSnapshot: device.getServerSnapshot,
    subscribe: device.subscribe,
    getTabState: () => tabState,
    getServerTabState: () => SERVER_TAB_STATE,
    subscribeTab(listener) {
      tabListeners.add(listener);
      return () => {
        tabListeners.delete(listener);
      };
    },
    takeover,
  };
}
