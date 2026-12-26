import { Slider } from '@base-ui/react/slider';
import { cn } from '../lib/utils';

export interface PlayerSliderProps {
  value: number;
  min?: number;
  max: number;
  step?: number;
  label: string;
  valueText?: string;
  disabled?: boolean;
  onValueChange: (value: number) => void;
  className?: string;
}

export function PlayerSlider({
  value,
  min = 0,
  max,
  step = 1,
  label,
  valueText,
  disabled = false,
  onValueChange,
  className,
}: PlayerSliderProps) {
  const safeMax = Number.isFinite(max) && max > min ? max : min + 1;
  const safeValue = Math.max(min, Math.min(value, safeMax));

  return (
    <Slider.Root
      value={safeValue}
      min={min}
      max={safeMax}
      step={step}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === 'number') {
          onValueChange(next);
        }
      }}
      className={cn('group relative flex w-full touch-none items-center select-none', className)}
    >
      <Slider.Control className="flex min-h-12 w-full cursor-pointer items-center py-4 md:min-h-0 md:py-2">
        <Slider.Track className="relative h-1 w-full rounded-full bg-hover">
          <Slider.Indicator className="h-full rounded-full bg-accent" />
          <Slider.Thumb
            getAriaLabel={() => label}
            aria-valuetext={valueText}
            className="h-3.5 w-3.5 rounded-full bg-primary opacity-100 shadow transition-opacity md:h-3 md:w-3 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
}
