import { AlertCircle, Disc3, RefreshCw } from 'lucide-react';
import type { Album, HomeData } from '../lib/ports';
import { AlbumCard } from './AlbumCard';
import { Button } from './ui/button';

export interface HomeViewProps {
  data: HomeData | null;
  syncing: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectAlbum: (album: Album) => void;
}

export function HomeView({
  data,
  syncing,
  error,
  onRetry,
  onSelectAlbum,
}: HomeViewProps) {
  const hasAnyAlbums =
    data !== null &&
    (data.recentlyPlayed.length > 0 || data.recentlyAdded.length > 0);

  return (
    <section className="space-y-8">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[28px]">
          Home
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
        <div className="space-y-4" aria-label="Loading Home">
          <div className="h-5 w-40 rounded bg-elevated" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="space-y-2.5 rounded-xl border border-subtle bg-elevated p-3"
              >
                <div className="aspect-square w-full rounded-lg bg-hover" />
                <div className="h-4 w-3/4 rounded bg-hover" />
                <div className="h-3 w-1/2 rounded bg-hover" />
              </div>
            ))}
          </div>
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
                Unable to load Home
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

      {data && !hasAnyAlbums && (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-subtle bg-surface p-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-elevated text-muted">
            <Disc3 className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[18px] font-semibold text-primary">
              No Albums yet
            </h2>
            <p className="text-sm text-secondary">
              Albums you play or add on your Server will appear here.
            </p>
          </div>
        </div>
      )}

      {data && data.recentlyPlayed.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-[18px] font-semibold text-primary">
            Recently Played
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {data.recentlyPlayed.map((album) => (
              <AlbumCard key={album.id} album={album} onSelect={onSelectAlbum} />
            ))}
          </div>
        </div>
      )}

      {data && data.recentlyAdded.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-[18px] font-semibold text-primary">
            Recently Added Albums
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {data.recentlyAdded.map((album) => (
              <AlbumCard key={album.id} album={album} onSelect={onSelectAlbum} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
