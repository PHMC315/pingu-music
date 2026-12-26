import { AlertCircle, ChevronRight, RefreshCw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime } from '../lib/format';
import type { Album, Artist, SearchResults, Track } from '../lib/ports';
import { cn } from '../lib/utils';
import { useBackendBridge } from '../providers/usePorts';
import { AlbumCard } from './AlbumCard';
import { CoverArt } from './CoverArt';
import { Button } from './ui/button';

export const SEARCH_DEBOUNCE_MS = 250;

export interface SearchViewProps {
  query: string;
  focusNonce?: number;
  onQueryChange: (query: string) => void;
  onSelectAlbum: (album: Album) => void;
  onSelectArtist: (artist: Artist) => void;
  onPlayTrack?: (track: Track) => void;
}

const EMPTY_RESULTS: SearchResults = { tracks: [], albums: [], artists: [] };

function formatAlbumCount(count: number | undefined): string | null {
  if (count === undefined) {
    return null;
  }
  return `${count} ${count === 1 ? 'Album' : 'Albums'}`;
}

export function SearchView({
  query,
  focusNonce = 0,
  onQueryChange,
  onSelectAlbum,
  onSelectArtist,
  onPlayTrack,
}: SearchViewProps) {
  const backend = useBackendBridge();
  const inputRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);

  const [results, setResults] = useState<SearchResults>(EMPTY_RESULTS);
  const [settledQuery, setSettledQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [selectedTrackId, setSelectedTrackId] = useState<string | null>(null);

  const trimmed = query.trim();

  // Focus immediately with zero animation delay on mount and on Ctrl+K / Cmd+K.
  useEffect(() => {
    inputRef.current?.focus();
  }, [focusNonce]);

  const runSearch = useCallback(
    async (searchTerm: string) => {
      const id = ++requestIdRef.current;
      try {
        const next = await backend.searchLibrary(searchTerm);
        if (id !== requestIdRef.current) {
          return;
        }
        setResults(next);
        setSettledQuery(searchTerm);
        setError(null);
      } catch (err) {
        if (id !== requestIdRef.current) {
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Unable to reach Server';
        setResults(EMPTY_RESULTS);
        setSettledQuery(searchTerm);
        setError(message);
      }
    },
    [backend],
  );

  useEffect(() => {
    if (!trimmed) {
      requestIdRef.current += 1;
      return;
    }

    const timer = window.setTimeout(() => {
      void runSearch(trimmed);
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [trimmed, runSearch]);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
    };
  }, []);

  const loading = Boolean(trimmed) && settledQuery !== trimmed;
  const activeError = settledQuery === trimmed ? error : null;
  const activeResults = settledQuery === trimmed ? results : EMPTY_RESULTS;
  const hasResults =
    activeResults.tracks.length > 0 ||
    activeResults.albums.length > 0 ||
    activeResults.artists.length > 0;
  const isCurrentSettled = Boolean(trimmed) && settledQuery === trimmed && !activeError;

  const handleQueryChange = (nextQuery: string) => {
    if (!nextQuery.trim()) {
      requestIdRef.current += 1;
      setResults(EMPTY_RESULTS);
      setSettledQuery('');
      setError(null);
    }
    onQueryChange(nextQuery);
  };

  const handleRetry = () => {
    setSettledQuery('');
    setError(null);
    void runSearch(trimmed);
  };

  const handleTrackClick = (track: Track) => {
    setSelectedTrackId(track.id);
    onPlayTrack?.(track);
  };

  return (
    <section className="space-y-6">
      <header className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[28px]">
            Search
          </h1>
          {loading && trimmed && (
            <span
              role="status"
              className="inline-flex items-center gap-2 text-xs text-secondary"
            >
              <RefreshCw
                className="h-3.5 w-3.5 animate-spin"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Searching…
            </span>
          )}
        </div>

        <div className="relative flex w-full max-w-2xl items-center">
          <Search
            className="pointer-events-none absolute left-3.5 h-5 w-5 text-muted"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            placeholder="Search Tracks, Albums, Artists…"
            aria-label="Search Tracks, Albums, and Artists"
            autoComplete="off"
            spellCheck={false}
            className="h-12 w-full rounded-xl border border-subtle bg-elevated pr-12 pl-11 text-[15px] text-primary placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-search-cancel-button]:hidden"
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => {
                handleQueryChange('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-0 flex h-12 w-12 cursor-pointer items-center justify-center rounded-r-xl text-secondary hover:text-primary focus-visible:outline-2 focus-visible:outline-accent md:right-1 md:h-10 md:w-10 md:rounded-lg"
            >
              <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </header>

      {!trimmed && (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-subtle bg-surface p-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-elevated text-muted">
            <Search className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[18px] font-semibold text-primary">
              Search your library
            </h2>
            <p className="text-sm text-secondary">
              Find Tracks, Albums, and Artists directly on your Server.
            </p>
          </div>
        </div>
      )}

      {trimmed && loading && (
        <div className="space-y-2" aria-label="Loading search results">
          {Array.from({ length: 4 }).map((_, i) => (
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

      {trimmed && !loading && activeError && (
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
                Unable to search Server
              </h2>
              <p className="text-sm text-secondary">{activeError}</p>
            </div>
          </div>
          <Button
            variant="primary"
            onClick={handleRetry}
            className="min-h-12 md:min-h-10"
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}

      {trimmed && isCurrentSettled && !hasResults && (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-subtle bg-surface p-6">
          <div className="space-y-1">
            <h2 className="text-[18px] font-semibold text-primary">
              No results for &ldquo;{trimmed}&rdquo;
            </h2>
            <p className="text-sm text-secondary">
              Try searching for a different Track, Album, or Artist.
            </p>
          </div>
        </div>
      )}

      {trimmed && isCurrentSettled && hasResults && (
        <div className="space-y-8">
          {activeResults.tracks.length > 0 && (
            <section aria-labelledby="search-tracks-heading" className="space-y-3">
              <h2
                id="search-tracks-heading"
                className="text-[18px] font-semibold text-primary"
              >
                Tracks
              </h2>
              <div className="space-y-2">
                {activeResults.tracks.map((track) => {
                  const isSelected = selectedTrackId === track.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => handleTrackClick(track)}
                      className={cn(
                        'flex min-h-16 w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-left transition-transform duration-[120ms] ease-out active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                        isSelected
                          ? 'border-accent bg-accent-soft'
                          : 'border-subtle bg-elevated hover:bg-hover',
                      )}
                    >
                      <CoverArt
                        src={track.coverArtUrl}
                        alt={track.title}
                        kind="track"
                        className="h-12 w-12"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            'truncate text-[14px] leading-[1.4] font-medium',
                            isSelected ? 'text-accent' : 'text-primary',
                          )}
                        >
                          {track.title}
                        </p>
                        <p className="truncate text-[13px] text-secondary">
                          {track.artist} · {track.album}
                        </p>
                      </div>
                      {track.duration !== undefined && (
                        <span className="shrink-0 text-xs text-muted tabular-nums">
                          {formatTime(track.duration)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {activeResults.albums.length > 0 && (
            <section aria-labelledby="search-albums-heading" className="space-y-3">
              <h2
                id="search-albums-heading"
                className="text-[18px] font-semibold text-primary"
              >
                Albums
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {activeResults.albums.map((album) => (
                  <AlbumCard
                    key={album.id}
                    album={album}
                    onSelect={onSelectAlbum}
                  />
                ))}
              </div>
            </section>
          )}

          {activeResults.artists.length > 0 && (
            <section aria-labelledby="search-artists-heading" className="space-y-3">
              <h2
                id="search-artists-heading"
                className="text-[18px] font-semibold text-primary"
              >
                Artists
              </h2>
              <div className="space-y-2">
                {activeResults.artists.map((artist) => {
                  const countLabel = formatAlbumCount(artist.albumCount);
                  return (
                    <button
                      key={artist.id}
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
                        <p className="truncate text-[14px] leading-[1.4] font-medium text-primary">
                          {artist.name}
                        </p>
                        {countLabel && (
                          <p className="truncate text-[13px] text-secondary tabular-nums">
                            {countLabel}
                          </p>
                        )}
                      </div>
                      <ChevronRight
                        className="h-4 w-4 shrink-0 text-muted"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </section>
  );
}
