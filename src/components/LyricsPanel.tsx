import { useEffect, useMemo, useState } from 'react';
import type { TrackLyrics } from '../lib/ports';
import { cn } from '../lib/utils';
import { useBackendBridge } from '../providers/usePorts';

export interface LyricsPanelProps {
  trackId: string;
  positionSeconds: number;
  onSeek: (positionSeconds: number) => void;
  className?: string;
}

type FetchState =
  | { key: string; status: 'loading' }
  | { key: string; status: 'ready'; lyrics: TrackLyrics | null }
  | { key: string; status: 'error'; error: string };

export function LyricsPanel({
  trackId,
  positionSeconds,
  onSeek,
  className,
}: LyricsPanelProps) {
  const backend = useBackendBridge();
  const [fetchState, setFetchState] = useState<FetchState>({
    key: trackId,
    status: 'loading',
  });

  useEffect(() => {
    let cancelled = false;
    backend
      .getTrackLyrics(trackId)
      .then((lyrics) => {
        if (!cancelled) {
          setFetchState({ key: trackId, status: 'ready', lyrics });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFetchState({
            key: trackId,
            status: 'error',
            error:
              err instanceof Error ? err.message : 'Unable to load lyrics',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [backend, trackId]);

  const lyrics =
    fetchState.key === trackId && fetchState.status === 'ready'
      ? fetchState.lyrics
      : null;

  const activeLineIndex = useMemo(() => {
    if (!lyrics?.synced) return -1;
    const positionMs = positionSeconds * 1000;
    let active = -1;
    for (let i = 0; i < lyrics.lines.length; i += 1) {
      const start = lyrics.lines[i].startMs;
      if (typeof start === 'number' && start <= positionMs) {
        active = i;
      }
    }
    return active;
  }, [lyrics, positionSeconds]);

  if (fetchState.key !== trackId || fetchState.status === 'loading') {
    return (
      <div
        className={cn(
          'flex min-h-40 items-center justify-center text-sm text-secondary',
          className,
        )}
      >
        Loading lyrics…
      </div>
    );
  }

  if (fetchState.status === 'error') {
    return (
      <div
        className={cn(
          'flex min-h-40 items-center justify-center text-sm text-status-error',
          className,
        )}
      >
        {fetchState.error}
      </div>
    );
  }

  if (!lyrics || lyrics.lines.length === 0) {
    return (
      <div
        className={cn(
          'flex min-h-40 items-center justify-center text-sm text-secondary',
          className,
        )}
      >
        No lyrics available
      </div>
    );
  }

  return (
    <div
      data-testid="lyrics-panel"
      className={cn('space-y-2 overflow-y-auto px-2 py-4', className)}
    >
      {lyrics.lines.map((line, index) => {
        const isActive = index === activeLineIndex;
        const canSeek = lyrics.synced && typeof line.startMs === 'number';
        const text = line.value.trim() || '♪';
        if (canSeek) {
          return (
            <button
              key={`${index}-${line.startMs}`}
              type="button"
              aria-current={isActive ? 'true' : undefined}
              onClick={() => onSeek((line.startMs ?? 0) / 1000)}
              className={cn(
                'block w-full cursor-pointer rounded-lg px-3 py-2 text-left text-base leading-snug transition-transform duration-[120ms] ease-out active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-accent sm:text-lg',
                isActive
                  ? 'font-semibold text-accent'
                  : 'text-secondary hover:bg-hover/50 hover:text-primary',
              )}
            >
              {text}
            </button>
          );
        }
        return (
          <p
            key={index}
            className="px-3 py-1.5 text-base leading-relaxed text-primary/90"
          >
            {text}
          </p>
        );
      })}
    </div>
  );
}
