import type { AudioPort, AudioSnapshot, BackendBridge, ServerStatus } from '../ports';

export interface FakeBackendBridge extends BackendBridge {
  setServerStatus(status: ServerStatus): void;
  pingCount(): number;
}

export function createFakeBackendBridge(
  initialStatus: ServerStatus = { connected: false, error: 'Server not configured' },
): FakeBackendBridge {
  let status = initialStatus;
  let calls = 0;

  return {
    async pingServer() {
      calls += 1;
      return status;
    },
    setServerStatus(next) {
      status = next;
    },
    pingCount() {
      return calls;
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
        positionSeconds: Math.max(0, Math.min(positionSeconds, snapshot.durationSeconds || positionSeconds)),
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
