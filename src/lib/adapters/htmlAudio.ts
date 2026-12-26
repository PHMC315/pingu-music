import type { AudioEvent, AudioLoadOptions, AudioPort, AudioSnapshot } from '../ports';

export function createHtmlAudioPort(): AudioPort {
  const audio = new Audio();
  audio.preload = 'metadata';
  const listeners = new Set<(snapshot: AudioSnapshot) => void>();
  const eventListeners = new Set<(event: AudioEvent) => void>();
  let pendingStartSeconds: number | null = null;

  const getSnapshot = (): AudioSnapshot => ({
    state: !audio.src ? 'idle' : audio.paused ? 'paused' : 'playing',
    streamUrl: audio.src || null,
    positionSeconds: audio.currentTime || 0,
    durationSeconds: Number.isFinite(audio.duration) ? audio.duration : 0,
    volume: audio.volume,
  });

  const emit = () => {
    const snap = getSnapshot();
    for (const listener of listeners) {
      listener(snap);
    }
  };

  const emitEvent = (event: AudioEvent) => {
    for (const listener of eventListeners) {
      listener(event);
    }
  };

  audio.addEventListener('loadedmetadata', () => {
    if (pendingStartSeconds !== null && pendingStartSeconds > 0) {
      const target = Number.isFinite(audio.duration)
        ? Math.min(pendingStartSeconds, audio.duration)
        : pendingStartSeconds;
      audio.currentTime = Math.max(0, target);
      pendingStartSeconds = null;
    }
    emit();
  });

  audio.addEventListener('ended', () => {
    emit();
    emitEvent({ type: 'ended' });
  });

  audio.addEventListener('error', () => {
    emit();
    emitEvent({ type: 'error', message: 'Unable to play Stream from Server' });
  });

  for (const event of ['play', 'pause', 'timeupdate', 'volumechange']) {
    audio.addEventListener(event, emit);
  }

  return {
    getSnapshot,
    async load(streamUrl: string, options?: AudioLoadOptions) {
      pendingStartSeconds =
        options?.startPositionSeconds && options.startPositionSeconds > 0
          ? options.startPositionSeconds
          : null;
      audio.src = streamUrl;
      audio.load();
      emit();
    },
    async play() {
      await audio.play();
    },
    async pause() {
      audio.pause();
    },
    async seek(positionSeconds) {
      pendingStartSeconds = null;
      audio.currentTime = Math.max(0, positionSeconds);
      emit();
    },
    setVolume(volume) {
      audio.volume = Math.max(0, Math.min(1, volume));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeEvents(listener) {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },
  };
}
