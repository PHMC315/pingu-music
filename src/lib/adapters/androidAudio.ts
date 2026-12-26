import { addPluginListener, invoke } from '@tauri-apps/api/core';
import type {
  AudioEvent,
  AudioLoadOptions,
  AudioPort,
  AudioSnapshot,
  MediaRemoteCommand,
  PlaybackState,
  Track,
} from '../ports';

export const MEDIA_SESSION_COMMANDS = {
  load: 'plugin:media-session|load',
  play: 'plugin:media-session|play',
  pause: 'plugin:media-session|pause',
  seek: 'plugin:media-session|seek',
  setVolume: 'plugin:media-session|setVolume',
  updateMetadata: 'plugin:media-session|updateMetadata',
  stop: 'plugin:media-session|stop',
} as const;

export const MEDIA_SESSION_EVENTS = {
  state: 'media-session://state',
  remote: 'media-session://remote',
  ended: 'media-session://ended',
  error: 'media-session://error',
  focus: 'media-session://focus',
} as const;

export interface MediaMetadataPayload {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSeconds?: number;
  artworkUrl?: string;
}

export interface NativeStatePayload {
  state?: PlaybackState;
  streamUrl?: string | null;
  positionSeconds?: number;
  durationSeconds?: number;
  volume?: number;
}

export interface NativeErrorPayload {
  message?: string;
}

export type AudioFocusEventType =
  | 'gain'
  | 'loss'
  | 'lossTransient'
  | 'lossTransientCanDuck'
  | 'becomingNoisy';

export interface NativeFocusPayload {
  type: AudioFocusEventType;
  resume?: boolean;
}

export type NativeEventHandler<T = unknown> = (payload: T) => void;

export interface NativeMediaBridge {
  invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>;
  listen<T = unknown>(
    event: string,
    handler: NativeEventHandler<T>,
  ): Promise<() => void>;
}

export function createTauriNativeMediaBridge(): NativeMediaBridge {
  return {
    invoke<T>(command: string, args?: Record<string, unknown>) {
      return invoke<T>(command, args);
    },
    listen<T>(event: string, handler: NativeEventHandler<T>) {
      return addPluginListener<T>('media-session', event, (payload) =>
        handler(payload),
      ).then((listener) => () => {
        void listener.unregister();
      });
    },
  };
}

function isLocalArtUrl(url?: string): url is string {
  return typeof url === 'string' && /^https?:\/\/pingu-art\.localhost\//i.test(url);
}

async function resolveLocalArtDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const contentType = res.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
    return `data:${contentType};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

function toMetadataPayload(track: Track): MediaMetadataPayload {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationSeconds: track.duration,
    artworkUrl: track.coverArtUrl,
  };
}

function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 1;
  return Math.max(0, Math.min(1, volume));
}

function clampSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;
  return Math.max(0, seconds);
}

function isPlaybackState(value: unknown): value is PlaybackState {
  return value === 'idle' || value === 'playing' || value === 'paused';
}

function parseRemoteCommand(payload: unknown): MediaRemoteCommand | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as { type?: unknown; positionSeconds?: unknown };
  switch (record.type) {
    case 'play':
    case 'pause':
    case 'toggle':
    case 'next':
    case 'previous':
      return { type: record.type };
    case 'seek':
      if (typeof record.positionSeconds === 'number') {
        return {
          type: 'seek',
          positionSeconds: clampSeconds(record.positionSeconds),
        };
      }
      return null;
    default:
      return null;
  }
}

export function createAndroidAudioPort(
  bridge: NativeMediaBridge = createTauriNativeMediaBridge(),
): AudioPort {
  let snapshot: AudioSnapshot = {
    state: 'idle',
    streamUrl: null,
    positionSeconds: 0,
    durationSeconds: 0,
    volume: 1,
  };

  const listeners = new Set<(next: AudioSnapshot) => void>();
  const eventListeners = new Set<(event: AudioEvent) => void>();
  let unlistenFns: Array<() => void> = [];
  let listeningPromise: Promise<void> | null = null;
  let attachGeneration = 0;
  let artworkGen = 0;

  const emitSnapshot = () => {
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
  };

  const emitEvent = (event: AudioEvent) => {
    for (const listener of [...eventListeners]) {
      listener(event);
    }
  };

  const updateSnapshot = (patch: Partial<AudioSnapshot>) => {
    snapshot = { ...snapshot, ...patch };
    emitSnapshot();
  };

  const hasSubscribers = () => listeners.size > 0 || eventListeners.size > 0;

  const teardownListeners = () => {
    attachGeneration += 1;
    listeningPromise = null;
    const toRemove = unlistenFns;
    unlistenFns = [];
    for (const unlisten of toRemove) {
      unlisten();
    }
  };

  const ensureListening = () => {
    if (listeningPromise) return;
    const generation = ++attachGeneration;

    const register = <T,>(event: string, handler: NativeEventHandler<T>) =>
      bridge.listen<T>(event, handler).then((unlisten) => {
        if (generation !== attachGeneration || !hasSubscribers()) {
          unlisten();
          return;
        }
        unlistenFns.push(unlisten);
      });

    listeningPromise = Promise.all([
      register<NativeStatePayload>(MEDIA_SESSION_EVENTS.state, (payload) => {
        if (!payload || typeof payload !== 'object') return;
        const patch: Partial<AudioSnapshot> = {};
        if (isPlaybackState(payload.state)) {
          patch.state = payload.state;
        }
        if (payload.streamUrl !== undefined) {
          patch.streamUrl = payload.streamUrl;
        }
        if (typeof payload.positionSeconds === 'number') {
          patch.positionSeconds = clampSeconds(payload.positionSeconds);
        }
        if (typeof payload.durationSeconds === 'number') {
          patch.durationSeconds = clampSeconds(payload.durationSeconds);
        }
        if (typeof payload.volume === 'number') {
          patch.volume = clampVolume(payload.volume);
        }
        updateSnapshot(patch);
      }),
      register<unknown>(MEDIA_SESSION_EVENTS.remote, (payload) => {
        const command = parseRemoteCommand(payload);
        if (command) {
          emitEvent({ type: 'remote', command });
        }
      }),
      register(MEDIA_SESSION_EVENTS.ended, () => {
        updateSnapshot({ state: 'paused' });
        emitEvent({ type: 'ended' });
      }),
      register<NativeErrorPayload>(MEDIA_SESSION_EVENTS.error, (payload) => {
        const message =
          payload && typeof payload.message === 'string' && payload.message.trim()
            ? payload.message
            : 'Unable to play Stream from Server';
        updateSnapshot({ state: 'paused' });
        emitEvent({ type: 'error', message });
      }),
      register<NativeFocusPayload>(MEDIA_SESSION_EVENTS.focus, (payload) => {
        if (!payload || typeof payload !== 'object') return;
        switch (payload.type) {
          case 'loss':
          case 'lossTransient':
          case 'becomingNoisy':
            if (snapshot.state === 'playing') {
              updateSnapshot({ state: 'paused' });
            }
            break;
          case 'gain':
            if (payload.resume && snapshot.streamUrl) {
              updateSnapshot({ state: 'playing' });
            }
            break;
          case 'lossTransientCanDuck':
            // Native service ducks AudioTrack volume temporarily while preserving user volume.
            break;
        }
      }),
    ])
      .then(() => undefined)
      .catch(() => {
        if (generation === attachGeneration) {
          listeningPromise = null;
        }
      });
  };

  return {
    getSnapshot() {
      return snapshot;
    },
    async load(streamUrl: string, options?: AudioLoadOptions) {
      const gen = ++artworkGen;
      const startPositionSeconds = clampSeconds(options?.startPositionSeconds ?? 0);
      const rawMetadata = options?.metadata
        ? toMetadataPayload(options.metadata)
        : undefined;
      const localArtUrl = isLocalArtUrl(rawMetadata?.artworkUrl)
        ? rawMetadata.artworkUrl
        : null;
      const metadata =
        rawMetadata && localArtUrl
          ? { ...rawMetadata, artworkUrl: undefined }
          : rawMetadata;
      const args: Record<string, unknown> = { streamUrl };
      if (startPositionSeconds > 0) {
        args.startPositionSeconds = startPositionSeconds;
      }
      if (metadata) {
        args.metadata = metadata;
      }

      await bridge.invoke(MEDIA_SESSION_COMMANDS.load, args);
      updateSnapshot({
        streamUrl,
        positionSeconds: startPositionSeconds,
        durationSeconds:
          metadata?.durationSeconds && metadata.durationSeconds > 0
            ? metadata.durationSeconds
            : snapshot.durationSeconds,
        state: 'paused',
      });

      if (rawMetadata && localArtUrl) {
        void resolveLocalArtDataUrl(localArtUrl).then((dataUrl) => {
          if (!dataUrl || gen !== artworkGen) return;
          return bridge
            .invoke(MEDIA_SESSION_COMMANDS.updateMetadata, {
              metadata: { ...rawMetadata, artworkUrl: dataUrl },
            })
            .catch(() => {
              // Artwork update must never interrupt playback.
            });
        });
      }
    },
    async play() {
      await bridge.invoke(MEDIA_SESSION_COMMANDS.play);
      updateSnapshot({ state: 'playing' });
    },
    async pause() {
      await bridge.invoke(MEDIA_SESSION_COMMANDS.pause);
      updateSnapshot({ state: 'paused' });
    },
    async seek(positionSeconds: number) {
      const target = clampSeconds(positionSeconds);
      const clamped =
        snapshot.durationSeconds > 0
          ? Math.min(target, snapshot.durationSeconds)
          : target;
      await bridge.invoke(MEDIA_SESSION_COMMANDS.seek, {
        positionSeconds: clamped,
      });
      updateSnapshot({ positionSeconds: clamped });
    },
    setVolume(volume: number) {
      const clamped = clampVolume(volume);
      updateSnapshot({ volume: clamped });
      void bridge
        .invoke(MEDIA_SESSION_COMMANDS.setVolume, { volume: clamped })
        .catch(() => {
          // Native service reports playback failures via error event.
        });
    },
    subscribe(listener) {
      listeners.add(listener);
      ensureListening();
      return () => {
        listeners.delete(listener);
        if (!hasSubscribers()) {
          teardownListeners();
        }
      };
    },
    subscribeEvents(listener) {
      eventListeners.add(listener);
      ensureListening();
      return () => {
        eventListeners.delete(listener);
        if (!hasSubscribers()) {
          teardownListeners();
        }
      };
    },
  };
}
