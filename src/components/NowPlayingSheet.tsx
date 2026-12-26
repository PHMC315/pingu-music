import {
  ChevronDown,
  ListMusic,
  MessageSquareQuote,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { type ReactNode, useState } from 'react';
import { formatStreamQuality, formatTime } from '../lib/format';
import type { RepeatMode, StreamQuality, Track } from '../lib/ports';
import { cn } from '../lib/utils';
import { CoverArt } from './CoverArt';
import { LyricsPanel } from './LyricsPanel';
import { PlayerSlider } from './PlayerSlider';
import { SleepTimerMenu } from './SleepTimerMenu';
import type { SleepTimerMode } from '../store/usePlayerStore';

export interface NowPlayingSheetProps {
  open: boolean;
  track: Track | null;
  isPlaying: boolean;
  positionSeconds: number;
  durationSeconds: number;
  quality: StreamQuality;
  shuffle: boolean;
  repeat: RepeatMode;
  onClose: () => void;
  onTogglePlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (positionSeconds: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleQuality: () => void;
  onOpenQueue: () => void;
  trackActionSlot?: (track: Track) => ReactNode;
  sleepTimerMode?: SleepTimerMode;
  sleepTimerEndsAt?: number | null;
  onSetSleepTimerMinutes?: (minutes: number) => void;
  onSetSleepTimerEndOfTrack?: () => void;
  onClearSleepTimer?: () => void;
}

export function NowPlayingSheet({
  open,
  track,
  isPlaying,
  positionSeconds,
  durationSeconds,
  quality,
  shuffle,
  repeat,
  onClose,
  onTogglePlayPause,
  onPrevious,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleQuality,
  onOpenQueue,
  trackActionSlot,
  sleepTimerMode = 'off',
  sleepTimerEndsAt = null,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfTrack,
  onClearSleepTimer,
}: NowPlayingSheetProps) {
  const [showLyrics, setShowLyrics] = useState(false);
  const effectiveDuration = durationSeconds || track?.duration || 0;
  const qualityBadge = formatStreamQuality(track ?? undefined, quality);
  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;
  const repeatLabel =
    repeat === 'off'
      ? 'Repeat off'
      : repeat === 'all'
        ? 'Repeat all'
        : 'Repeat one';

  return (
    <AnimatePresence>
      {open && track && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Now Playing"
          data-testid="now-playing-sheet"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ type: 'spring', stiffness: 360, damping: 36, mass: 0.9 }}
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0.05, bottom: 0.65 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 110 || info.velocity.y > 420) {
              onClose();
            }
          }}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-canvas pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] md:hidden"
        >
          {/* Ambient blurred artwork behind high-contrast scrim (>= 4.5:1) */}
          {track.coverArtUrl && (
            <div
              data-testid="now-playing-ambient-backdrop"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              <img
                src={track.coverArtUrl}
                alt=""
                className="h-full w-full scale-125 object-cover opacity-55 blur-3xl"
              />
            </div>
          )}
          <div
            data-testid="now-playing-scrim"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(14, 14, 16, 0.74) 0%, rgba(14, 14, 16, 0.88) 55%, rgba(14, 14, 16, 0.96) 100%)',
            }}
          />

          <div className="relative z-10 flex flex-1 flex-col justify-between px-5">
            {/* Drag handle + header */}
            <div className="space-y-1">
              <div className="flex justify-center pt-1 pb-2" aria-hidden="true">
                <span className="h-1 w-10 rounded-full bg-primary/25" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Now Playing"
                  className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-primary hover:bg-hover/60 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <ChevronDown className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
                </button>
                <span className="text-xs font-semibold tracking-wider text-secondary uppercase">
                  Now Playing
                </span>
                <div className="flex items-center">
                  {onSetSleepTimerMinutes && onSetSleepTimerEndOfTrack && onClearSleepTimer && (
                    <SleepTimerMenu
                      mode={sleepTimerMode}
                      endsAt={sleepTimerEndsAt}
                      onSetMinutes={onSetSleepTimerMinutes}
                      onSetEndOfTrack={onSetSleepTimerEndOfTrack}
                      onClear={onClearSleepTimer}
                    />
                  )}
                  <button
                    type="button"
                    onClick={onOpenQueue}
                    aria-label="Open Queue"
                    className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-primary hover:bg-hover/60 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <ListMusic className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {/* Artwork or Synced Lyrics */}
            {showLyrics ? (
              <div className="my-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-subtle bg-canvas/35 p-2">
                <LyricsPanel
                  trackId={track.id}
                  positionSeconds={positionSeconds}
                  onSeek={onSeek}
                  className="flex-1"
                />
              </div>
            ) : (
              <div className="my-4 flex items-center justify-center">
                <CoverArt
                  src={track.coverArtUrl}
                  alt={`${track.album} cover`}
                  kind="album"
                  className="aspect-square w-full max-w-[320px] rounded-2xl shadow-2xl"
                />
              </div>
            )}

            {/* Track meta, scrubber, transport, quality toggle */}
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="truncate text-[22px] leading-tight font-bold tracking-[-0.02em] text-primary">
                    {track.title}
                  </h2>
                  <p className="truncate text-[14px] text-secondary">
                    {track.artist}
                    {track.album ? ` · ${track.album}` : ''}
                  </p>
                  {qualityBadge && (
                    <span className="mt-1 inline-flex items-center rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-accent tabular-nums">
                      {qualityBadge}
                    </span>
                  )}
                </div>
                {trackActionSlot && (
                  <div className="flex shrink-0 items-center">{trackActionSlot(track)}</div>
                )}
              </div>

              <div className="space-y-1">
                <PlayerSlider
                  value={positionSeconds}
                  min={0}
                  max={effectiveDuration}
                  step={1}
                  label="Stream position"
                  valueText={`${formatTime(positionSeconds)} of ${formatTime(effectiveDuration)}`}
                  disabled={effectiveDuration <= 0}
                  onValueChange={onSeek}
                />
                <div className="flex items-center justify-between text-xs text-secondary tabular-nums">
                  <span>{formatTime(positionSeconds)}</span>
                  <span>{formatTime(effectiveDuration)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  aria-label="Shuffle"
                  aria-pressed={shuffle}
                  className={cn(
                    'flex h-12 w-12 cursor-pointer items-center justify-center rounded-full active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
                    shuffle ? 'text-accent' : 'text-secondary',
                  )}
                >
                  <Shuffle className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onPrevious}
                  aria-label="Previous"
                  className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-primary active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <SkipBack className="h-6 w-6 fill-current" strokeWidth={1.75} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="flex h-16 w-16 cursor-pointer items-center justify-center rounded-full bg-accent text-canvas shadow-lg transition-transform duration-[120ms] ease-out hover:bg-accent-hover active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {isPlaying ? (
                    <Pause className="h-7 w-7 fill-current" strokeWidth={1.75} aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-7 w-7 fill-current" strokeWidth={1.75} aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onNext}
                  aria-label="Next"
                  className="flex h-12 w-12 cursor-pointer items-center justify-center rounded-full text-primary active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <SkipForward className="h-6 w-6 fill-current" strokeWidth={1.75} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={onCycleRepeat}
                  aria-label={repeatLabel}
                  aria-pressed={repeat !== 'off'}
                  className={cn(
                    'flex h-12 w-12 cursor-pointer items-center justify-center rounded-full active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
                    repeat !== 'off' ? 'text-accent' : 'text-secondary',
                  )}
                >
                  <RepeatIcon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowLyrics((prev) => !prev)}
                  aria-label="Toggle Lyrics"
                  aria-pressed={showLyrics}
                  className={cn(
                    'inline-flex min-h-12 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
                    showLyrics
                      ? 'border-accent/40 bg-accent-soft text-accent'
                      : 'border-subtle bg-elevated text-secondary',
                  )}
                >
                  <MessageSquareQuote className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  Lyrics
                </button>
                <button
                  type="button"
                  onClick={onToggleQuality}
                  aria-label={`Stream quality: ${quality === 'original' ? 'Original' : 'Transcoded'}. Switch quality`}
                  className={cn(
                    'inline-flex min-h-12 cursor-pointer items-center rounded-full border px-4 text-xs font-semibold transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
                    quality === 'transcoded'
                      ? 'border-accent/40 bg-accent-soft text-accent'
                      : 'border-subtle bg-elevated text-secondary',
                  )}
                >
                  {quality === 'original' ? 'Original' : 'Transcoded'}
                </button>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
