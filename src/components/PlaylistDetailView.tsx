import {
  AlertCircle,
  ArrowLeft,
  ListMusic,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { formatCount, formatDurationSummary } from '../lib/format';
import type { Playlist, PlaylistDetail, Track } from '../lib/ports';
import { useBackendBridge } from '../providers/usePorts';
import { CoverArt } from './CoverArt';
import { TrackList } from './TrackList';
import { Button } from './ui/button';

export interface PlaylistDetailViewProps {
  playlistId: string;
  initialName: string;
  onBack: () => void;
  onSelectArtist: (artist: { id: string; name: string }) => void;
  onSelectAlbum: (album: { id: string; name: string }) => void;
  onPlayPlaylist?: (detail: PlaylistDetail, startIndex?: number) => void;
  onPlaylistsSynced?: (playlists: Playlist[]) => void;
  canRemoveTracks?: boolean;
  headerActions?: (detail: PlaylistDetail) => ReactNode;
  renderTrackActions?: (track: Track, index: number) => ReactNode;
}

export function PlaylistDetailView({
  playlistId,
  initialName,
  onBack,
  onSelectArtist,
  onSelectAlbum,
  onPlayPlaylist,
  onPlaylistsSynced,
  canRemoveTracks = false,
  headerActions,
  renderTrackActions,
}: PlaylistDetailViewProps) {
  const backend = useBackendBridge();
  const [reloadToken, setReloadToken] = useState(0);
  const requestKey = `${playlistId}:${reloadToken}`;
  const [result, setResult] = useState<{
    key: string;
    detail: PlaylistDetail | null;
    error: string | null;
  }>({ key: '', detail: null, error: null });

  const loading = result.key !== requestKey;
  const detail = loading ? null : result.detail;
  const error = loading ? null : result.error;

  useEffect(() => {
    let cancelled = false;

    backend
      .getPlaylistDetail(playlistId)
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
              err instanceof Error ? err.message : 'Unable to load Playlist',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [backend, playlistId, requestKey]);

  const playlist = detail?.playlist;
  const tracks = detail?.tracks ?? [];
  const totalDuration =
    playlist?.duration ??
    tracks.reduce((sum, track) => sum + (track.duration ?? 0), 0);
  const trackCountLabel = formatCount(
    playlist?.trackCount ?? tracks.length,
    'Track',
  );
  const durationLabel = formatDurationSummary(totalDuration);

  const handleRemoveTrack = async (track: Track, index: number) => {
    if (!detail) {
      return;
    }
    const previousDetail = detail;
    const nextTracks = detail.tracks.filter((_, idx) => idx !== index);
    const nextDuration = Math.max(
      0,
      (detail.playlist.duration ??
        detail.tracks.reduce((sum, item) => sum + (item.duration ?? 0), 0)) -
        (track.duration ?? 0),
    );
    setResult({
      key: requestKey,
      detail: {
        playlist: {
          ...detail.playlist,
          trackCount: nextTracks.length,
          duration: nextDuration,
        },
        tracks: nextTracks,
      },
      error: null,
    });

    try {
      const playlists = await backend.removeTrackFromPlaylist(
        playlistId,
        index,
      );
      onPlaylistsSynced?.(playlists);
    } catch (err) {
      setResult((prev) =>
        prev.key === requestKey
          ? { key: requestKey, detail: previousDetail, error: null }
          : prev,
      );
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to remove Track from Playlist';
      toast.error(message);
    }
  };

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
        <div className="space-y-6" aria-label={`Loading ${initialName}`}>
          <div className="flex flex-col gap-5 rounded-2xl border border-subtle bg-surface p-5 sm:flex-row sm:items-end sm:p-6">
            <div className="h-40 w-40 shrink-0 rounded-xl bg-hover sm:h-48 sm:w-48" />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="h-3 w-16 rounded bg-hover" />
              <div className="h-9 w-56 max-w-full rounded bg-hover" />
              <div className="h-4 w-32 rounded bg-hover" />
            </div>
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
                Unable to load {initialName}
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

      {!loading && !error && detail && playlist && (
        <>
          <header className="flex flex-col gap-5 rounded-2xl border border-subtle bg-surface p-5 sm:flex-row sm:items-end sm:gap-6 sm:p-6">
            <CoverArt
              src={playlist.coverArtUrl}
              alt={playlist.name}
              kind="playlist"
              className="h-40 w-40 rounded-xl sm:h-48 sm:w-48"
            />

            <div className="min-w-0 flex-1 space-y-3">
              <p className="text-xs font-semibold tracking-wider text-secondary uppercase">
                Playlist
              </p>
              <h1 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[36px] md:font-extrabold">
                {playlist.name}
              </h1>

              {playlist.comment && (
                <p className="max-w-2xl text-sm text-secondary">
                  {playlist.comment}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-secondary tabular-nums md:text-sm">
                {trackCountLabel && <span>{trackCountLabel}</span>}
                {trackCountLabel && durationLabel && (
                  <span aria-hidden="true">·</span>
                )}
                {durationLabel && <span>{durationLabel}</span>}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  variant="primary"
                  disabled={tracks.length === 0}
                  onClick={() => onPlayPlaylist?.(detail, 0)}
                  aria-label="Play Playlist"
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
          </header>

          {tracks.length === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-subtle bg-surface p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-elevated text-muted">
                <ListMusic
                  className="h-6 w-6"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </div>
              <div className="space-y-1">
                <h2 className="text-[18px] font-semibold text-primary">
                  This Playlist is empty.
                </h2>
                <p className="text-sm text-secondary">
                  Add Tracks from your library to build this Playlist on your
                  Server.
                </p>
              </div>
            </div>
          ) : (
            <TrackList
              tracks={tracks}
              ariaLabel="Playlist Tracks"
              showCoverArt
              showAlbum
              onPlayTrack={(_, index) => onPlayPlaylist?.(detail, index)}
              onSelectArtist={onSelectArtist}
              onSelectAlbum={onSelectAlbum}
              renderTrackActions={
                canRemoveTracks || renderTrackActions
                  ? (track, index) => (
                      <>
                        {renderTrackActions?.(track, index)}
                        {canRemoveTracks && (
                          <button
                            type="button"
                            aria-label={`Remove ${track.title} from Playlist`}
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleRemoveTrack(track, index);
                            }}
                            className="inline-flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center rounded-lg text-secondary transition-transform duration-[120ms] ease-out hover:bg-hover hover:text-status-error active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:min-h-9 md:min-w-9"
                          >
                            <Trash2
                              className="h-5 w-5 md:h-4 md:w-4"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          </button>
                        )}
                      </>
                    )
                  : undefined
              }
            />
          )}
        </>
      )}
    </section>
  );
}
