import type { Album } from '../lib/ports';
import { CoverArt } from './CoverArt';

export interface AlbumCardProps {
  album: Album;
  onSelect: (album: Album) => void;
}

export function AlbumCard({ album, onSelect }: AlbumCardProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(album)}
      className="group flex w-full cursor-pointer flex-col gap-2.5 rounded-xl border border-subtle bg-elevated p-3 text-left transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <CoverArt
        src={album.coverArtUrl}
        alt={`${album.name} cover`}
        kind="album"
        className="aspect-square w-full"
      />
      <div className="min-w-0 space-y-0.5">
        <p className="truncate text-[14px] leading-[1.4] font-medium text-primary">
          {album.name}
        </p>
        <p className="truncate text-[13px] font-normal text-secondary">
          {album.artist}
        </p>
      </div>
    </button>
  );
}
