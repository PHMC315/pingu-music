import type { StreamQuality, Track } from './ports';

export function formatTime(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatCount(count: number | undefined, singular: string): string | null {
  if (count === undefined) {
    return null;
  }
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

export function formatDurationSummary(totalSeconds: number | undefined): string | null {
  if (totalSeconds === undefined || !Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return null;
  }
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  if (hours > 0) {
    return minutes > 0 ? `${hours} hr ${minutes} min` : `${hours} hr`;
  }
  if (minutes > 0) {
    return `${minutes} min`;
  }
  return `${rounded} sec`;
}

export function formatAudioQuality(track: Track | undefined): string | null {
  if (!track) {
    return null;
  }
  const codec = track.suffix?.trim().toUpperCase();
  if (track.bitDepth && track.samplingRate) {
    const khz = Number((track.samplingRate / 1000).toFixed(1));
    const detail = `${track.bitDepth}-bit / ${khz} kHz`;
    return codec ? `${codec} · ${detail}` : detail;
  }
  if (track.bitRate) {
    const detail = `${track.bitRate} kbps`;
    return codec ? `${codec} · ${detail}` : detail;
  }
  return codec || null;
}

export function formatStreamQuality(
  track: Track | undefined,
  quality: StreamQuality,
): string | null {
  if (!track) {
    return null;
  }
  if (quality === 'transcoded') {
    return formatAudioQuality({
      ...track,
      suffix: 'opus',
      bitRate: 192,
      bitDepth: undefined,
      samplingRate: undefined,
    });
  }
  return formatAudioQuality(track);
}
