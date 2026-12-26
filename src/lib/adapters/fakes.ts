import type {
  AudioPort,
  AudioSnapshot,
  BackendBridge,
  ServerCredentials,
  ServerStatus,
} from '../ports';

export interface FakeCallCounts {
  getStatus: number;
  testConnection: number;
  saveConfig: number;
  clearConfig: number;
}

export interface FakeBackendBridge extends BackendBridge {
  setServerStatus(status: ServerStatus): void;
  setTestResponse(status: ServerStatus | null): void;
  setSaveResponse(status: ServerStatus | null): void;
  getCallCounts(): FakeCallCounts;
  getLastCredentials(): ServerCredentials | null;
}

export function createFakeBackendBridge(
  initialStatus: ServerStatus = {
    connected: false,
    configured: false,
    error: 'Server not configured',
  },
): FakeBackendBridge {
  let status = initialStatus;
  let testResponse: ServerStatus | null = null;
  let saveResponse: ServerStatus | null = null;
  let lastCredentials: ServerCredentials | null = null;
  const calls: FakeCallCounts = {
    getStatus: 0,
    testConnection: 0,
    saveConfig: 0,
    clearConfig: 0,
  };

  return {
    async getServerStatus() {
      calls.getStatus += 1;
      return status;
    },
    async testServerConnection(credentials) {
      calls.testConnection += 1;
      lastCredentials = credentials;
      if (testResponse) {
        return testResponse;
      }
      return {
        connected: true,
        configured: false,
        url: credentials.url.trim().replace(/\/+$/, ''),
        username: credentials.username.trim(),
      };
    },
    async saveServerConfig(credentials) {
      calls.saveConfig += 1;
      lastCredentials = credentials;
      if (saveResponse) {
        if (saveResponse.connected) {
          status = { ...saveResponse, configured: true };
        }
        return saveResponse;
      }
      const saved: ServerStatus = {
        connected: true,
        configured: true,
        url: credentials.url.trim().replace(/\/+$/, ''),
        username: credentials.username.trim(),
      };
      status = saved;
      return saved;
    },
    async clearServerConfig() {
      calls.clearConfig += 1;
      lastCredentials = null;
      status = {
        connected: false,
        configured: false,
        error: 'Server not configured',
      };
      return status;
    },
    setServerStatus(next) {
      status = next;
    },
    setTestResponse(next) {
      testResponse = next;
    },
    setSaveResponse(next) {
      saveResponse = next;
    },
    getCallCounts() {
      return { ...calls };
    },
    getLastCredentials() {
      return lastCredentials;
    },
  };
}

export interface FakeAudioPort extends AudioPort {
  emit(patch: Partial<AudioSnapshot>): void;
}

export function createFakeAudioPort(
  initial: Partial<AudioSnapshot> = {},
): FakeAudioPort {
  let snapshot: AudioSnapshot = {
    state: 'idle',
    streamUrl: null,
    positionSeconds: 0,
    durationSeconds: 0,
    volume: 1,
    ...initial,
  };
  const listeners = new Set<(next: AudioSnapshot) => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  return {
    getSnapshot() {
      return snapshot;
    },
    async load(streamUrl) {
      snapshot = { ...snapshot, streamUrl, positionSeconds: 0, state: 'paused' };
      notify();
    },
    async play() {
      snapshot = { ...snapshot, state: 'playing' };
      notify();
    },
    async pause() {
      snapshot = { ...snapshot, state: 'paused' };
      notify();
    },
    async seek(positionSeconds) {
      snapshot = {
        ...snapshot,
        positionSeconds: Math.max(
          0,
          Math.min(positionSeconds, snapshot.durationSeconds || positionSeconds),
        ),
      };
      notify();
    },
    setVolume(volume) {
      snapshot = { ...snapshot, volume: Math.max(0, Math.min(1, volume)) };
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit(patch) {
      snapshot = { ...snapshot, ...patch };
      notify();
    },
  };
}
