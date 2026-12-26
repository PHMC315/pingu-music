import { useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { isAndroidTauri } from '../lib/adapters/createAudioPort';
import type { StreamQuality, Track } from '../lib/ports';
import { useAudioPort, useBackendBridge } from '../providers/usePorts';
import {
  getActiveTrack,
  getNextQueueIndex,
  getPreviousQueueIndex,
  scrobbleThresholdSeconds,
  toPersistedPlaybackState,
  usePlayerStore,
} from '../store/usePlayerStore';

const PERSIST_DEBOUNCE_MS = 500;
const SEEK_STEP_SECONDS = 5;
const PREVIOUS_RESTART_SECONDS = 3;

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest('[role="slider"]'));
}

export function usePlayerController(serverConfigured: boolean) {
  const backend = useBackendBridge();
  const audio = useAudioPort();

  const loadGenRef = useRef(0);
  const persistTimerRef = useRef<number | null>(null);
  const restoredForServerRef = useRef(false);

  const persistNow = useCallback(() => {
    const state = usePlayerStore.getState();
    if (!serverConfigured || !state.hasRestored) {
      return;
    }
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    void backend
      .savePlaybackState(toPersistedPlaybackState(state))
      .catch(() => {
        // Non-fatal: persistence retries on next state change.
      });
  }, [backend, serverConfigured]);

  const schedulePersist = useCallback(() => {
    const state = usePlayerStore.getState();
    if (!serverConfigured || !state.hasRestored) {
      return;
    }
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      const latest = usePlayerStore.getState();
      void backend
        .savePlaybackState(toPersistedPlaybackState(latest))
        .catch(() => {
          // Non-fatal persistence failure.
        });
    }, PERSIST_DEBOUNCE_MS);
  }, [backend, serverConfigured]);

  const loadAndPlay = useCallback(
    async (
      track: Track,
      options: {
        quality: StreamQuality;
        startPositionSeconds?: number;
        autoPlay: boolean;
        scrobbleNowPlaying: boolean;
        nonce: number;
      },
    ) => {
      const gen = ++loadGenRef.current;
      const store = usePlayerStore.getState();
      store.setLoadingStream(true);
      store.setStreamError(null);

      try {
        const streamUrl = await backend.getStreamUrl(track.id, options.quality);
        if (gen !== loadGenRef.current) {
          return;
        }
        await audio.load(streamUrl, {
          startPositionSeconds: options.startPositionSeconds,
          metadata: track,
        });
        if (gen !== loadGenRef.current) {
          return;
        }
        usePlayerStore
          .getState()
          .setLoadedStreamKey(`${track.id}:${options.quality}`);

        if (options.autoPlay) {
          await audio.play();
          if (gen !== loadGenRef.current) {
            return;
          }
          if (options.scrobbleNowPlaying) {
            void backend.scrobbleTrack(track.id, false).catch(() => {
              // Scrobble errors must never interrupt playback.
            });
          }
        }
        persistNow();
      } catch (err) {
        if (gen !== loadGenRef.current) {
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Unable to start Stream';
        usePlayerStore.getState().setStreamError(message);
        toast.error(message);
      } finally {
        if (gen === loadGenRef.current) {
          usePlayerStore.getState().setLoadingStream(false);
        }
      }
    },
    [audio, backend, persistNow],
  );

  const playTracks = useCallback(
    async (tracks: Track[], startIndex = 0) => {
      if (tracks.length === 0) {
        return;
      }
      const store = usePlayerStore.getState();
      store.setQueueAndIndex(tracks, startIndex);
      const latest = usePlayerStore.getState();
      const active = getActiveTrack(latest);
      if (!active) {
        return;
      }
      await loadAndPlay(active, {
        quality: latest.quality,
        autoPlay: true,
        scrobbleNowPlaying: true,
        nonce: latest.playNonce,
      });
    },
    [loadAndPlay],
  );

  const playTrack = useCallback(
    async (track: Track) => {
      await playTracks([track], 0);
    },
    [playTracks],
  );

  const playNext = useCallback(
    async (tracks: Track[]) => {
      if (tracks.length === 0) return;
      const state = usePlayerStore.getState();
      if (state.queue.length === 0 || state.currentIndex === null) {
        await playTracks(tracks, 0);
        return;
      }
      state.playNext(tracks);
      persistNow();
      toast.success(
        tracks.length === 1
          ? `Playing "${tracks[0].title}" next`
          : `Playing ${tracks.length} Tracks next`,
      );
    },
    [persistNow, playTracks],
  );

  const addToQueue = useCallback(
    async (tracks: Track[]) => {
      if (tracks.length === 0) return;
      const state = usePlayerStore.getState();
      if (state.queue.length === 0 || state.currentIndex === null) {
        await playTracks(tracks, 0);
        return;
      }
      state.appendToQueue(tracks);
      persistNow();
      toast.success(
        tracks.length === 1
          ? `Added "${tracks[0].title}" to Queue`
          : `Added ${tracks.length} Tracks to Queue`,
      );
    },
    [persistNow, playTracks],
  );

  const playTracksShuffled = useCallback(
    async (tracks: Track[]) => {
      if (tracks.length === 0) {
        return;
      }
      const store = usePlayerStore.getState();
      store.setShuffle(true);
      const startIndex = Math.floor(Math.random() * tracks.length);
      store.setQueueAndIndex(tracks, startIndex);
      const latest = usePlayerStore.getState();
      const active = getActiveTrack(latest);
      if (!active) {
        return;
      }
      await loadAndPlay(active, {
        quality: latest.quality,
        autoPlay: true,
        scrobbleNowPlaying: true,
        nonce: latest.playNonce,
      });
    },
    [loadAndPlay],
  );

  const jumpToQueueIndex = useCallback(
    async (index: number, options: { recordHistory?: boolean } = { recordHistory: true }) => {
      const store = usePlayerStore.getState();
      if (index < 0 || index >= store.queue.length) {
        return;
      }
      store.jumpToQueueIndex(index, options);
      const latest = usePlayerStore.getState();
      const active = getActiveTrack(latest);
      if (!active) {
        return;
      }
      await loadAndPlay(active, {
        quality: latest.quality,
        autoPlay: true,
        scrobbleNowPlaying: true,
        nonce: latest.playNonce,
      });
    },
    [loadAndPlay],
  );

  const togglePlayPause = useCallback(async () => {
    const state = usePlayerStore.getState();
    const active = getActiveTrack(state);
    if (!active) {
      return;
    }

    if (state.isPlaying) {
      await audio.pause();
      persistNow();
      return;
    }

    const expectedKey = `${active.id}:${state.quality}`;
    if (state.loadedStreamKey !== expectedKey) {
      await loadAndPlay(active, {
        quality: state.quality,
        startPositionSeconds: state.positionSeconds,
        autoPlay: true,
        scrobbleNowPlaying: true,
        nonce: state.playNonce,
      });
      return;
    }

    try {
      await audio.play();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to resume Stream';
      usePlayerStore.getState().setStreamError(message);
      toast.error(message);
    }
  }, [audio, loadAndPlay, persistNow]);

  const seek = useCallback(
    async (positionSeconds: number) => {
      const state = usePlayerStore.getState();
      const active = getActiveTrack(state);
      if (!active) {
        return;
      }
      const duration = state.durationSeconds || active.duration || 0;
      const clamped = Math.max(
        0,
        duration > 0 ? Math.min(positionSeconds, duration) : positionSeconds,
      );
      usePlayerStore.getState().syncFromAudio({ positionSeconds: clamped });

      const expectedKey = `${active.id}:${state.quality}`;
      if (state.loadedStreamKey === expectedKey) {
        await audio.seek(clamped);
      }
      schedulePersist();
    },
    [audio, schedulePersist],
  );

  const next = useCallback(
    async (manual = true) => {
      const state = usePlayerStore.getState();
      const nextIndex = getNextQueueIndex(state, { manual });
      if (nextIndex === null) {
        await audio.pause();
        usePlayerStore.getState().syncFromAudio({ isPlaying: false });
        persistNow();
        return;
      }
      await jumpToQueueIndex(nextIndex, { recordHistory: true });
    },
    [audio, jumpToQueueIndex, persistNow],
  );

  const previous = useCallback(async () => {
    const state = usePlayerStore.getState();
    const active = getActiveTrack(state);
    if (!active) {
      return;
    }
    if (state.positionSeconds > PREVIOUS_RESTART_SECONDS) {
      await seek(0);
      return;
    }
    const historyIndex = usePlayerStore.getState().popPlayHistory();
    if (
      historyIndex !== null &&
      historyIndex >= 0 &&
      historyIndex < state.queue.length
    ) {
      await jumpToQueueIndex(historyIndex, { recordHistory: false });
      return;
    }
    const prevIndex = getPreviousQueueIndex(state);
    if (prevIndex === null) {
      return;
    }
    await jumpToQueueIndex(prevIndex, { recordHistory: false });
  }, [jumpToQueueIndex, seek]);

  const toggleQuality = useCallback(async () => {
    const state = usePlayerStore.getState();
    const nextQuality: StreamQuality =
      state.quality === 'original' ? 'transcoded' : 'original';
    state.setQuality(nextQuality);

    const active = getActiveTrack(state);
    if (!active) {
      persistNow();
      return;
    }
    await loadAndPlay(active, {
      quality: nextQuality,
      startPositionSeconds: state.positionSeconds,
      autoPlay: state.isPlaying,
      scrobbleNowPlaying: false,
      nonce: state.playNonce,
    });
  }, [loadAndPlay, persistNow]);

  const setVolume = useCallback(
    (volume: number) => {
      const clamped = Math.max(0, Math.min(1, volume));
      usePlayerStore.getState().setVolume(clamped);
      audio.setVolume(clamped);
      schedulePersist();
    },
    [audio, schedulePersist],
  );

  const toggleShuffle = useCallback(() => {
    usePlayerStore.getState().toggleShuffle();
    persistNow();
  }, [persistNow]);

  const cycleRepeat = useCallback(() => {
    usePlayerStore.getState().cycleRepeat();
    persistNow();
  }, [persistNow]);

  const enqueueTrack = useCallback(
    (track: Track) => {
      usePlayerStore.getState().enqueueTrack(track);
      persistNow();
    },
    [persistNow],
  );

  const removeFromQueue = useCallback(
    async (index: number) => {
      const wasPlaying = usePlayerStore.getState().isPlaying;
      const { removedActive, nextTrack } = usePlayerStore
        .getState()
        .removeFromQueue(index);
      if (removedActive) {
        if (!nextTrack) {
          await audio.pause();
        } else {
          const latest = usePlayerStore.getState();
          await loadAndPlay(nextTrack, {
            quality: latest.quality,
            autoPlay: wasPlaying,
            scrobbleNowPlaying: wasPlaying,
            nonce: latest.playNonce,
          });
        }
      }
      persistNow();
    },
    [audio, loadAndPlay, persistNow],
  );

  const moveInQueue = useCallback(
    (fromIndex: number, toIndex: number) => {
      usePlayerStore.getState().moveInQueue(fromIndex, toIndex);
      persistNow();
    },
    [persistNow],
  );

  const resetPlayback = useCallback(() => {
    loadGenRef.current += 1;
    restoredForServerRef.current = false;
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    void audio.pause();
    usePlayerStore.getState().resetPlayerState();
  }, [audio]);

  // Restore persisted Queue, active Track, and position WITHOUT auto-playing.
  useEffect(() => {
    if (!serverConfigured) {
      restoredForServerRef.current = false;
      return;
    }
    if (restoredForServerRef.current) {
      return;
    }
    restoredForServerRef.current = true;
    let cancelled = false;

    backend
      .getPlaybackState()
      .then((saved) => {
        if (cancelled) {
          return;
        }
        if (saved) {
          usePlayerStore.getState().applyRestoredState(saved);
          audio.setVolume(
            Number.isFinite(saved.volume)
              ? Math.max(0, Math.min(1, saved.volume))
              : 1,
          );
        } else {
          usePlayerStore.getState().markRestored();
        }
      })
      .catch(() => {
        if (!cancelled) {
          usePlayerStore.getState().markRestored();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [audio, backend, serverConfigured]);

  // Subscribe to AudioPort snapshots (position, duration, play/pause, scrobble trigger).
  useEffect(() => {
    return audio.subscribe((snapshot) => {
      const store = usePlayerStore.getState();
      const active = getActiveTrack(store);
      const isPlaying = snapshot.state === 'playing';

      // Ignore idle snapshots before a restored track has been loaded so we preserve restored position.
      if (store.loadedStreamKey === null && snapshot.state === 'idle') {
        return;
      }

      store.syncFromAudio({
        isPlaying,
        positionSeconds: snapshot.positionSeconds,
        durationSeconds: snapshot.durationSeconds,
        volume: snapshot.volume,
      });

      if (active && isPlaying) {
        const latest = usePlayerStore.getState();
        const duration = latest.durationSeconds || active.duration || 0;
        const threshold = scrobbleThresholdSeconds(duration);
        if (
          threshold !== null &&
          latest.scrobbledPlayNonce !== latest.playNonce &&
          snapshot.positionSeconds >= threshold
        ) {
          latest.markScrobbled(latest.playNonce);
          void backend.scrobbleTrack(active.id, true).catch(() => {
            // Non-fatal scrobble failure.
          });
          void backend.recordPlay(active, Math.round(duration)).catch(() => {
            // Non-fatal local history recording failure.
          });
        }
      }

      schedulePersist();
    });
  }, [audio, backend, schedulePersist]);

  const setSleepTimerMinutes = useCallback((minutes: number) => {
    usePlayerStore.getState().setSleepTimerMinutes(minutes);
    toast.success(`Sleep timer set for ${minutes} min`);
  }, []);

  const setSleepTimerEndOfTrack = useCallback(() => {
    usePlayerStore.getState().setSleepTimerEndOfTrack();
    toast.success('Sleep timer set for end of Track');
  }, []);

  const clearSleepTimer = useCallback(() => {
    usePlayerStore.getState().clearSleepTimer();
    toast.info('Sleep timer turned off');
  }, []);

  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const activeTrackForMedia = usePlayerStore((s) => getActiveTrack(s));
  const isPlayingForMedia = usePlayerStore((s) => s.isPlaying);
  const positionForMedia = usePlayerStore((s) => s.positionSeconds);
  const durationForMedia = usePlayerStore((s) => s.durationSeconds);

  // Duration-based Sleep Timer watcher.
  useEffect(() => {
    if (sleepTimerMode !== 'duration' || sleepTimerEndsAt === null) {
      return;
    }
    const check = () => {
      if (Date.now() >= sleepTimerEndsAt) {
        usePlayerStore.getState().clearSleepTimer();
        void audio.pause();
        usePlayerStore.getState().syncFromAudio({ isPlaying: false });
        persistNow();
        toast.info('Sleep timer finished — playback paused');
      }
    };
    check();
    const id = window.setInterval(check, 1000);
    return () => window.clearInterval(id);
  }, [audio, persistNow, sleepTimerEndsAt, sleepTimerMode]);

  // Desktop OS MediaSession (Windows / Linux hardware media keys & headsets).
  useEffect(() => {
    if (
      isAndroidTauri() ||
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator)
    ) {
      return;
    }
    const ms = navigator.mediaSession;
    if (!activeTrackForMedia) {
      ms.playbackState = 'none';
      return;
    }
    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: activeTrackForMedia.title,
        artist: activeTrackForMedia.artist,
        album: activeTrackForMedia.album,
        artwork: activeTrackForMedia.coverArtUrl
          ? [{ src: activeTrackForMedia.coverArtUrl }]
          : [],
      });
    }
    ms.playbackState = isPlayingForMedia ? 'playing' : 'paused';
    const dur = durationForMedia || activeTrackForMedia.duration || 0;
    if (dur > 0 && typeof ms.setPositionState === 'function') {
      try {
        ms.setPositionState({
          duration: dur,
          playbackRate: isPlayingForMedia ? 1 : 0,
          position: Math.max(0, Math.min(positionForMedia, dur)),
        });
      } catch {
        // Ignore unsupported browser position state errors.
      }
    }
  }, [activeTrackForMedia, durationForMedia, isPlayingForMedia, positionForMedia]);

  useEffect(() => {
    if (
      isAndroidTauri() ||
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator)
    ) {
      return;
    }
    const ms = navigator.mediaSession;
    const safeSet = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null,
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Action unsupported in this environment.
      }
    };
    safeSet('play', () => {
      if (!usePlayerStore.getState().isPlaying) {
        void togglePlayPause();
      }
    });
    safeSet('pause', () => {
      if (usePlayerStore.getState().isPlaying) {
        void togglePlayPause();
      }
    });
    safeSet('previoustrack', () => void previous());
    safeSet('nexttrack', () => void next(true));
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        void seek(details.seekTime);
      }
    });
    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
      safeSet('seekto', null);
    };
  }, [next, previous, seek, togglePlayPause]);

  // Subscribe to AudioPort events (track ended, stream error, Ticket #9 remote commands).
  useEffect(() => {
    if (!audio.subscribeEvents) {
      return;
    }
    return audio.subscribeEvents((event) => {
      if (event.type === 'ended') {
        if (usePlayerStore.getState().sleepTimerMode === 'end-of-track') {
          usePlayerStore.getState().clearSleepTimer();
          void audio.pause();
          usePlayerStore.getState().syncFromAudio({ isPlaying: false });
          persistNow();
          toast.info('Sleep timer finished — playback paused');
          return;
        }
        void next(false);
      } else if (event.type === 'error') {
        usePlayerStore.getState().setStreamError(event.message);
        toast.error(event.message);
      } else if (event.type === 'remote') {
        const cmd = event.command;
        if (cmd.type === 'play') {
          const state = usePlayerStore.getState();
          if (!state.isPlaying) {
            void togglePlayPause();
          }
        } else if (cmd.type === 'pause') {
          const state = usePlayerStore.getState();
          if (state.isPlaying) {
            void togglePlayPause();
          }
        } else if (cmd.type === 'toggle') {
          void togglePlayPause();
        } else if (cmd.type === 'next') {
          void next(true);
        } else if (cmd.type === 'previous') {
          void previous();
        } else if (cmd.type === 'seek') {
          void seek(cmd.positionSeconds);
        }
      }
    });
  }, [audio, next, persistNow, previous, seek, togglePlayPause]);

  // Flush persisted playback state on page unload / hide.
  useEffect(() => {
    const onUnload = () => persistNow();
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('visibilitychange', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('visibilitychange', onUnload);
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
    };
  }, [persistNow]);

  // Zero-latency desktop keyboard shortcuts: Space Play/Pause, ArrowLeft/Right Seek +/-5s.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (isEditableElement(event.target)) {
        return;
      }
      const state = usePlayerStore.getState();
      if (!getActiveTrack(state)) {
        return;
      }
      if (event.code === 'Space' || event.key === ' ') {
        event.preventDefault();
        void togglePlayPause();
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        void seek(state.positionSeconds - SEEK_STEP_SECONDS);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        void seek(state.positionSeconds + SEEK_STEP_SECONDS);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seek, togglePlayPause]);

  return {
    playTracks,
    playTracksShuffled,
    playTrack,
    playNext,
    addToQueue,
    enqueueTrack,
    removeFromQueue,
    moveInQueue,
    jumpToQueueIndex,
    togglePlayPause,
    seek,
    next,
    previous,
    toggleShuffle,
    cycleRepeat,
    toggleQuality,
    setVolume,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    clearSleepTimer,
    resetPlayback,
  };
}
