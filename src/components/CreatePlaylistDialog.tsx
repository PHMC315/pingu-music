import { Dialog } from '@base-ui/react/dialog';
import { type FormEvent, useState } from 'react';
import type { Track } from '../lib/ports';
import { Button } from './ui/button';

export interface CreatePlaylistDialogProps {
  open: boolean;
  seedTrack?: Track | null;
  onOpenChange: (open: boolean) => void;
  onCreate: (name: string, trackIds: string[]) => void;
}

export function CreatePlaylistDialog({
  open,
  seedTrack = null,
  onOpenChange,
  onCreate,
}: CreatePlaylistDialogProps) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setName('');
      setError(null);
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Playlist name is required');
      return;
    }
    onCreate(trimmed, seedTrack ? [seedTrack.id] : []);
    setName('');
    setError(null);
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-subtle bg-surface p-6 text-primary shadow-2xl">
          <Dialog.Title className="text-[18px] font-semibold tracking-[-0.01em] text-primary">
            New Playlist
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-secondary">
            {seedTrack
              ? `Create a Playlist on your Server and add "${seedTrack.title}".`
              : 'Create a Playlist synced directly with your Server.'}
          </Dialog.Description>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="new-playlist-name"
                className="block text-xs font-medium text-secondary"
              >
                Playlist name
              </label>
              <input
                id="new-playlist-name"
                type="text"
                autoFocus
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="Road Trip"
                autoComplete="off"
                className="min-h-12 w-full rounded-lg border border-subtle bg-elevated px-3 text-sm text-primary placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:h-10 sm:min-h-0"
              />
              {error && (
                <p role="alert" className="text-xs text-status-error">
                  {error}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Dialog.Close
                render={
                  <Button variant="ghost" type="button" className="min-h-12 sm:min-h-10" />
                }
              >
                Cancel
              </Dialog.Close>
              <Button
                variant="primary"
                type="submit"
                className="min-h-12 sm:min-h-10"
              >
                Create Playlist
              </Button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
