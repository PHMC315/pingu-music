import { Dialog } from '@base-ui/react/dialog';
import type { Playlist } from '../lib/ports';
import { Button } from './ui/button';

export interface DeletePlaylistDialogProps {
  playlist: Playlist | null;
  onOpenChange: (open: boolean) => void;
  onConfirmDelete: (playlist: Playlist) => void;
}

export function DeletePlaylistDialog({
  playlist,
  onOpenChange,
  onConfirmDelete,
}: DeletePlaylistDialogProps) {
  return (
    <Dialog.Root
      open={playlist !== null}
      onOpenChange={(open) => onOpenChange(open)}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-subtle bg-surface p-6 text-primary shadow-2xl">
          <Dialog.Title className="text-[18px] font-semibold tracking-[-0.01em] text-primary">
            Delete Playlist
          </Dialog.Title>
          <Dialog.Description className="mt-1.5 text-sm text-secondary">
            Delete <span className="font-medium text-primary">&ldquo;{playlist?.name}&rdquo;</span> from your Server? This cannot be undone.
          </Dialog.Description>

          <div className="mt-6 flex items-center justify-end gap-2">
            <Dialog.Close
              render={
                <Button variant="ghost" type="button" className="min-h-12 sm:min-h-10" />
              }
            >
              Cancel
            </Dialog.Close>
            <Button
              type="button"
              variant="surface"
              onClick={() => {
                if (playlist) {
                  onConfirmDelete(playlist);
                }
                onOpenChange(false);
              }}
              className="min-h-12 border-status-error/40 bg-status-error/15 text-status-error hover:bg-status-error/25 sm:min-h-10"
            >
              Delete
            </Button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
