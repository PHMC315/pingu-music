import { Menu } from '@base-ui/react/menu';
import { ListEnd, ListPlus, ListStart, Plus } from 'lucide-react';
import type { Playlist, Track } from '../lib/ports';

export interface AddToPlaylistMenuProps {
  track: Track;
  playlists: Playlist[];
  onAddToPlaylist: (playlist: Playlist, track: Track) => void;
  onCreatePlaylistForTrack: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onAddToQueue?: (track: Track) => void;
}

export function AddToPlaylistMenu({
  track,
  playlists,
  onAddToPlaylist,
  onCreatePlaylistForTrack,
  onPlayNext,
  onAddToQueue,
}: AddToPlaylistMenuProps) {
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={`Add ${track.title} to Playlist`}
        onClick={(event) => event.stopPropagation()}
        className="inline-flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center rounded-lg text-secondary transition-transform duration-[120ms] ease-out hover:bg-hover hover:text-primary active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:min-h-9 md:min-w-9"
      >
        <ListPlus
          className="h-5 w-5 md:h-4 md:w-4"
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </Menu.Trigger>

      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="z-50">
          <Menu.Popup className="min-w-[200px] max-w-[280px] rounded-xl border border-subtle bg-elevated p-1.5 text-sm text-primary shadow-2xl outline-none">
            {(onPlayNext || onAddToQueue) && (
              <>
                {onPlayNext && (
                  <Menu.Item
                    onClick={() => onPlayNext(track)}
                    className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-primary outline-none data-[highlighted]:bg-hover sm:min-h-10"
                  >
                    <ListStart className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Play Next</span>
                  </Menu.Item>
                )}
                {onAddToQueue && (
                  <Menu.Item
                    onClick={() => onAddToQueue(track)}
                    className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-primary outline-none data-[highlighted]:bg-hover sm:min-h-10"
                  >
                    <ListEnd className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Add to Queue</span>
                  </Menu.Item>
                )}
                <Menu.Separator className="my-1 h-px bg-subtle" />
              </>
            )}
            <Menu.Group>
              <Menu.GroupLabel className="px-2.5 py-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
                Add to Playlist
              </Menu.GroupLabel>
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
                      onClick={() => onAddToPlaylist(playlist, track)}
                      className="flex min-h-12 cursor-pointer items-center rounded-lg px-2.5 py-1.5 text-sm text-primary outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-hover sm:min-h-10"
                    >
                      <span className="truncate">{playlist.name}</span>
                    </Menu.Item>
                  );
                })
              )}
            </Menu.Group>

            <Menu.Separator className="my-1 h-px bg-subtle" />

            <Menu.Item
              onClick={() => onCreatePlaylistForTrack(track)}
              className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium text-accent outline-none data-[highlighted]:bg-hover sm:min-h-10"
            >
              <Plus className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>New Playlist…</span>
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
