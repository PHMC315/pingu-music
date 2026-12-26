import { AlertCircle, ChevronRight, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import { Virtuoso } from 'react-virtuoso';
import { formatCount, formatTime } from '../lib/format';
import type {
  Album,
  Artist,
  DownloadedTrack,
  FavoriteKind,
  LibraryData,
  LibraryFilter,
  Playlist,
  Track,
} from '../lib/ports';
import { cn } from '../lib/utils';
import { CoverArt } from './CoverArt';
import { FavoriteButton } from './FavoriteButton';
import { Button } from './ui/button';

export interface LibraryViewProps {
  data: LibraryData | null;
  filter: LibraryFilter;
  syncing: boolean;
  error: string | null;
  onFilterChange: (filter: LibraryFilter) => void;
  onRetry: () => void;
  onSelectAlbum: (album: Album) => void;
  onSelectArtist: (artist: Artist) => void;
  onSelectPlaylist: (playlist: Playlist) => void;
  onPlayTrack?: (track: Track) => void;
  onNewPlaylist?: () => void;
  onUnstarFavorite?: (kind: FavoriteKind, id: string) => void;
  downloads?: DownloadedTrack[];
  onRemoveDownload?: (trackId: string) => void;
}

const FILTERS: { id: LibraryFilter; label: string }[] = [
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'playlists', label: 'Playlists' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'downloaded', label: 'Downloaded' },
];

type FavoriteRow =
  | { kind: 'album'; key: string; album: Album }
  | { kind: 'artist'; key: string; artist: Artist }
  | { kind: 'track'; key: string; track: Track };

export function LibraryView({
  data,
  filter,
  syncing,
  error,
  onFilterChange,
  onRetry,
  onSelectAlbum,
  onSelectArtist,
  onSelectPlaylist,
  onPlayTrack,
  onNewPlaylist,
  onUnstarFavorite,
  downloads = [],
  onRemoveDownload,
}: LibraryViewProps) {
  const favoriteRows = useMemo<FavoriteRow[]>(() => {
    if (!data) {
      return [];
    }
    return [
      ...data.favorites.albums.map((album) => ({
        kind: 'album' as const,
        key: `al-${album.id}`,
        album,
      })),
      ...data.favorites.artists.map((artist) => ({
        kind: 'artist' as const,
        key: `ar-${artist.id}`,
        artist,
      })),
      ...data.favorites.tracks.map((track) => ({
        kind: 'track' as const,
        key: `tr-${track.id}`,
        track,
      })),
    ];
  }, [data]);

  const emptyMessage =
    filter === 'albums'
      ? 'No Albums in your Library.'
      : filter === 'artists'
        ? 'No Artists in your Library.'
        : filter === 'playlists'
          ? 'No Playlists on your Server.'
          : filter === 'downloaded'
            ? 'No downloaded Tracks yet. Download an Album or Track to listen offline.'
            : 'No Favorites yet. Star Albums, Artists, or Tracks on your Server.';

  const activeCount =
    filter === 'downloaded'
      ? downloads.length
      : !data
        ? 0
        : filter === 'albums'
          ? data.albums.length
          : filter === 'artists'
            ? data.artists.length
            : filter === 'playlists'
              ? data.playlists.length
              : favoriteRows.length;

  return (
    <section className="space-y-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[28px]">
          Library
        </h1>
        {syncing && (
          <span
            role="status"
            className="inline-flex items-center gap-2 text-xs text-secondary"
          >
            <RefreshCw
              className="h-3.5 w-3.5 animate-spin"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Syncing…
          </span>
        )}
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Library filters"
          className="flex flex-wrap items-center gap-2"
        >
          {FILTERS.map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onFilterChange(item.id)}
                className={cn(
                  'inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full px-4 text-sm font-medium transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:min-h-10',
                  active
                    ? 'bg-accent text-canvas'
                    : 'border border-subtle bg-elevated text-secondary hover:bg-hover hover:text-primary',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {filter === 'playlists' && onNewPlaylist && (
          <Button
            variant="primary"
            onClick={onNewPlaylist}
            className="min-h-12 md:min-h-10"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            New Playlist
          </Button>
        )}
      </div>

      {error && data && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-status-error/30 bg-status-error/10 px-4 py-3 text-sm text-primary"
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle
              className="h-4 w-4 shrink-0 text-status-error"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>Could not refresh from Server: {error}</span>
          </span>
          <Button
            variant="surface"
            onClick={onRetry}
            disabled={syncing}
            className="min-h-12 md:min-h-9"
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}

      {!data && syncing && (
        <div className="space-y-2" aria-label="Loading Library">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-3 rounded-xl border border-subtle bg-elevated p-3"
            >
              <div className="h-12 w-12 shrink-0 rounded-lg bg-hover" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-48 max-w-full rounded bg-hover" />
                <div className="h-3 w-28 rounded bg-hover" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!data && !syncing && error && (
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
              <h2 className="text-[16px] font-semibold text-primary">
                Unable to load Library
              </h2>
              <p className="text-sm text-secondary">{error}</p>
            </div>
          </div>
          <Button variant="primary" onClick={onRetry} className="min-h-12 md:min-h-10">
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}

      {(data || filter === 'downloaded') && activeCount === 0 && (
        <div className="rounded-2xl border border-subtle bg-surface p-6 text-sm text-secondary">
          {emptyMessage}
        </div>
      )}

      {filter === 'downloaded' && downloads.length > 0 && (
        <Virtuoso
          useWindowScroll
          data={downloads}
          computeItemKey={(_, item) => item.track.id}
          itemContent={(_, item) => (
            <div className="pb-2">
              <div className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 transition-colors hover:bg-hover">
                <button
                  type="button"
                  onClick={() => onPlayTrack?.(item.track)}
                  aria-label={`Play ${item.track.title}`}
                  className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 text-left transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <CoverArt
                    src={item.track.coverArtUrl}
                    alt={item.track.title}
                    kind="track"
                    className="h-12 w-12"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium text-primary">
                      {item.track.title}
                    </p>
                    <p className="truncate text-[13px] text-secondary">
                      {item.track.artist} · {item.track.album}
                    </p>
                  </div>
                </button>
                {onRemoveDownload && (
                  <button
                    type="button"
                    onClick={() => onRemoveDownload(item.track.id)}
                    aria-label={`Remove ${item.track.title} download`}
                    className="flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center rounded-lg text-secondary hover:bg-status-error/10 hover:text-status-error active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent md:min-h-9 md:min-w-9"
                  >
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
                {item.track.duration !== undefined && (
                  <span className="shrink-0 text-xs text-muted tabular-nums">
                    {formatTime(item.track.duration)}
                  </span>
                )}
              </div>
            </div>
          )}
        />
      )}

      {data && activeCount > 0 && filter === 'albums' && (
        <Virtuoso
          useWindowScroll
          data={data.albums}
          computeItemKey={(_, album) => album.id}
          itemContent={(_, album) => (
            <div className="pb-2">
              <button
                type="button"
                onClick={() => onSelectAlbum(album)}
                className="flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 text-left transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <CoverArt
                  src={album.coverArtUrl}
                  alt={`${album.name} cover`}
                  kind="album"
                  className="h-12 w-12"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium text-primary">
                    {album.name}
                  </p>
                  <p className="truncate text-[13px] text-secondary">
                    {album.artist}
                    {album.year ? ` · ${album.year}` : ''}
                  </p>
                </div>
                {album.trackCount !== undefined && (
                  <span className="hidden shrink-0 text-xs text-muted tabular-nums sm:inline">
                    {formatCount(album.trackCount, 'Track')}
                  </span>
                )}
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
            </div>
          )}
        />
      )}

      {data && activeCount > 0 && filter === 'artists' && (
        <Virtuoso
          useWindowScroll
          data={data.artists}
          computeItemKey={(_, artist) => artist.id}
          itemContent={(_, artist) => (
            <div className="pb-2">
              <button
                type="button"
                onClick={() => onSelectArtist(artist)}
                className="flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 text-left transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <CoverArt
                  src={artist.coverArtUrl}
                  alt={artist.name}
                  kind="artist"
                  className="h-12 w-12"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium text-primary">
                    {artist.name}
                  </p>
                  {artist.albumCount !== undefined && (
                    <p className="truncate text-[13px] text-secondary tabular-nums">
                      {formatCount(artist.albumCount, 'Album')}
                    </p>
                  )}
                </div>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
            </div>
          )}
        />
      )}

      {data && activeCount > 0 && filter === 'playlists' && (
        <Virtuoso
          useWindowScroll
          data={data.playlists}
          computeItemKey={(_, playlist) => playlist.id}
          itemContent={(_, playlist) => {
            const pending = playlist.id.startsWith('temp-');
            return (
              <div className="pb-2">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onSelectPlaylist(playlist)}
                  className="flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 text-left transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60"
                >
                  <CoverArt
                    src={playlist.coverArtUrl}
                    alt={playlist.name}
                    kind="playlist"
                    className="h-12 w-12"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium text-primary">
                      {playlist.name}
                    </p>
                    {playlist.trackCount !== undefined && (
                      <p className="truncate text-[13px] text-secondary tabular-nums">
                        {formatCount(playlist.trackCount, 'Track')}
                      </p>
                    )}
                  </div>
                  <ChevronRight
                    className="h-4 w-4 shrink-0 text-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>
              </div>
            );
          }}
        />
      )}

      {data && activeCount > 0 && filter === 'favorites' && (
        <Virtuoso
          useWindowScroll
          data={favoriteRows}
          computeItemKey={(_, row) => row.key}
          itemContent={(_, row) => {
            if (row.kind === 'album') {
              return (
                <div className="pb-2">
                  <div className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 transition-colors hover:bg-hover">
                    <button
                      type="button"
                      onClick={() => onSelectAlbum(row.album)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <CoverArt
                        src={row.album.coverArtUrl}
                        alt={`${row.album.name} cover`}
                        kind="album"
                        className="h-12 w-12"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium text-primary">
                          {row.album.name}
                        </p>
                        <p className="truncate text-[13px] text-secondary">
                          Album · {row.album.artist}
                        </p>
                      </div>
                    </button>
                    {onUnstarFavorite && (
                      <FavoriteButton
                        starred
                        label={row.album.name}
                        onToggle={() => onUnstarFavorite('album', row.album.id)}
                      />
                    )}
                  </div>
                </div>
              );
            }
            if (row.kind === 'artist') {
              return (
                <div className="pb-2">
                  <div className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 transition-colors hover:bg-hover">
                    <button
                      type="button"
                      onClick={() => onSelectArtist(row.artist)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <CoverArt
                        src={row.artist.coverArtUrl}
                        alt={row.artist.name}
                        kind="artist"
                        className="h-12 w-12"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-medium text-primary">
                          {row.artist.name}
                        </p>
                        <p className="truncate text-[13px] text-secondary">Artist</p>
                      </div>
                    </button>
                    {onUnstarFavorite && (
                      <FavoriteButton
                        starred
                        label={row.artist.name}
                        onToggle={() =>
                          onUnstarFavorite('artist', row.artist.id)
                        }
                      />
                    )}
                  </div>
                </div>
              );
            }
            return (
              <div className="pb-2">
                <div className="flex min-h-16 w-full items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 transition-colors hover:bg-hover">
                  <button
                    type="button"
                    onClick={() => onPlayTrack?.(row.track)}
                    aria-label={`Play ${row.track.title}`}
                    className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 text-left transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <CoverArt
                      src={row.track.coverArtUrl}
                      alt={row.track.title}
                      kind="track"
                      className="h-12 w-12"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-medium text-primary">
                        {row.track.title}
                      </p>
                      <p className="truncate text-[13px] text-secondary">
                        Track · {row.track.artist}
                      </p>
                    </div>
                  </button>
                  {onUnstarFavorite && (
                    <FavoriteButton
                      starred
                      label={row.track.title}
                      onToggle={() => onUnstarFavorite('track', row.track.id)}
                    />
                  )}
                  {row.track.duration !== undefined && (
                    <span className="shrink-0 text-xs text-muted tabular-nums">
                      {formatTime(row.track.duration)}
                    </span>
                  )}
                </div>
              </div>
            );
          }}
        />
      )}
    </section>
  );
}
