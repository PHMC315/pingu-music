import { Dialog } from '@base-ui/react/dialog';
import { ArrowDown, ArrowUp, ListMusic, Play, Trash2, X } from 'lucide-react';
import { formatTime } from '../lib/format';
import type { Track } from '../lib/ports';
import { cn } from '../lib/utils';
import { CoverArt } from './CoverArt';

export interface QueueDrawerProps {
  open: boolean;
  queue: Track[];
  currentIndex: number | null;
  onOpenChange: (open: boolean) => void;
  onJumpTo: (index: number) => void;
  onRemove: (index: number) => void;
  onMove: (fromIndex: number, toIndex: number) => void;
}

export function QueueDrawer({
  open,
  queue,
  currentIndex,
  onOpenChange,
  onJumpTo,
  onRemove,
  onMove,
}: QueueDrawerProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Popup
          aria-label="Queue"
          className="fixed inset-x-0 bottom-0 z-[60] flex max-h-[82dvh] flex-col rounded-t-2xl border-t border-subtle bg-surface text-primary shadow-2xl md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[380px] md:rounded-none md:border-t-0 md:border-l"
        >
          <div className="flex items-center justify-between border-b border-subtle px-4 py-3">
            <div className="flex items-center gap-2">
              <ListMusic className="h-5 w-5 text-accent" strokeWidth={1.75} aria-hidden="true" />
              <Dialog.Title className="text-[18px] font-semibold text-primary">
                Queue
              </Dialog.Title>
              <span className="text-xs text-secondary tabular-nums">
                {queue.length}
              </span>
            </div>
            <Dialog.Close
              aria-label="Close Queue"
              className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-lg text-secondary hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-accent md:h-9 md:w-9"
            >
              <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {queue.length === 0 ? (
              <div className="flex flex-col items-start gap-2 rounded-xl border border-subtle bg-elevated p-5 m-2">
                <p className="text-sm font-medium text-primary">
                  Your Queue is empty.
                </p>
                <p className="text-xs text-secondary">
                  Play any Track, Album, Artist, or Playlist to start streaming.
                </p>
              </div>
            ) : (
              <ol aria-label="Queue Tracks" className="space-y-1">
                {queue.map((track, index) => {
                  const isActive = currentIndex === index;
                  return (
                    <li
                      key={`${track.id}-${index}`}
                      aria-current={isActive ? 'true' : undefined}
                      className={cn(
                        'flex min-h-14 items-center gap-2 rounded-xl border px-2 py-1.5',
                        isActive
                          ? 'border-accent/40 bg-accent-soft'
                          : 'border-transparent hover:bg-hover',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onJumpTo(index)}
                        aria-label={`Play ${track.title} from Queue`}
                        className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent sm:min-h-11"
                      >
                        <div className="relative shrink-0">
                          <CoverArt
                            src={track.coverArtUrl}
                            alt={`${track.album} cover`}
                            kind="track"
                            className="h-10 w-10 rounded-md"
                          />
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-0 flex items-center justify-center rounded-md bg-black/50 text-accent"
                            >
                              <Play className="h-4 w-4 fill-current" strokeWidth={1.75} />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p
                            className={cn(
                              'truncate text-[14px] leading-snug font-medium',
                              isActive ? 'text-accent' : 'text-primary',
                            )}
                          >
                            {track.title}
                          </p>
                          <p className="truncate text-[12px] text-secondary">
                            {track.artist}
                            {track.duration !== undefined && (
                              <span className="ml-1.5 text-muted tabular-nums">
                                · {formatTime(track.duration)}
                              </span>
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => onMove(index, index - 1)}
                          aria-label={`Move ${track.title} up`}
                          className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-lg text-secondary hover:bg-elevated hover:text-primary focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-30 sm:h-10 sm:w-10"
                        >
                          <ArrowUp className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={index === queue.length - 1}
                          onClick={() => onMove(index, index + 1)}
                          aria-label={`Move ${track.title} down`}
                          className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-lg text-secondary hover:bg-elevated hover:text-primary focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-30 sm:h-10 sm:w-10"
                        >
                          <ArrowDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemove(index)}
                          aria-label={`Remove ${track.title} from Queue`}
                          className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-lg text-secondary hover:bg-elevated hover:text-status-error focus-visible:outline-2 focus-visible:outline-accent sm:h-10 sm:w-10"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
