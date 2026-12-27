import { create } from 'zustand';
import type {
  PersistedPlaybackState,
  RepeatMode,
  StreamQuality,
  Track,
} from '../lib/ports';

export type SleepTimerMode = 'off' | 'duration' | 'end-of-track';

export interface PlayerState {
  queue: Track[];
  originalQueue: Track[] | null;
  currentIndex: number | null;
  playHistory: number[];
  quality: StreamQuality;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  isPlaying: boolean;
  positionSeconds: number;
  durationSeconds: number;
  loadingStream: boolean;
  streamError: string | null;
  queueOpen: boolean;
  nowPlayingOpen: boolean;
  sleepTimerMode: SleepTimerMode;
  sleepTimerEndsAt: number | null;
  hasRestored: boolean;
  loadedStreamKey: string | null;
  playNonce: number;
  scrobbledPlayNonce: number | null;
  setQueueAndIndex: (queue: Track[], startIndex: number) => void;
  enqueueTrack: (track: Track) => void;
  playNext: (tracks: Track[]) => void;
  appendToQueue: (tracks: Track[]) => void;
  setSleepTimerMinutes: (minutes: number) => void;
  setSleepTimerEndOfTrack: () => void;
  clearSleepTimer: () => void;
  removeFromQueue: (index: number) => {
    removedActive: boolean;
    nextTrack: Track | null;
  };
  moveInQueue: (fromIndex: number, toIndex: number) => void;
  jumpToQueueIndex: (index: number, options?: { recordHistory?: boolean }) => void;
  popPlayHistory: () => number | null;
  setShuffle: (shuffle: boolean) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setQuality: (quality: StreamQuality) => void;
  setVolume: (volume: number) => void;
  setQueueOpen: (open: boolean) => void;
  setNowPlayingOpen: (open: boolean) => void;
  setLoadingStream: (loading: boolean) => void;
  setStreamError: (error: string | null) => void;
  setLoadedStreamKey: (key: string | null) => void;
  markScrobbled: (nonce: number) => void;
  syncFromAudio: (patch: {
    isPlaying?: boolean;
    positionSeconds?: number;
    durationSeconds?: number;
    volume?: number;
  }) => void;
  applyRestoredState: (state: PersistedPlaybackState) => void;
  markRestored: () => void;
  resetPlayerState: () => void;
}

const REPEAT_ORDER: RepeatMode[] = ['off', 'all', 'one'];
const MAX_PLAY_HISTORY = 100;

export const INITIAL_PLAYER_STATE = {
  queue: [] as Track[],
  originalQueue: null as Track[] | null,
  currentIndex: null as number | null,
  playHistory: [] as number[],
  quality: 'original' as StreamQuality,
  shuffle: false,
  repeat: 'off' as RepeatMode,
  volume: 1,
  isPlaying: false,
  positionSeconds: 0,
  durationSeconds: 0,
  loadingStream: false,
  streamError: null as string | null,
  queueOpen: false,
  nowPlayingOpen: false,
  sleepTimerMode: 'off' as SleepTimerMode,
  sleepTimerEndsAt: null as number | null,
  hasRestored: false,
  loadedStreamKey: null as string | null,
  playNonce: 0,
  scrobbledPlayNonce: null as number | null,
};

export function getActiveTrack(
  state: Pick<PlayerState, 'queue' | 'currentIndex'>,
): Track | null {
  if (
    state.currentIndex === null ||
    state.currentIndex < 0 ||
    state.currentIndex >= state.queue.length
  ) {
    return null;
  }
  return state.queue[state.currentIndex] ?? null;
}

export function shuffleArray<T>(items: T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function buildShuffledQueue(
  tracks: Track[],
  activeIndex: number,
  rng: () => number = Math.random,
): Track[] {
  if (tracks.length <= 1) {
    return [...tracks];
  }
  const safeIndex = Math.max(0, Math.min(activeIndex, tracks.length - 1));
  const active = tracks[safeIndex];
  const rest = tracks.filter((_, i) => i !== safeIndex);
  return active ? [active, ...shuffleArray(rest, rng)] : shuffleArray(rest, rng);
}

export function getNextQueueIndex(
  state: Pick<PlayerState, 'queue' | 'currentIndex' | 'shuffle' | 'repeat'>,
  options: { manual: boolean },
): number | null {
  const len = state.queue.length;
  if (len === 0) {
    return null;
  }
  const current = state.currentIndex ?? 0;
  if (!options.manual && state.repeat === 'one') {
    return current;
  }
  if (current + 1 < len) {
    return current + 1;
  }
  if (state.repeat === 'all') {
    return 0;
  }
  return null;
}

export function getPreviousQueueIndex(
  state: Pick<PlayerState, 'queue' | 'currentIndex' | 'repeat'>,
): number | null {
  const len = state.queue.length;
  if (len === 0) {
    return null;
  }
  const current = state.currentIndex ?? 0;
  if (current > 0) {
    return current - 1;
  }
  if (state.repeat === 'all') {
    return len - 1;
  }
  return 0;
}

export function scrobbleThresholdSeconds(durationSeconds: number): number | null {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return null;
  }
  return Math.min(durationSeconds / 2, 240);
}

export function toPersistedPlaybackState(
  state: Pick<
    PlayerState,
    | 'queue'
    | 'currentIndex'
    | 'positionSeconds'
    | 'quality'
    | 'shuffle'
    | 'repeat'
    | 'volume'
  >,
): PersistedPlaybackState {
  return {
    queue: state.queue,
    currentIndex: state.currentIndex,
    positionSeconds: Math.max(0, state.positionSeconds),
    quality: state.quality,
    shuffle: state.shuffle,
    repeat: state.repeat,
    volume: Math.max(0, Math.min(1, state.volume)),
  };
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
  ...INITIAL_PLAYER_STATE,
  setQueueAndIndex: (queue, startIndex) =>
    set((state) => {
      if (queue.length === 0) {
        return {
          queue: [],
          originalQueue: null,
          currentIndex: null,
          playHistory: [],
          positionSeconds: 0,
          durationSeconds: 0,
          isPlaying: false,
          streamError: null,
          loadedStreamKey: null,
        };
      }
      const safeIndex = Math.max(0, Math.min(startIndex, queue.length - 1));
      const track = queue[safeIndex];
      const useShuffle = state.shuffle && queue.length > 1;
      return {
        queue: useShuffle ? buildShuffledQueue(queue, safeIndex) : queue,
        originalQueue: useShuffle ? queue : null,
        currentIndex: useShuffle ? 0 : safeIndex,
        playHistory: [],
        positionSeconds: 0,
        durationSeconds: track?.duration ?? 0,
        streamError: null,
        loadedStreamKey: null,
        playNonce: state.playNonce + 1,
        scrobbledPlayNonce: null,
      };
    }),
  enqueueTrack: (track) =>
    set((state) => ({
      queue: [...state.queue, track],
      originalQueue: state.originalQueue ? [...state.originalQueue, track] : null,
      currentIndex: state.currentIndex === null ? 0 : state.currentIndex,
      durationSeconds:
        state.currentIndex === null ? (track.duration ?? 0) : state.durationSeconds,
    })),
  playNext: (tracks) =>
    set((state) => {
      if (tracks.length === 0) return state;
      if (state.queue.length === 0 || state.currentIndex === null) {
        return {
          queue: [...tracks],
          originalQueue: state.shuffle ? [...tracks] : null,
          currentIndex: 0,
          playHistory: [],
          durationSeconds: tracks[0]?.duration ?? 0,
        };
      }
      const insertAt = state.currentIndex + 1;
      const nextQueue = [
        ...state.queue.slice(0, insertAt),
        ...tracks,
        ...state.queue.slice(insertAt),
      ];
      let nextOriginalQueue = state.originalQueue;
      if (state.originalQueue) {
        const active = state.queue[state.currentIndex];
        const origActiveIdx = active
          ? state.originalQueue.findIndex((t) => t.id === active.id)
          : -1;
        if (origActiveIdx >= 0) {
          const origInsertAt = origActiveIdx + 1;
          nextOriginalQueue = [
            ...state.originalQueue.slice(0, origInsertAt),
            ...tracks,
            ...state.originalQueue.slice(origInsertAt),
          ];
        } else {
          nextOriginalQueue = [...state.originalQueue, ...tracks];
        }
      }
      const nextHistory = state.playHistory.map((idx) =>
        idx >= insertAt ? idx + tracks.length : idx,
      );
      return {
        queue: nextQueue,
        originalQueue: nextOriginalQueue,
        playHistory: nextHistory,
      };
    }),
  appendToQueue: (tracks) =>
    set((state) => {
      if (tracks.length === 0) return state;
      const nextQueue = [...state.queue, ...tracks];
      return {
        queue: nextQueue,
        originalQueue: state.originalQueue
          ? [...state.originalQueue, ...tracks]
          : null,
        currentIndex: state.currentIndex === null ? 0 : state.currentIndex,
        durationSeconds:
          state.currentIndex === null
            ? (tracks[0]?.duration ?? 0)
            : state.durationSeconds,
      };
    }),
  setSleepTimerMinutes: (minutes) =>
    set({
      sleepTimerMode: 'duration',
      sleepTimerEndsAt: Date.now() + Math.max(1, minutes) * 60_000,
    }),
  setSleepTimerEndOfTrack: () =>
    set({
      sleepTimerMode: 'end-of-track',
      sleepTimerEndsAt: null,
    }),
  clearSleepTimer: () =>
    set({
      sleepTimerMode: 'off',
      sleepTimerEndsAt: null,
    }),
  removeFromQueue: (index) => {
    const state = get();
    if (index < 0 || index >= state.queue.length) {
      return { removedActive: false, nextTrack: getActiveTrack(state) };
    }
    const removedTrack = state.queue[index];
    const nextQueue = state.queue.filter((_, i) => i !== index);
    if (nextQueue.length === 0) {
      set({
        queue: [],
        originalQueue: null,
        currentIndex: null,
        playHistory: [],
        isPlaying: false,
        positionSeconds: 0,
        durationSeconds: 0,
        loadedStreamKey: null,
        streamError: null,
        queueOpen: false,
        nowPlayingOpen: false,
      });
      return { removedActive: state.currentIndex === index, nextTrack: null };
    }
    let nextOriginalQueue = state.originalQueue;
    if (state.originalQueue && removedTrack) {
      const origIdx = state.originalQueue.findIndex((t) => t.id === removedTrack.id);
      if (origIdx >= 0) {
        nextOriginalQueue = state.originalQueue.filter((_, i) => i !== origIdx);
      }
    }
    const nextHistory = state.playHistory
      .filter((i) => i !== index)
      .map((i) => (i > index ? i - 1 : i));
    const current = state.currentIndex ?? 0;
    if (index === current) {
      const nextIndex = Math.min(index, nextQueue.length - 1);
      const nextTrack = nextQueue[nextIndex] ?? null;
      set({
        queue: nextQueue,
        originalQueue: nextOriginalQueue,
        currentIndex: nextIndex,
        playHistory: nextHistory,
        positionSeconds: 0,
        durationSeconds: nextTrack?.duration ?? 0,
        loadedStreamKey: null,
        playNonce: state.playNonce + 1,
        scrobbledPlayNonce: null,
      });
      return { removedActive: true, nextTrack };
    }
    const nextIndex = index < current ? current - 1 : current;
    set({
      queue: nextQueue,
      originalQueue: nextOriginalQueue,
      currentIndex: nextIndex,
      playHistory: nextHistory,
    });
    return { removedActive: false, nextTrack: nextQueue[nextIndex] ?? null };
  },
  moveInQueue: (fromIndex, toIndex) =>
    set((state) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.queue.length ||
        toIndex >= state.queue.length
      ) {
        return state;
      }
      const nextQueue = [...state.queue];
      const [moved] = nextQueue.splice(fromIndex, 1);
      if (!moved) {
        return state;
      }
      nextQueue.splice(toIndex, 0, moved);

      const remapIndex = (idx: number): number => {
        if (idx === fromIndex) {
          return toIndex;
        }
        if (fromIndex < idx && toIndex >= idx) {
          return idx - 1;
        }
        if (fromIndex > idx && toIndex <= idx) {
          return idx + 1;
        }
        return idx;
      };
      const nextIndex =
        state.currentIndex !== null ? remapIndex(state.currentIndex) : null;
      const nextHistory = state.playHistory.map(remapIndex);
      return { queue: nextQueue, currentIndex: nextIndex, playHistory: nextHistory };
    }),
  jumpToQueueIndex: (index, options) =>
    set((state) => {
      if (index < 0 || index >= state.queue.length) {
        return state;
      }
      const track = state.queue[index];
      const nextHistory =
        options?.recordHistory &&
        state.currentIndex !== null &&
        state.currentIndex !== index
          ? [...state.playHistory, state.currentIndex].slice(-MAX_PLAY_HISTORY)
          : state.playHistory;
      return {
        currentIndex: index,
        playHistory: nextHistory,
        positionSeconds: 0,
        durationSeconds: track?.duration ?? 0,
        streamError: null,
        loadedStreamKey: null,
        playNonce: state.playNonce + 1,
        scrobbledPlayNonce: null,
      };
    }),
  popPlayHistory: () => {
    const history = get().playHistory;
    if (history.length === 0) {
      return null;
    }
    const last = history[history.length - 1] ?? null;
    set({ playHistory: history.slice(0, -1) });
    return last;
  },
  setShuffle: (shuffle) =>
    set((state) => {
      if (state.shuffle === shuffle) {
        return state;
      }
      if (shuffle) {
        if (state.queue.length <= 1 || state.currentIndex === null) {
          return { shuffle: true, originalQueue: null };
        }
        return {
          shuffle: true,
          originalQueue: state.queue,
          queue: buildShuffledQueue(state.queue, state.currentIndex),
          currentIndex: 0,
          playHistory: [],
        };
      }
      if (state.originalQueue && state.originalQueue.length > 0) {
        const active = getActiveTrack(state);
        const foundIdx = active
          ? state.originalQueue.findIndex((t) => t.id === active.id)
          : -1;
        return {
          shuffle: false,
          queue: state.originalQueue,
          currentIndex: foundIdx >= 0 ? foundIdx : 0,
          originalQueue: null,
          playHistory: [],
        };
      }
      return { shuffle: false, originalQueue: null };
    }),
  toggleShuffle: () => get().setShuffle(!get().shuffle),
  cycleRepeat: () =>
    set((state) => {
      const idx = REPEAT_ORDER.indexOf(state.repeat);
      return { repeat: REPEAT_ORDER[(idx + 1) % REPEAT_ORDER.length] };
    }),
  setQuality: (quality) => set({ quality }),
  setVolume: (volume) =>
    set({ volume: Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1)) }),
  setQueueOpen: (queueOpen) => set({ queueOpen }),
  setNowPlayingOpen: (nowPlayingOpen) => set({ nowPlayingOpen }),
  setLoadingStream: (loadingStream) => set({ loadingStream }),
  setStreamError: (streamError) => set({ streamError }),
  setLoadedStreamKey: (loadedStreamKey) => set({ loadedStreamKey }),
  markScrobbled: (scrobbledPlayNonce) => set({ scrobbledPlayNonce }),
  syncFromAudio: (patch) =>
    set((state) => {
      const next: Partial<PlayerState> = {};
      if (patch.isPlaying !== undefined) {
        next.isPlaying = patch.isPlaying;
      }
      if (patch.positionSeconds !== undefined) {
        next.positionSeconds = patch.positionSeconds;
      }
      if (patch.durationSeconds !== undefined && patch.durationSeconds > 0) {
        next.durationSeconds = patch.durationSeconds;
      } else if (state.durationSeconds === 0) {
        const active = getActiveTrack(state);
        if (active?.duration) {
          next.durationSeconds = active.duration;
        }
      }
      if (patch.volume !== undefined) {
        next.volume = patch.volume;
      }
      return next;
    }),
  applyRestoredState: (saved) =>
    set(() => {
      const safeQueue = Array.isArray(saved.queue) ? saved.queue : [];
      const hasTrack =
        safeQueue.length > 0 &&
        saved.currentIndex !== null &&
        saved.currentIndex >= 0 &&
        saved.currentIndex < safeQueue.length;
      const safeIndex = hasTrack ? saved.currentIndex : safeQueue.length > 0 ? 0 : null;
      const activeTrack = safeIndex !== null ? safeQueue[safeIndex] : null;
      const safePos =
        hasTrack && Number.isFinite(saved.positionSeconds) && saved.positionSeconds > 0
          ? saved.positionSeconds
          : 0;
      const safeVolume = Number.isFinite(saved.volume)
        ? Math.max(0, Math.min(1, saved.volume))
        : 1;

      return {
        queue: safeQueue,
        originalQueue: null,
        currentIndex: safeIndex,
        playHistory: [],
        positionSeconds: safePos,
        durationSeconds: activeTrack?.duration ?? 0,
        quality: saved.quality === 'transcoded' ? 'transcoded' : 'original',
        shuffle: Boolean(saved.shuffle),
        repeat:
          saved.repeat === 'all' || saved.repeat === 'one' ? saved.repeat : 'off',
        volume: safeVolume,
        isPlaying: false,
        loadedStreamKey: null,
        hasRestored: true,
        streamError: null,
      };
    }),
  markRestored: () => set({ hasRestored: true }),
  resetPlayerState: () => set({ ...INITIAL_PLAYER_STATE }),
}));
