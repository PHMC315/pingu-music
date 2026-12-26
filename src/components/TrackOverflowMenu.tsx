import { Menu } from '@base-ui/react/menu';
import {
  CheckCircle2,
  Download,
  Heart,
  ListEnd,
  ListStart,
  MoreVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import type { Playlist, Track } from '../lib/ports';
import { cn } from '../lib/utils';

export interface TrackOverflowMenuProps {
  track: Track;
  starred: boolean;
  downloaded: boolean;
  playlists: Playlist[];
  onToggleFavorite: (next: boolean) => void;
  onToggleDownload: () => void;
  onAddToPlaylist: (playlist: Playlist) => void;
  onCreatePlaylistForTrack: () => void;
  onRemoveFromPlaylist?: () => void;
  onPlayNext?: () => void;
  onAddToQueue?: () => void;
}

export function TrackOverflowMenu({
  track,
  starred,
  downloaded,
  playlists,
  onToggleFavorite,
  onToggleDownload,
  onAddToPlaylist,
  onCreatePlaylistForTrack,
  onRemoveFromPlaylist,
  onPlayNext,
  onAddToQueue,
}: TrackOverflowMenuProps) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`More actions for ${track.title}`}
        onClick={(event) => event.stopPropagation()}
        className="inline-flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center rounded-lg text-secondary transition-transform duration-[120ms] ease-out hover:bg-hover hover:text-primary active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <MoreVertical
          className="h-5 w-5"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </Menu.Trigger>

      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="z-50">
          <Menu.Popup className="min-w-[220px] max-w-[280px] rounded-xl border border-subtle bg-elevated p-1.5 text-sm text-primary shadow-2xl outline-none">
            {(onPlayNext || onAddToQueue) && (
              <>
                {onPlayNext && (
                  <Menu.Item
                    onClick={onPlayNext}
                    className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-primary outline-none data-[highlighted]:bg-hover sm:min-h-10"
                  >
                    <ListStart className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Play Next</span>
                  </Menu.Item>
                )}
                {onAddToQueue && (
                  <Menu.Item
                    onClick={onAddToQueue}
                    className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-primary outline-none data-[highlighted]:bg-hover sm:min-h-10"
                  >
                    <ListEnd className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Add to Queue</span>
                  </Menu.Item>
                )}
                <Menu.Separator className="my-1 h-px bg-subtle" />
              </>
            )}
            <Menu.Item
              onClick={() => onToggleFavorite(!starred)}
              className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-primary outline-none data-[highlighted]:bg-hover sm:min-h-10"
            >
              <Heart
                className={cn(
                  'h-4 w-4 shrink-0',
                  starred && 'fill-current text-accent',
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{starred ? 'Remove from Favorites' : 'Add to Favorites'}</span>
            </Menu.Item>

            <Menu.Item
              onClick={onToggleDownload}
              className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-primary outline-none data-[highlighted]:bg-hover sm:min-h-10"
            >
              {downloaded ? (
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-accent"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              ) : (
                <Download
                  className="h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
              <span>{downloaded ? 'Remove download' : 'Download'}</span>
            </Menu.Item>

            {onRemoveFromPlaylist && (
              <Menu.Item
                onClick={onRemoveFromPlaylist}
                className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-status-error outline-none data-[highlighted]:bg-status-error/10 sm:min-h-10"
              >
                <Trash2
                  className="h-4 w-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>Remove from Playlist</span>
              </Menu.Item>
            )}

            <Menu.Separator className="my-1 h-px bg-subtle" />

            <Menu.Group>
              <Menu.GroupLabel className="px-2.5 py-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
                Add to Playlist
              </Menu.GroupLabel>
              <div className="max-h-44 overflow-y-auto">
                {playlists.length === 0 ? (
                  <p className="px-2.5 py-1.5 text-xs text-muted">
                    No Playlists yet
                  </p>
                ) : (
                  playlists.map((playlist) => {
                    const pending = playlist.id.startsWith('temp-');
                    return (
                      <Menu.Item
                        key={playlist.id}
                        disabled={pending}
                        onClick={() => onAddToPlaylist(playlist)}
                        className="flex min-h-12 cursor-pointer items-center rounded-lg px-2.5 py-1.5 text-sm text-primary outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-hover sm:min-h-10"
                      >
                        <span className="truncate">{playlist.name}</span>
                      </Menu.Item>
                    );
                  })
                )}
              </div>
            </Menu.Group>

            <Menu.Separator className="my-1 h-px bg-subtle" />

            <Menu.Item
              onClick={onCreatePlaylistForTrack}
              className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium text-accent outline-none data-[highlighted]:bg-hover sm:min-h-10"
            >
              <Plus
                className="h-4 w-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>New Playlist…</span>
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
