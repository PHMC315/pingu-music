import { Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatTime } from '../lib/format';
import type { Track } from '../lib/ports';
import { cn } from '../lib/utils';
import { CoverArt } from './CoverArt';

export interface TrackListProps {
  tracks: Track[];
  ariaLabel: string;
  useTrackNumber?: boolean;
  showCoverArt?: boolean;
  showAlbum?: boolean;
  albumArtist?: string;
  onPlayTrack?: (track: Track, index: number) => void;
  onSelectArtist?: (artist: { id: string; name: string }) => void;
  onSelectAlbum?: (album: { id: string; name: string }) => void;
  renderTrackActions?: (track: Track, index: number) => ReactNode;
  renderMobileTrackMenu?: (track: Track, index: number) => ReactNode;
}

export function TrackList({
  tracks,
  ariaLabel,
  useTrackNumber = false,
  showCoverArt = false,
  showAlbum = false,
  albumArtist,
  onPlayTrack,
  onSelectArtist,
  onSelectAlbum,
  renderTrackActions,
  renderMobileTrackMenu,
}: TrackListProps) {
  return (
    <ol aria-label={ariaLabel} className="divide-y divide-subtle">
      {tracks.map((track, index) => {
        const displayNumber =
          useTrackNumber && track.trackNumber !== undefined
            ? track.trackNumber
            : index + 1;
        const showArtistSubline =
          showAlbum || !albumArtist || track.artist !== albumArtist;
        const artistId = track.artistId;
        const albumId = track.albumId;

        return (
          <li
            key={`${track.id}-${index}`}
            className="group flex min-h-14 items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-hover md:min-h-12 md:gap-3 md:px-3 md:py-2"
          >
            <button
              type="button"
              onClick={() => onPlayTrack?.(track, index)}
              aria-label={`Play ${track.title}`}
              className="hidden h-10 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-secondary transition-transform duration-[120ms] ease-out hover:text-primary active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent md:flex"
            >
              <span className="text-[13px] tabular-nums group-hover:hidden">
                {displayNumber}
              </span>
              <Play
                className="hidden h-4 w-4 fill-current text-accent group-hover:block"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>

            <div
              onClick={() => onPlayTrack?.(track, index)}
              className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 md:gap-3"
            >
              {!showCoverArt && (
                <span
                  aria-hidden="true"
                  className="w-6 shrink-0 text-center text-[13px] text-secondary tabular-nums md:hidden"
                >
                  {displayNumber}
                </span>
              )}

              {showCoverArt && (
                <CoverArt
                  src={track.coverArtUrl}
                  alt={`${track.album} cover`}
                  kind="track"
                  className="h-11 w-11 shrink-0 md:h-10 md:w-10"
                />
              )}

              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onPlayTrack?.(track, index);
                  }}
                  className="block max-w-full cursor-pointer truncate text-left text-[14px] leading-[1.4] font-medium text-primary hover:text-accent focus-visible:outline-2 focus-visible:outline-accent md:text-[15px]"
                >
                  {track.title}
                </button>

                {showArtistSubline && (
                  <div className="flex min-w-0 items-center gap-1.5 truncate text-[12px] text-secondary md:text-[13px]">
                    {artistId && onSelectArtist ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelectArtist({ id: artistId, name: track.artist });
                        }}
                        className="cursor-pointer truncate hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        {track.artist}
                      </button>
                    ) : (
                      <span className="truncate">{track.artist}</span>
                    )}

                    {showAlbum && track.album && (
                      <>
                        <span aria-hidden="true" className="hidden shrink-0 sm:inline">
                          ·
                        </span>
                        {albumId && onSelectAlbum ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onSelectAlbum({ id: albumId, name: track.album });
                            }}
                            className="hidden cursor-pointer truncate hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent sm:inline"
                          >
                            {track.album}
                          </button>
                        ) : (
                          <span className="hidden truncate sm:inline">{track.album}</span>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            {renderTrackActions && (
              <div
                className={cn(
                  'shrink-0 items-center gap-1',
                  renderMobileTrackMenu ? 'hidden md:flex' : 'flex',
                )}
              >
                {renderTrackActions(track, index)}
              </div>
            )}

            {track.duration !== undefined && (
              <span className="hidden w-12 shrink-0 text-right text-[13px] text-secondary tabular-nums sm:inline">
                {formatTime(track.duration)}
              </span>
            )}

            {renderMobileTrackMenu && (
              <div className="flex shrink-0 items-center md:hidden">
                {renderMobileTrackMenu(track, index)}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
