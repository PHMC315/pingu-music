import { AlertCircle, ArrowLeft, Play, RefreshCw } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { formatCount } from '../lib/format';
import type { Album, ArtistDetail, Track } from '../lib/ports';
import { useBackendBridge } from '../providers/usePorts';
import { AlbumCard } from './AlbumCard';
import { CoverArt } from './CoverArt';
import { TrackList } from './TrackList';
import { Button } from './ui/button';

export interface ArtistDetailViewProps {
  artistId: string;
  initialName: string;
  onBack: () => void;
  onSelectAlbum: (album: { id: string; name: string }) => void;
  onPlayArtist?: (detail: ArtistDetail, startIndex?: number) => void;
  headerActions?: (detail: ArtistDetail) => ReactNode;
  renderTrackActions?: (track: Track) => ReactNode;
  renderMobileTrackMenu?: (track: Track, index: number) => ReactNode;
}

export function ArtistDetailView({
  artistId,
  initialName,
  onBack,
  onSelectAlbum,
  onPlayArtist,
  headerActions,
  renderTrackActions,
  renderMobileTrackMenu,
}: ArtistDetailViewProps) {
  const backend = useBackendBridge();
  const [reloadToken, setReloadToken] = useState(0);
  const requestKey = `${artistId}:${reloadToken}`;
  const [result, setResult] = useState<{
    key: string;
    detail: ArtistDetail | null;
    error: string | null;
  }>({ key: '', detail: null, error: null });

  const loading = result.key !== requestKey;
  const detail = loading ? null : result.detail;
  const error = loading ? null : result.error;

  useEffect(() => {
    let cancelled = false;

    backend
      .getArtistDetail(artistId)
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
              err instanceof Error ? err.message : 'Unable to load Artist',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [backend, artistId, requestKey]);

  const artist = detail?.artist;
  const albums = detail?.albums ?? [];
  const topTracks = detail?.topTracks ?? [];
  const albumCountLabel = formatCount(
    artist?.albumCount ?? albums.length,
    'Album',
  );

  return (
    <section className="space-y-8">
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
          <div className="flex flex-col gap-5 rounded-2xl border border-subtle bg-surface p-5 sm:flex-row sm:items-center sm:p-6">
            <div className="h-32 w-32 shrink-0 rounded-full bg-hover sm:h-40 sm:w-40" />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="h-3 w-16 rounded bg-hover" />
              <div className="h-9 w-56 max-w-full rounded bg-hover" />
              <div className="h-4 w-24 rounded bg-hover" />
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

      {!loading && !error && detail && artist && (
        <>
          <header className="flex flex-col gap-5 rounded-2xl border border-subtle bg-surface p-5 sm:flex-row sm:items-center sm:gap-6 sm:p-6">
            <CoverArt
              src={artist.coverArtUrl}
              alt={artist.name}
              kind="artist"
              className="h-32 w-32 sm:h-40 sm:w-40"
            />

            <div className="min-w-0 flex-1 space-y-3">
              <p className="text-xs font-semibold tracking-wider text-secondary uppercase">
                Artist
              </p>
              <h1 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[36px] md:font-extrabold">
                {artist.name}
              </h1>
              {albumCountLabel && (
                <p className="text-sm text-secondary tabular-nums">
                  {albumCountLabel}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  variant="primary"
                  disabled={topTracks.length === 0}
                  onClick={() => onPlayArtist?.(detail, 0)}
                  aria-label="Play Artist"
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

          <div className="space-y-4">
            <h2 className="text-[18px] font-semibold text-primary">
              Top Tracks
            </h2>
            {topTracks.length === 0 ? (
              <div className="rounded-2xl border border-subtle bg-surface p-5 text-sm text-secondary">
                No top Tracks available for this Artist.
              </div>
            ) : (
              <TrackList
                tracks={topTracks}
                ariaLabel="Top Tracks"
                showCoverArt
                showAlbum
                onPlayTrack={(_, index) => onPlayArtist?.(detail, index)}
                onSelectAlbum={onSelectAlbum}
                renderTrackActions={renderTrackActions}
                renderMobileTrackMenu={renderMobileTrackMenu}
              />
            )}
          </div>

          <div className="space-y-4">
            <h2 className="text-[18px] font-semibold text-primary">Albums</h2>
            {albums.length === 0 ? (
              <div className="rounded-2xl border border-subtle bg-surface p-5 text-sm text-secondary">
                No Albums available for this Artist.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {albums.map((album: Album) => (
                  <AlbumCard
                    key={album.id}
                    album={album}
                    onSelect={(selected) =>
                      onSelectAlbum({ id: selected.id, name: selected.name })
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
