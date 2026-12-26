import { Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatTime } from '../lib/format';
import type { Track } from '../lib/ports';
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
            className="group flex min-h-14 items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-hover md:min-h-12 md:px-3"
          >
            <button
              type="button"
              onClick={() => onPlayTrack?.(track, index)}
              aria-label={`Play ${track.title}`}
              className="flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center rounded-md text-secondary transition-transform duration-[120ms] ease-out hover:text-primary active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent sm:h-10 sm:min-h-0 sm:w-8 sm:min-w-0"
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

            {showCoverArt && (
              <CoverArt
                src={track.coverArtUrl}
                alt={`${track.album} cover`}
                kind="track"
                className="h-10 w-10"
              />
            )}

            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => onPlayTrack?.(track, index)}
                className="block max-w-full cursor-pointer truncate text-left text-[14px] leading-[1.4] font-medium text-primary hover:text-accent focus-visible:outline-2 focus-visible:outline-accent md:text-[15px]"
              >
                {track.title}
              </button>

              {showArtistSubline && (
                <div className="flex min-w-0 items-center gap-1.5 truncate text-[12px] text-secondary md:text-[13px]">
                  {artistId && onSelectArtist ? (
                    <button
                      type="button"
                      onClick={() =>
                        onSelectArtist({ id: artistId, name: track.artist })
                      }
                      className="cursor-pointer truncate hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      {track.artist}
                    </button>
                  ) : (
                    <span className="truncate">{track.artist}</span>
                  )}

                  {showAlbum && track.album && (
                    <>
                      <span aria-hidden="true" className="shrink-0">
                        ·
                      </span>
                      {albumId && onSelectAlbum ? (
                        <button
                          type="button"
                          onClick={() =>
                            onSelectAlbum({ id: albumId, name: track.album })
                          }
                          className="cursor-pointer truncate hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                        >
                          {track.album}
                        </button>
                      ) : (
                        <span className="truncate">{track.album}</span>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {renderTrackActions && (
              <div className="flex shrink-0 items-center gap-1">
                {renderTrackActions(track, index)}
              </div>
            )}

            {track.duration !== undefined && (
              <span className="w-12 shrink-0 text-right text-[13px] text-secondary tabular-nums">
                {formatTime(track.duration)}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
