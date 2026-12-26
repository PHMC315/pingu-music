import { Pause, Play } from 'lucide-react';
import { motion } from 'motion/react';
import type { Track } from '../lib/ports';
import { CoverArt } from './CoverArt';

export interface MobileMiniPlayerProps {
  track: Track;
  isPlaying: boolean;
  positionSeconds: number;
  durationSeconds: number;
  onTogglePlayPause: () => void;
  onExpand: () => void;
}

export function MobileMiniPlayer({
  track,
  isPlaying,
  positionSeconds,
  durationSeconds,
  onTogglePlayPause,
  onExpand,
}: MobileMiniPlayerProps) {
  const effectiveDuration = durationSeconds || track.duration || 0;
  const progress =
    effectiveDuration > 0
      ? Math.max(0, Math.min(1, positionSeconds / effectiveDuration))
      : 0;

  return (
    <motion.div
      data-testid="mobile-mini-player"
      drag="y"
      dragConstraints={{ top: -120, bottom: 0 }}
      dragElastic={{ top: 0.45, bottom: 0.08 }}
      dragSnapToOrigin
      onDragEnd={(_, info) => {
        if (info.offset.y < -48 || info.velocity.y < -320) {
          onExpand();
        }
      }}
      className="fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 overflow-hidden rounded-xl border border-subtle bg-elevated/95 shadow-2xl backdrop-blur-md md:hidden"
    >
      <div className="flex min-h-[60px] items-center gap-2 pr-1 pl-2">
        <button
          type="button"
          onClick={onExpand}
          aria-label={`Open Now Playing: ${track.title}`}
          className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-1 text-left focus-visible:outline-2 focus-visible:outline-accent"
        >
          <CoverArt
            src={track.coverArtUrl}
            alt={`${track.album} cover`}
            kind="track"
            className="h-11 w-11 shrink-0 rounded-lg"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] leading-tight font-medium text-primary">
              {track.title}
            </p>
            <p className="truncate text-[12px] text-secondary">{track.artist}</p>
          </div>
        </button>

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onTogglePlayPause();
          }}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-primary transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
        >
          {isPlaying ? (
            <Pause className="h-6 w-6 fill-current" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Play className="ml-0.5 h-6 w-6 fill-current" strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Composite-only progress bar */}
      <div className="h-[2px] w-full bg-hover" aria-hidden="true">
        <div
          className="h-full w-full origin-left bg-accent"
          style={{ transform: `scaleX(${progress})` }}
        />
      </div>
    </motion.div>
  );
}
