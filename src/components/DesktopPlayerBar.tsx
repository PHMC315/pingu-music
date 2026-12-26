import { Dialog } from '@base-ui/react/dialog';
import {
  ListMusic,
  MessageSquareQuote,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { formatStreamQuality, formatTime } from '../lib/format';
import type { RepeatMode, StreamQuality, Track } from '../lib/ports';
import { cn } from '../lib/utils';
import { CoverArt } from './CoverArt';
import { LyricsPanel } from './LyricsPanel';
import { PlayerSlider } from './PlayerSlider';
import { SleepTimerMenu } from './SleepTimerMenu';
import type { SleepTimerMode } from '../store/usePlayerStore';

export interface DesktopPlayerBarProps {
  track: Track;
  isPlaying: boolean;
  positionSeconds: number;
  durationSeconds: number;
  quality: StreamQuality;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  queueOpen: boolean;
  onTogglePlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (positionSeconds: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleQuality: () => void;
  onToggleQueue: () => void;
  onVolumeChange: (volume: number) => void;
  trackActionSlot?: (track: Track) => ReactNode;
  sleepTimerMode?: SleepTimerMode;
  sleepTimerEndsAt?: number | null;
  onSetSleepTimerMinutes?: (minutes: number) => void;
  onSetSleepTimerEndOfTrack?: () => void;
  onClearSleepTimer?: () => void;
}

export function DesktopPlayerBar({
  track,
  isPlaying,
  positionSeconds,
  durationSeconds,
  quality,
  shuffle,
  repeat,
  volume,
  queueOpen,
  onTogglePlayPause,
  onPrevious,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleQuality,
  onToggleQueue,
  onVolumeChange,
  trackActionSlot,
  sleepTimerMode = 'off',
  sleepTimerEndsAt = null,
  onSetSleepTimerMinutes,
  onSetSleepTimerEndOfTrack,
  onClearSleepTimer,
}: DesktopPlayerBarProps) {
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const effectiveDuration = durationSeconds || track.duration || 0;
  const qualityBadge = formatStreamQuality(track, quality);
  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;
  const repeatLabel =
    repeat === 'off'
      ? 'Repeat off'
      : repeat === 'all'
        ? 'Repeat all'
        : 'Repeat one';

  return (
    <footer
      data-testid="desktop-player-bar"
      aria-label="Player controls"
      className="fixed inset-x-0 bottom-0 z-30 hidden h-[80px] items-center justify-between gap-4 border-t border-subtle bg-surface px-4 md:flex"
    >
      {/* Left: active Track info, Favorite slot, audio quality badge */}
      <div className="flex min-w-0 flex-1 max-w-[32%] items-center gap-3">
        <CoverArt
          src={track.coverArtUrl}
          alt={`${track.album} cover`}
          kind="track"
          className="h-12 w-12 shrink-0 rounded-lg"
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-[14px] leading-snug font-medium text-primary">
              {track.title}
            </p>
            {qualityBadge && (
              <span
                data-testid="player-quality-badge"
                className="inline-flex shrink-0 items-center rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold tracking-wide text-accent tabular-nums"
              >
                {qualityBadge}
              </span>
            )}
          </div>
          <p className="truncate text-[12px] text-secondary">{track.artist}</p>
        </div>
        {trackActionSlot && (
          <div className="flex shrink-0 items-center">{trackActionSlot(track)}</div>
        )}
      </div>

      {/* Center: transport controls + scrubber */}
      <div className="flex min-w-0 flex-1 max-w-xl flex-col items-center gap-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label="Shuffle"
            aria-pressed={shuffle}
            className={cn(
              'flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
              shuffle
                ? 'text-accent'
                : 'text-secondary hover:bg-hover hover:text-primary',
            )}
          >
            <Shuffle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onPrevious}
            aria-label="Previous"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-primary transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
          >
            <SkipBack className="h-4 w-4 fill-current" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-accent text-canvas transition-transform duration-[120ms] ease-out hover:bg-accent-hover active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {isPlaying ? (
              <Pause className="h-5 w-5 fill-current" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Play className="ml-0.5 h-5 w-5 fill-current" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-primary transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
          >
            <SkipForward className="h-4 w-4 fill-current" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={repeatLabel}
            aria-pressed={repeat !== 'off'}
            className={cn(
              'flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
              repeat !== 'off'
                ? 'text-accent'
                : 'text-secondary hover:bg-hover hover:text-primary',
            )}
          >
            <RepeatIcon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="flex w-full items-center gap-2">
          <span
            data-testid="player-position"
            className="w-10 shrink-0 text-right text-[11px] text-secondary tabular-nums"
          >
            {formatTime(positionSeconds)}
          </span>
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
          <span
            data-testid="player-duration"
            className="w-10 shrink-0 text-[11px] text-secondary tabular-nums"
          >
            {formatTime(effectiveDuration)}
          </span>
        </div>
      </div>

      {/* Right: Queue toggle, Quality toggle, Volume slider */}
      <div className="flex min-w-0 flex-1 max-w-[32%] items-center justify-end gap-2">
        <button
          type="button"
          onClick={onToggleQuality}
          aria-label={`Stream quality: ${quality === 'original' ? 'Original' : 'Transcoded'}. Switch quality`}
          className={cn(
            'inline-flex h-8 shrink-0 cursor-pointer items-center rounded-full border px-2.5 text-[11px] font-semibold transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
            quality === 'transcoded'
              ? 'border-accent/40 bg-accent-soft text-accent'
              : 'border-subtle bg-elevated text-secondary hover:bg-hover hover:text-primary',
          )}
        >
          {quality === 'original' ? 'Original' : 'Transcoded'}
        </button>

        {onSetSleepTimerMinutes && onSetSleepTimerEndOfTrack && onClearSleepTimer && (
          <SleepTimerMenu
            mode={sleepTimerMode}
            endsAt={sleepTimerEndsAt}
            onSetMinutes={onSetSleepTimerMinutes}
            onSetEndOfTrack={onSetSleepTimerEndOfTrack}
            onClear={onClearSleepTimer}
            compact
          />
        )}

        <button
          type="button"
          onClick={() => setLyricsOpen((prev) => !prev)}
          aria-label="Toggle Lyrics"
          aria-pressed={lyricsOpen}
          className={cn(
            'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
            lyricsOpen
              ? 'bg-accent-soft text-accent'
              : 'text-secondary hover:bg-hover hover:text-primary',
          )}
        >
          <MessageSquareQuote className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleQueue}
          aria-label="Toggle Queue"
          aria-pressed={queueOpen}
          className={cn(
            'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
            queueOpen
              ? 'bg-accent-soft text-accent'
              : 'text-secondary hover:bg-hover hover:text-primary',
          )}
        >
          <ListMusic className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </button>

        <div className="flex w-28 shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onVolumeChange(volume > 0 ? 0 : 1)}
            aria-label={volume === 0 ? 'Unmute' : 'Mute'}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-secondary hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-accent"
          >
            {volume === 0 ? (
              <VolumeX className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>
          <PlayerSlider
            value={volume}
            min={0}
            max={1}
            step={0.05}
            label="Volume"
            valueText={`${Math.round(volume * 100)}%`}
            onValueChange={onVolumeChange}
          />
        </div>
      </div>

      <Dialog.Root open={lyricsOpen} onOpenChange={setLyricsOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/55 backdrop-blur-xs" />
          <Dialog.Popup
            aria-label="Lyrics"
            className="fixed top-1/2 left-1/2 z-50 flex max-h-[75vh] w-[min(34rem,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-subtle bg-elevated p-5 text-primary shadow-2xl outline-none"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <Dialog.Title className="truncate text-lg font-bold">
                  {track.title}
                </Dialog.Title>
                <p className="truncate text-xs text-secondary">{track.artist}</p>
              </div>
              <Dialog.Close
                aria-label="Close Lyrics"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-secondary hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-accent"
              >
                <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              </Dialog.Close>
            </div>
            <LyricsPanel
              trackId={track.id}
              positionSeconds={positionSeconds}
              onSeek={onSeek}
              className="flex-1"
            />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </footer>
  );
}
