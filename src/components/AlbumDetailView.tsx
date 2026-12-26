import { AlertCircle, ArrowLeft, Disc3, Play, RefreshCw } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import {
  formatAudioQuality,
  formatCount,
  formatDurationSummary,
} from '../lib/format';
import type { AlbumDetail, Track } from '../lib/ports';
import { useBackendBridge } from '../providers/usePorts';
import { CoverArt } from './CoverArt';
import { TrackList } from './TrackList';
import { Button } from './ui/button';

export interface AlbumDetailViewProps {
  albumId: string;
  initialTitle: string;
  onBack: () => void;
  onSelectArtist: (artist: { id: string; name: string }) => void;
  onPlayAlbum?: (detail: AlbumDetail, startIndex?: number) => void;
  headerActions?: (detail: AlbumDetail) => ReactNode;
  renderTrackActions?: (track: Track) => ReactNode;
  renderMobileTrackMenu?: (track: Track, index: number) => ReactNode;
}

export function AlbumDetailView({
  albumId,
  initialTitle,
  onBack,
  onSelectArtist,
  onPlayAlbum,
  headerActions,
  renderTrackActions,
  renderMobileTrackMenu,
}: AlbumDetailViewProps) {
  const backend = useBackendBridge();
  const [reloadToken, setReloadToken] = useState(0);
  const requestKey = `${albumId}:${reloadToken}`;
  const [result, setResult] = useState<{
    key: string;
    detail: AlbumDetail | null;
    error: string | null;
  }>({ key: '', detail: null, error: null });

  const loading = result.key !== requestKey;
  const detail = loading ? null : result.detail;
  const error = loading ? null : result.error;

  useEffect(() => {
    let cancelled = false;

    backend
      .getAlbumDetail(albumId)
      .then((data) => {
        if (!cancelled) {
          setResult({ key: requestKey, detail: data, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setResult({
            key: requestKey,
            detail: null,
            error:
              err instanceof Error ? err.message : 'Unable to load Album',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [backend, albumId, requestKey]);

  const qualityLabel = formatAudioQuality(detail?.tracks[0]);
  const album = detail?.album;
  const tracks = detail?.tracks ?? [];
  const totalDuration =
    album?.duration ??
    tracks.reduce((sum, track) => sum + (track.duration ?? 0), 0);
  const trackCountLabel = formatCount(
    album?.trackCount ?? tracks.length,
    'Track',
  );
  const durationLabel = formatDurationSummary(totalDuration);

  return (
    <section className="space-y-6">
      <div className="md:hidden">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to previous view"
          className="inline-flex min-h-12 min-w-12 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-secondary hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-accent"
        >
          <ArrowLeft className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          <span>Back</span>
        </button>
      </div>

      {loading && (
        <div className="space-y-6" aria-label={`Loading ${initialTitle}`}>
          <div className="flex flex-col gap-5 rounded-2xl border border-subtle bg-surface p-5 sm:flex-row sm:items-end sm:p-6">
            <div className="h-44 w-44 shrink-0 rounded-xl bg-hover sm:h-52 sm:w-52" />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="h-3 w-16 rounded bg-hover" />
              <div className="h-9 w-64 max-w-full rounded bg-hover" />
              <div className="h-4 w-48 max-w-full rounded bg-hover" />
              <div className="h-11 w-28 rounded-lg bg-hover" />
            </div>
          </div>
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-12 rounded-lg bg-elevated" />
            ))}
          </div>
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="flex flex-col items-start gap-4 rounded-2xl border border-subtle bg-surface p-6"
        >
          <div className="flex items-center gap-3">
            <AlertCircle
              className="h-5 w-5 shrink-0 text-status-error"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div>
              <h1 className="text-[18px] font-semibold text-primary">
                Unable to load {initialTitle}
              </h1>
              <p className="text-sm text-secondary">{error}</p>
            </div>
          </div>
          <Button
            variant="primary"
            onClick={() => setReloadToken((n) => n + 1)}
            className="min-h-12 md:min-h-10"
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}

      {!loading && !error && detail && album && (
        <>
          <header
            data-testid="album-detail-header"
            className="relative overflow-hidden rounded-2xl border border-subtle bg-surface"
          >
            {/* Ambient blurred cover artwork behind high-contrast dark scrim */}
            {album.coverArtUrl && (
              <div
                data-testid="album-ambient-backdrop"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden"
              >
                <img
                  src={album.coverArtUrl}
                  alt=""
                  className="h-full w-full scale-125 object-cover opacity-55 blur-3xl"
                />
              </div>
            )}
            <div
              data-testid="album-scrim"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(180deg, rgba(14, 14, 16, 0.72) 0%, rgba(14, 14, 16, 0.86) 65%, rgba(14, 14, 16, 0.96) 100%)',
              }}
            />

            <div className="relative z-10 flex flex-col gap-5 p-5 sm:flex-row sm:items-end sm:gap-6 sm:p-6">
              <CoverArt
                src={album.coverArtUrl}
                alt={`${album.name} cover`}
                kind="album"
                className="h-44 w-44 rounded-xl shadow-2xl sm:h-52 sm:w-52"
              />

              <div className="min-w-0 flex-1 space-y-3">
                <p className="text-xs font-semibold tracking-wider text-secondary uppercase">
                  Album
                </p>
                <h1 className="text-[22px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[36px] md:font-extrabold">
                  {album.name}
                </h1>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-secondary md:text-sm">
                  {album.artistId ? (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectArtist({
                          id: album.artistId!,
                          name: album.artist,
                        })
                      }
                      className="cursor-pointer font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      {album.artist}
                    </button>
                  ) : (
                    <span className="font-medium text-primary">
                      {album.artist}
                    </span>
                  )}

                  {album.year && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{album.year}</span>
                    </>
                  )}
                  {album.genre && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{album.genre}</span>
                    </>
                  )}
                  {trackCountLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{trackCountLabel}</span>
                    </>
                  )}
                  {durationLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{durationLabel}</span>
                    </>
                  )}
                </div>

                {qualityLabel && (
                  <div>
                    <span className="inline-flex items-center rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold tracking-wide text-accent tabular-nums">
                      {qualityLabel}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    variant="primary"
                    disabled={tracks.length === 0}
                    onClick={() => onPlayAlbum?.(detail, 0)}
                    aria-label="Play Album"
                    className="min-h-12 px-6 md:min-h-11"
                  >
                    <Play
                      className="h-4 w-4 fill-current"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    Play
                  </Button>
                  {headerActions?.(detail)}
                </div>
              </div>
            </div>
          </header>

          {tracks.length === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-subtle bg-surface p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-elevated text-muted">
                <Disc3 className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <p className="text-sm text-secondary">
                No Tracks in this Album.
              </p>
            </div>
          ) : (
            <TrackList
              tracks={tracks}
              ariaLabel="Album Tracks"
              useTrackNumber
              albumArtist={album.artist}
              onPlayTrack={(_, index) => onPlayAlbum?.(detail, index)}
              onSelectArtist={onSelectArtist}
              renderTrackActions={renderTrackActions}
              renderMobileTrackMenu={renderMobileTrackMenu}
            />
          )}
        </>
      )}
    </section>
  );
}
