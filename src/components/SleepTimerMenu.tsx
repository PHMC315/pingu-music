import { Menu } from '@base-ui/react/menu';
import { Moon, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '../lib/utils';
import type { SleepTimerMode } from '../store/usePlayerStore';

export interface SleepTimerMenuProps {
  mode: SleepTimerMode;
  endsAt: number | null;
  onSetMinutes: (minutes: number) => void;
  onSetEndOfTrack: () => void;
  onClear: () => void;
  compact?: boolean;
}

const PRESET_MINUTES = [15, 30, 45, 60] as const;

export function SleepTimerMenu({
  mode,
  endsAt,
  onSetMinutes,
  onSetEndOfTrack,
  onClear,
  compact = false,
}: SleepTimerMenuProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (mode !== 'duration' || endsAt === null) {
      return;
    }
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [mode, endsAt]);

  const active = mode !== 'off';
  const remainingMinutes =
    mode === 'duration' && endsAt !== null
      ? Math.max(1, Math.ceil((endsAt - nowMs) / 60_000))
      : null;
  const badgeText =
    mode === 'end-of-track'
      ? 'End'
      : remainingMinutes !== null
        ? `${remainingMinutes}m`
        : null;

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={
          badgeText ? `Sleep timer (${badgeText} remaining)` : 'Sleep timer'
        }
        className={cn(
          'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
          compact ? 'h-9 px-2' : 'min-h-12 min-w-12 rounded-full px-2.5',
          active
            ? 'bg-accent-soft text-accent'
            : 'text-secondary hover:bg-hover hover:text-primary',
        )}
      >
        <Moon
          className={compact ? 'h-4 w-4' : 'h-5 w-5'}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        {badgeText && (
          <span className="text-[11px] font-semibold tabular-nums">
            {badgeText}
          </span>
        )}
      </Menu.Trigger>

      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" className="z-50">
          <Menu.Popup className="min-w-[190px] rounded-xl border border-subtle bg-elevated p-1.5 text-sm text-primary shadow-2xl outline-none">
            <Menu.Group>
              <Menu.GroupLabel className="px-2.5 py-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
                Sleep timer
              </Menu.GroupLabel>
              {PRESET_MINUTES.map((mins) => (
                <Menu.Item
                  key={mins}
                  onClick={() => {
                    setNowMs(Date.now());
                    onSetMinutes(mins);
                  }}
                  className="flex min-h-12 cursor-pointer items-center rounded-lg px-2.5 py-1.5 text-sm text-primary tabular-nums outline-none data-[highlighted]:bg-hover sm:min-h-10"
                >
                  {mins} minutes
                </Menu.Item>
              ))}
              <Menu.Item
                onClick={onSetEndOfTrack}
                className="flex min-h-12 cursor-pointer items-center rounded-lg px-2.5 py-1.5 text-sm text-primary outline-none data-[highlighted]:bg-hover sm:min-h-10"
              >
                End of Track
              </Menu.Item>
            </Menu.Group>

            {active && (
              <>
                <Menu.Separator className="my-1 h-px bg-subtle" />
                <Menu.Item
                  onClick={onClear}
                  className="flex min-h-12 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium text-status-error outline-none data-[highlighted]:bg-status-error/10 sm:min-h-10"
                >
                  <X className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  Turn off timer
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
