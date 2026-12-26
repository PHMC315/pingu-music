import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlayerController } from './hooks/usePlayerController';
import {
  MEDIA_SESSION_COMMANDS,
  MEDIA_SESSION_EVENTS,
  createAndroidAudioPort,
  type NativeEventHandler,
  type NativeMediaBridge,
} from './lib/adapters/androidAudio';
import {
  createAudioPort,
  isAndroidTauri,
} from './lib/adapters/createAudioPort';
import {
  createFakeAudioPort,
  createFakeBackendBridge,
} from './lib/adapters/fakes';
import type { AudioEvent, AudioPort, AudioSnapshot, Track } from './lib/ports';
import { AppProviders } from './providers/AppProviders';
import { INITIAL_PLAYER_STATE, usePlayerStore } from './store/usePlayerStore';

const SAMPLE_TRACK: Track = {
  id: 'tr-1',
  title: 'Night Drive',
  artist: 'Neon Penguin',
  album: 'Midnight Signals',
  albumId: 'al-1',
  artistId: 'ar-1',
  duration: 240,
  trackNumber: 1,
  suffix: 'flac',
  bitDepth: 24,
  samplingRate: 96000,
  coverArtId: 'al-1',
  coverArtUrl: 'https://music.example.local/rest/getCoverArt?id=al-1',
};

const SECOND_TRACK: Track = {
  ...SAMPLE_TRACK,
  id: 'tr-2',
  title: 'Ice Echo',
  duration: 180,
  trackNumber: 2,
};

interface FakeNativeHarness {
  bridge: NativeMediaBridge;
  calls: Array<{ command: string; args?: Record<string, unknown> }>;
  emit: (event: string, payload?: unknown) => void;
  activeListenerCount: (event?: string) => number;
}

function createFakeNativeMediaBridge(): FakeNativeHarness {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const handlers = new Map<string, Set<NativeEventHandler>>();

  const bridge: NativeMediaBridge = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      calls.push({ command, args });
      return undefined as T;
    },
    async listen<T>(event: string, handler: NativeEventHandler<T>) {
      let set = handlers.get(event);
      if (!set) {
        set = new Set();
        handlers.set(event, set);
      }
      const typed = handler as NativeEventHandler;
      set.add(typed);
      return () => {
        set?.delete(typed);
      };
    },
  };

  return {
    bridge,
    calls,
    emit(event, payload) {
      const set = handlers.get(event);
      if (!set) return;
      for (const handler of [...set]) {
        handler(payload);
      }
    },
    activeListenerCount(event) {
      if (event) {
        return handlers.get(event)?.size ?? 0;
      }
      let total = 0;
      for (const set of handlers.values()) {
        total += set.size;
      }
      return total;
    },
  };
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

describe.each([
  {
    name: 'fakeAudio',
    setup: () => {
      const port = createFakeAudioPort();
      return {
        port: port as AudioPort,
        triggerRemote: (event: AudioEvent) => port.emitEvent(event),
        triggerEnded: () => port.emitEvent({ type: 'ended' }),
        triggerError: (message: string) =>
          port.emitEvent({ type: 'error', message }),
      };
    },
  },
  {
    name: 'androidAudio',
    setup: () => {
      const native = createFakeNativeMediaBridge();
      const port = createAndroidAudioPort(native.bridge);
      return {
        port,
        triggerRemote: (event: AudioEvent) => {
          if (event.type === 'remote') {
            native.emit(MEDIA_SESSION_EVENTS.remote, event.command);
          }
        },
        triggerEnded: () => native.emit(MEDIA_SESSION_EVENTS.ended, {}),
        triggerError: (message: string) =>
          native.emit(MEDIA_SESSION_EVENTS.error, { message }),
      };
    },
  },
])('AudioPort shared contract ($name)', ({ setup }) => {
  it('supports load, play, pause, seek, and clamped setVolume', async () => {
    const { port } = setup();
    const snapshots: AudioSnapshot[] = [];
    const unsubscribe = port.subscribe((snap) => snapshots.push(snap));
    await flushMicrotasks();

    expect(port.getSnapshot().state).toBe('idle');
    expect(port.getSnapshot().streamUrl).toBeNull();

    await port.load('https://music.example.local/rest/stream?id=tr-1', {
      startPositionSeconds: 15,
      metadata: SAMPLE_TRACK,
    });
    expect(port.getSnapshot().streamUrl).toBe(
      'https://music.example.local/rest/stream?id=tr-1',
    );
    expect(port.getSnapshot().positionSeconds).toBe(15);
    expect(port.getSnapshot().durationSeconds).toBe(240);
    expect(port.getSnapshot().state).toBe('paused');

    await port.play();
    expect(port.getSnapshot().state).toBe('playing');

    await port.seek(90);
    expect(port.getSnapshot().positionSeconds).toBe(90);

    await port.seek(-10);
    expect(port.getSnapshot().positionSeconds).toBe(0);

    port.setVolume(1.5);
    expect(port.getSnapshot().volume).toBe(1);
    port.setVolume(-0.2);
    expect(port.getSnapshot().volume).toBe(0);
    port.setVolume(0.65);
    expect(port.getSnapshot().volume).toBe(0.65);

    await port.pause();
    expect(port.getSnapshot().state).toBe('paused');
    expect(snapshots.length).toBeGreaterThanOrEqual(5);

    const countBeforeUnsub = snapshots.length;
    unsubscribe();
    await port.play();
    expect(snapshots.length).toBe(countBeforeUnsub);
  });

  it('forwards remote commands, ended, and error events and unsubscribes cleanly', async () => {
    const { port, triggerRemote, triggerEnded, triggerError } = setup();
    const events: AudioEvent[] = [];
    const unsubscribe = port.subscribeEvents?.((event) => events.push(event));
    expect(unsubscribe).toBeDefined();
    await flushMicrotasks();

    triggerRemote({ type: 'remote', command: { type: 'play' } });
    triggerRemote({ type: 'remote', command: { type: 'pause' } });
    triggerRemote({ type: 'remote', command: { type: 'toggle' } });
    triggerRemote({ type: 'remote', command: { type: 'next' } });
    triggerRemote({ type: 'remote', command: { type: 'previous' } });
    triggerRemote({
      type: 'remote',
      command: { type: 'seek', positionSeconds: 42 },
    });
    triggerEnded();
    triggerError('Stream connection dropped');

    expect(events).toEqual([
      { type: 'remote', command: { type: 'play' } },
      { type: 'remote', command: { type: 'pause' } },
      { type: 'remote', command: { type: 'toggle' } },
      { type: 'remote', command: { type: 'next' } },
      { type: 'remote', command: { type: 'previous' } },
      { type: 'remote', command: { type: 'seek', positionSeconds: 42 } },
      { type: 'ended' },
      { type: 'error', message: 'Stream connection dropped' },
    ]);

    unsubscribe?.();
    triggerEnded();
    triggerError('Should not be received');
    expect(events).toHaveLength(8);
  });
});

describe('androidAudio native bridge behavior', () => {
  it('propagates Track metadata and commands to Tauri MediaSession plugin', async () => {
    const native = createFakeNativeMediaBridge();
    const port = createAndroidAudioPort(native.bridge);

    await port.load('https://music.example.local/rest/stream?id=tr-1', {
      startPositionSeconds: 12,
      metadata: SAMPLE_TRACK,
    });
    await port.play();
    await port.seek(48);
    port.setVolume(0.75);
    await port.pause();

    expect(native.calls).toEqual([
      {
        command: MEDIA_SESSION_COMMANDS.load,
        args: {
          streamUrl: 'https://music.example.local/rest/stream?id=tr-1',
          startPositionSeconds: 12,
          metadata: {
            id: 'tr-1',
            title: 'Night Drive',
            artist: 'Neon Penguin',
            album: 'Midnight Signals',
            durationSeconds: 240,
            artworkUrl: 'https://music.example.local/rest/getCoverArt?id=al-1',
          },
        },
      },
      { command: MEDIA_SESSION_COMMANDS.play, args: undefined },
      { command: MEDIA_SESSION_COMMANDS.seek, args: { positionSeconds: 48 } },
      { command: MEDIA_SESSION_COMMANDS.setVolume, args: { volume: 0.75 } },
      { command: MEDIA_SESSION_COMMANDS.pause, args: undefined },
    ]);
  });

  it('reconciles native playback state updates and ignores invalid bounds', async () => {
    const native = createFakeNativeMediaBridge();
    const port = createAndroidAudioPort(native.bridge);
    const snapshots: AudioSnapshot[] = [];
    const unsubscribe = port.subscribe((snap) => snapshots.push(snap));
    await flushMicrotasks();

    native.emit(MEDIA_SESSION_EVENTS.state, {
      state: 'playing',
      streamUrl: 'https://music.example.local/rest/stream?id=tr-1',
      positionSeconds: 33.5,
      durationSeconds: 240,
      volume: 0.8,
    });

    expect(port.getSnapshot()).toEqual({
      state: 'playing',
      streamUrl: 'https://music.example.local/rest/stream?id=tr-1',
      positionSeconds: 33.5,
      durationSeconds: 240,
      volume: 0.8,
    });

    native.emit(MEDIA_SESSION_EVENTS.state, {
      state: 'paused',
      positionSeconds: -5,
      durationSeconds: 240,
      volume: 2,
    });

    expect(port.getSnapshot().state).toBe('paused');
    expect(port.getSnapshot().positionSeconds).toBe(0);
    expect(port.getSnapshot().volume).toBe(1);
    expect(snapshots).toHaveLength(2);

    unsubscribe();
    await flushMicrotasks();
    expect(native.activeListenerCount()).toBe(0);
  });

  it('handles audio focus loss, ducking, becoming noisy, and resume without corrupting volume or state', async () => {
    const native = createFakeNativeMediaBridge();
    const port = createAndroidAudioPort(native.bridge);
    const unsubscribe = port.subscribe(() => {});
    await flushMicrotasks();

    await port.load('https://music.example.local/rest/stream?id=tr-1', {
      metadata: SAMPLE_TRACK,
    });
    port.setVolume(0.8);
    await port.play();
    expect(port.getSnapshot().state).toBe('playing');
    expect(port.getSnapshot().volume).toBe(0.8);

    // Transient duck keeps playing and preserves preferred volume
    native.emit(MEDIA_SESSION_EVENTS.focus, { type: 'lossTransientCanDuck' });
    expect(port.getSnapshot().state).toBe('playing');
    expect(port.getSnapshot().volume).toBe(0.8);

    // Incoming call (transient loss) pauses cleanly
    native.emit(MEDIA_SESSION_EVENTS.focus, { type: 'lossTransient' });
    expect(port.getSnapshot().state).toBe('paused');

    // Call ends with resume: true resumes cleanly with original volume
    native.emit(MEDIA_SESSION_EVENTS.focus, { type: 'gain', resume: true });
    expect(port.getSnapshot().state).toBe('playing');
    expect(port.getSnapshot().volume).toBe(0.8);

    // Headphones unplugged pauses cleanly
    native.emit(MEDIA_SESSION_EVENTS.focus, { type: 'becomingNoisy' });
    expect(port.getSnapshot().state).toBe('paused');

    // Gain without resume stays paused
    native.emit(MEDIA_SESSION_EVENTS.focus, { type: 'gain', resume: false });
    expect(port.getSnapshot().state).toBe('paused');

    // Permanent audio focus loss pauses cleanly
    await port.play();
    native.emit(MEDIA_SESSION_EVENTS.focus, { type: 'loss' });
    expect(port.getSnapshot().state).toBe('paused');

    unsubscribe();
    await flushMicrotasks();
    expect(native.activeListenerCount()).toBe(0);
  });

  it('does not leak native listeners if unsubscribed before listen resolves', async () => {
    const resolvers: Array<() => void> = [];
    const unlistenSpy = vi.fn();
    const bridge: NativeMediaBridge = {
      invoke: vi.fn().mockResolvedValue(undefined),
      listen: () =>
        new Promise((resolve) => {
          resolvers.push(() => resolve(unlistenSpy));
        }),
    };

    const port = createAndroidAudioPort(bridge);
    const unsubscribe = port.subscribe(() => {});
    unsubscribe();

    for (const resolve of resolvers) {
      resolve();
    }
    await flushMicrotasks();

    expect(unlistenSpy).toHaveBeenCalledTimes(resolvers.length);
    expect(resolvers.length).toBeGreaterThan(0);
  });

  it('resolves local pingu-art cover art to a data URL via updateMetadata without delaying load and ignores stale results', async () => {
    const native = createFakeNativeMediaBridge();
    const port = createAndroidAudioPort(native.bridge);

    let resolveFirst!: (res: Response) => void;
    let resolveSecond!: (res: Response) => void;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveSecond = resolve;
          }),
      );

    try {
      await port.load('https://music.example.local/rest/stream?id=tr-1', {
        metadata: {
          ...SAMPLE_TRACK,
          coverArtUrl: 'http://pingu-art.localhost/al-1',
        },
      });

      expect(native.calls[0]).toEqual({
        command: MEDIA_SESSION_COMMANDS.load,
        args: {
          streamUrl: 'https://music.example.local/rest/stream?id=tr-1',
          metadata: {
            id: SAMPLE_TRACK.id,
            title: SAMPLE_TRACK.title,
            artist: SAMPLE_TRACK.artist,
            album: SAMPLE_TRACK.album,
            durationSeconds: SAMPLE_TRACK.duration,
            artworkUrl: undefined,
          },
        },
      });
      expect(fetchSpy).toHaveBeenCalledWith('http://pingu-art.localhost/al-1');

      // Second load invalidates the first in-flight artwork fetch
      await port.load('https://music.example.local/rest/stream?id=tr-2', {
        metadata: {
          ...SAMPLE_TRACK,
          id: 'tr-2',
          title: 'Second Wave',
          coverArtUrl: 'http://pingu-art.localhost/al-2',
        },
      });

      resolveFirst(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        }),
      );
      await flushMicrotasks();

      const afterStale = native.calls.filter(
        (call) => call.command === MEDIA_SESSION_COMMANDS.updateMetadata,
      );
      expect(afterStale).toHaveLength(0);

      resolveSecond(
        new Response(new Uint8Array([65, 66, 67]), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        }),
      );
      await flushMicrotasks();
      await new Promise((r) => setTimeout(r, 10));

      const afterFresh = native.calls.filter(
        (call) => call.command === MEDIA_SESSION_COMMANDS.updateMetadata,
      );
      expect(afterFresh).toHaveLength(1);
      expect(afterFresh[0]).toEqual({
        command: MEDIA_SESSION_COMMANDS.updateMetadata,
        args: {
          metadata: {
            id: 'tr-2',
            title: 'Second Wave',
            artist: SAMPLE_TRACK.artist,
            album: SAMPLE_TRACK.album,
            durationSeconds: SAMPLE_TRACK.duration,
            artworkUrl: `data:image/jpeg;base64,${btoa('ABC')}`,
          },
        },
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('createAudioPort platform selection', () => {
  it('detects Android Tauri Mobile only when Tauri internals and Android UA are present', () => {
    expect(
      isAndroidTauri({
        hasTauriInternals: true,
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36',
      }),
    ).toBe(true);
    expect(
      isAndroidTauri({
        hasTauriInternals: true,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      }),
    ).toBe(false);
    expect(
      isAndroidTauri({
        hasTauriInternals: false,
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
      }),
    ).toBe(false);
  });

  it('returns an AudioPort matching the selected platform', () => {
    const androidPort = createAudioPort({
      hasTauriInternals: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
    });
    const desktopPort = createAudioPort({
      hasTauriInternals: true,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    });

    expect(androidPort.getSnapshot().state).toBe('idle');
    expect(desktopPort.getSnapshot().state).toBe('idle');
  });
});

describe('usePlayerController handles toggle remote command', () => {
  beforeEach(() => {
    usePlayerStore.setState(INITIAL_PLAYER_STATE);
  });

  it('toggles playback when receiving remote toggle, next, previous, and seek commands', async () => {
    const backend = createFakeBackendBridge({
      connected: true,
      configured: true,
      url: 'https://music.example.local',
      username: 'alice',
    });
    const native = createFakeNativeMediaBridge();
    const audio = createAndroidAudioPort(native.bridge);

    const wrapper = ({ children }: { children: ReactNode }) => (
      <AppProviders backend={backend} audio={audio}>
        {children}
      </AppProviders>
    );

    const { result } = renderHook(() => usePlayerController(true), { wrapper });
    await act(async () => {
      await flushMicrotasks();
      await result.current.playTracks([SAMPLE_TRACK, SECOND_TRACK], 0);
    });

    expect(usePlayerStore.getState().isPlaying).toBe(true);
    expect(usePlayerStore.getState().currentIndex).toBe(0);

    await act(async () => {
      native.emit(MEDIA_SESSION_EVENTS.remote, { type: 'toggle' });
      await flushMicrotasks();
    });
    expect(usePlayerStore.getState().isPlaying).toBe(false);

    await act(async () => {
      native.emit(MEDIA_SESSION_EVENTS.remote, { type: 'toggle' });
      await flushMicrotasks();
    });
    expect(usePlayerStore.getState().isPlaying).toBe(true);

    await act(async () => {
      native.emit(MEDIA_SESSION_EVENTS.remote, {
        type: 'seek',
        positionSeconds: 75,
      });
      await flushMicrotasks();
    });
    expect(usePlayerStore.getState().positionSeconds).toBe(75);

    await act(async () => {
      native.emit(MEDIA_SESSION_EVENTS.remote, { type: 'next' });
      await flushMicrotasks();
    });
    expect(usePlayerStore.getState().currentIndex).toBe(1);
  });
});
