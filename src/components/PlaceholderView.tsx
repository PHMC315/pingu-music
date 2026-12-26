import { ArrowLeft, Search } from 'lucide-react';
import { Button } from './ui/button';

export interface PlaceholderViewProps {
  onBack: () => void;
}

export function PlaceholderView({ onBack }: PlaceholderViewProps) {
  return (
    <section className="flex flex-col items-start gap-6">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-elevated text-accent">
          <Search className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[28px]">
            Search
          </h1>
          <p className="text-sm text-secondary">
            Search across Tracks, Albums, and Artists is coming soon.
          </p>
        </div>
      </div>

      <Button variant="surface" onClick={onBack} className="min-h-12 md:min-h-10">
        <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        Go back
      </Button>
    </section>
  );
}
