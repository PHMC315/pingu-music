import { ArrowLeft, Disc3, ListMusic, Search, User } from 'lucide-react';
import type { AppRoute } from '../store/useAppStore';
import { Button } from './ui/button';

export interface PlaceholderViewProps {
  route: Exclude<AppRoute, { view: 'home' } | { view: 'library' }>;
  onBack: () => void;
}

export function PlaceholderView({ route, onBack }: PlaceholderViewProps) {
  const meta =
    route.view === 'search'
      ? {
          icon: Search,
          title: 'Search',
          description:
            'Search across Tracks, Albums, and Artists is coming soon.',
        }
      : route.view === 'album'
        ? {
            icon: Disc3,
            title: route.title,
            description: 'Album detail view is coming soon.',
          }
        : route.view === 'artist'
          ? {
              icon: User,
              title: route.name,
              description: 'Artist detail view is coming soon.',
            }
          : {
              icon: ListMusic,
              title: route.name,
              description: 'Playlist detail view is coming soon.',
            };

  const Icon = meta.icon;

  return (
    <section className="flex flex-col items-start gap-6">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-elevated text-accent">
          <Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h1 className="truncate text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[28px]">
            {meta.title}
          </h1>
          <p className="text-sm text-secondary">{meta.description}</p>
        </div>
      </div>

      <Button variant="surface" onClick={onBack} className="min-h-12 md:min-h-10">
        <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        Go back
      </Button>
    </section>
  );
}
