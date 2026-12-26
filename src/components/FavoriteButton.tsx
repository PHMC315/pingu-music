import { Heart } from 'lucide-react';
import { cn } from '../lib/utils';

export interface FavoriteButtonProps {
  starred: boolean;
  label: string;
  onToggle: (nextStarred: boolean) => void;
  className?: string;
}

export function FavoriteButton({
  starred,
  label,
  onToggle,
  className,
}: FavoriteButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={starred}
      aria-label={
        starred
          ? `Remove ${label} from Favorites`
          : `Add ${label} to Favorites`
      }
      onClick={(event) => {
        event.stopPropagation();
        onToggle(!starred);
      }}
      className={cn(
        'inline-flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:min-h-9 md:min-w-9',
        starred ? 'text-accent' : 'text-secondary hover:text-primary',
        className,
      )}
    >
      <Heart
        className={cn('h-5 w-5 md:h-4 md:w-4', starred && 'fill-current')}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </button>
  );
}
