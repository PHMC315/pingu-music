import { Disc3, ListMusic, Music2, User } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/utils';

export type CoverArtKind = 'album' | 'artist' | 'playlist' | 'track';

export interface CoverArtProps {
  src?: string;
  alt: string;
  kind?: CoverArtKind;
  className?: string;
}

export function CoverArt({ src, alt, kind = 'album', className }: CoverArtProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;

  const Icon =
    kind === 'artist'
      ? User
      : kind === 'playlist'
        ? ListMusic
        : kind === 'track'
          ? Music2
          : Disc3;

  return (
    <div
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden bg-elevated text-muted',
        kind === 'artist' ? 'rounded-full' : 'rounded-lg',
        className,
      )}
    >
      {showImage ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(src ?? null)}
          className="h-full w-full object-cover"
        />
      ) : (
        <Icon className="h-1/3 w-1/3 max-h-10 max-w-10" strokeWidth={1.75} aria-hidden="true" />
      )}
    </div>
  );
}
