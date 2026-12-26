import type { AudioPort, AudioSnapshot } from '../ports';

export function createHtmlAudioPort(): AudioPort {
  const audio = new Audio();
  audio.preload = 'metadata';
  const listeners = new Set<(snapshot: AudioSnapshot) => void>();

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

  for (const event of ['play', 'pause', 'ended', 'timeupdate', 'loadedmetadata', 'volumechange']) {
    audio.addEventListener(event, emit);
  }

  return {
    getSnapshot,
    async load(streamUrl) {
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
  };
}
