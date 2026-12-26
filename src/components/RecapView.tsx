import {
  AlertCircle,
  Play,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { formatCount } from '../lib/format';
import type { ListeningRecap, Track } from '../lib/ports';
import {
  formatListeningTime,
  formatRecapMonth,
  isAnnualRecapReady,
  isMonthlyRecapFinalized,
} from '../lib/recap';
import { cn } from '../lib/utils';
import { useBackendBridge } from '../providers/usePorts';
import { CoverArt } from './CoverArt';
import { Button } from './ui/button';

export interface RecapViewProps {
  onPlayTracks: (tracks: Track[], startIndex?: number) => void;
  onSelectArtist: (artist: { id: string; name: string }) => void;
  onSelectAlbum: (album: { id: string; name: string }) => void;
}

type RecapMode = 'monthly' | 'annual';

export function RecapView({
  onPlayTracks,
  onSelectArtist,
  onSelectAlbum,
}: RecapViewProps) {
  const backend = useBackendBridge();
  const now = useMemo(() => new Date(), []);
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;

  const [mode, setMode] = useState<RecapMode>('monthly');
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [reloadToken, setReloadToken] = useState(0);

  const monthParam = mode === 'monthly' ? selectedMonth : null;
  const requestKey = `${mode}:${selectedYear}:${monthParam ?? 'all'}:${reloadToken}`;

  const [result, setResult] = useState<{
    key: string;
    recap: ListeningRecap | null;
    error: string | null;
  }>({ key: '', recap: null, error: null });

  const loading = result.key !== requestKey;
  const recap = loading ? null : result.recap;
  const error = loading ? null : result.error;

  useEffect(() => {
    let cancelled = false;
    backend
      .getListeningRecap(selectedYear, monthParam)
      .then((data) => {
        if (!cancelled) {
          setResult({ key: requestKey, recap: data, error: null });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setResult({
            key: requestKey,
            recap: null,
            error:
              err instanceof Error ? err.message : 'Unable to load Recap',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [backend, monthParam, requestKey, selectedYear]);

  const monthOptions = useMemo(() => {
    const seen = new Map<string, { year: number; month: number }>();
    seen.set(`${currentYear}-${currentMonth}`, {
      year: currentYear,
      month: currentMonth,
    });
    for (const opt of recap?.availableMonths ?? []) {
      if (opt.month) {
        seen.set(`${opt.year}-${opt.month}`, {
          year: opt.year,
          month: opt.month,
        });
      }
    }
    if (!seen.has(`${selectedYear}-${selectedMonth}`)) {
      seen.set(`${selectedYear}-${selectedMonth}`, {
        year: selectedYear,
        month: selectedMonth,
      });
    }
    return [...seen.values()].sort(
      (a, b) => b.year - a.year || b.month - a.month,
    );
  }, [currentMonth, currentYear, recap?.availableMonths, selectedMonth, selectedYear]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>([currentYear, selectedYear]);
    for (const y of recap?.availableYears ?? []) {
      set.add(y);
    }
    return [...set].sort((a, b) => b - a);
  }, [currentYear, recap?.availableYears, selectedYear]);

  const periodLabel =
    mode === 'monthly'
      ? formatRecapMonth(selectedYear, selectedMonth)
      : `${selectedYear}`;

  const statusBadge =
    mode === 'monthly'
      ? isMonthlyRecapFinalized(selectedYear, selectedMonth, now)
        ? 'Finalized'
        : 'Live · In progress'
      : isAnnualRecapReady(selectedYear, now)
        ? 'Year in Review Ready'
        : 'Live · Year so far';

  const topTracks = recap?.topTracks ?? [];
  const topArtists = recap?.topArtists ?? [];
  const topAlbums = recap?.topAlbums ?? [];

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[28px]">
            Recap
          </h1>
          <p className="text-sm text-secondary">
            Your listening summary stored locally on this device.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Recap period mode"
            className="flex items-center gap-1 rounded-full border border-subtle bg-elevated p-1"
          >
            {(['monthly', 'annual'] as const).map((tab) => {
              const active = mode === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(tab)}
                  className={cn(
                    'min-h-10 cursor-pointer rounded-full px-4 text-sm font-medium transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent md:min-h-9',
                    active
                      ? 'bg-accent text-canvas'
                      : 'text-secondary hover:text-primary',
                  )}
                >
                  {tab === 'monthly' ? 'Monthly' : 'Annual'}
                </button>
              );
            })}
          </div>

          {mode === 'monthly' ? (
            <select
              aria-label="Select month"
              value={`${selectedYear}-${selectedMonth}`}
              onChange={(event) => {
                const [y, m] = event.target.value.split('-').map(Number);
                if (y && m) {
                  setSelectedYear(y);
                  setSelectedMonth(m);
                }
              }}
              className="min-h-12 cursor-pointer rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary focus-visible:outline-2 focus-visible:outline-accent md:min-h-10"
            >
              {monthOptions.map((opt) => (
                <option
                  key={`${opt.year}-${opt.month}`}
                  value={`${opt.year}-${opt.month}`}
                >
                  {formatRecapMonth(opt.year, opt.month)}
                </option>
              ))}
            </select>
          ) : (
            <select
              aria-label="Select year"
              value={selectedYear}
              onChange={(event) => setSelectedYear(Number(event.target.value))}
              className="min-h-12 cursor-pointer rounded-xl border border-subtle bg-elevated px-3 text-sm text-primary tabular-nums focus-visible:outline-2 focus-visible:outline-accent md:min-h-10"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}
        </div>
      </header>

      {loading && (
        <div
          aria-label={`Loading ${periodLabel} Recap`}
          className="h-44 rounded-2xl border border-subtle bg-surface"
        />
      )}

      {!loading && error && (
        <div
          role="alert"
          className="flex flex-col items-start gap-4 rounded-2xl border border-subtle bg-surface p-6"
        >
          <div className="flex items-center gap-3">
            <AlertCircle
              className="h-5 w-5 shrink-0 text-status-error"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div>
              <h2 className="text-[16px] font-semibold text-primary">
                Unable to load Recap
              </h2>
              <p className="text-sm text-secondary">{error}</p>
            </div>
          </div>
          <Button
            variant="primary"
            onClick={() => setReloadToken((n) => n + 1)}
            className="min-h-12 md:min-h-10"
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            Retry
          </Button>
        </div>
      )}

      {!loading && !error && recap && (
        <>
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative overflow-hidden rounded-2xl border border-subtle bg-surface p-5 sm:p-6"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-20 -right-20 h-60 w-60 rounded-full bg-accent/20 blur-3xl"
            />
            <div className="relative z-10 flex flex-col gap-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent">
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    {statusBadge}
                  </span>
                  <h2 className="text-[26px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[34px] md:font-extrabold">
                    {periodLabel}
                  </h2>
                </div>

                <Button
                  variant="primary"
                  disabled={topTracks.length === 0}
                  onClick={() =>
                    onPlayTracks(
                      topTracks.map((item) => item.track),
                      0,
                    )
                  }
                  aria-label="Play Top Tracks"
                  className="min-h-12 px-5 md:min-h-11"
                >
                  <Play
                    className="h-4 w-4 fill-current"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Play Top Tracks
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-subtle bg-elevated p-4">
                  <p className="text-xs font-medium text-secondary">
                    Listening Time
                  </p>
                  <p className="mt-1 text-xl font-bold text-primary tabular-nums md:text-2xl">
                    {formatListeningTime(recap.totalSeconds)}
                  </p>
                </div>
                <div className="rounded-xl border border-subtle bg-elevated p-4">
                  <p className="text-xs font-medium text-secondary">
                    Tracks Played
                  </p>
                  <p className="mt-1 text-xl font-bold text-primary tabular-nums md:text-2xl">
                    {recap.totalPlays}
                  </p>
                </div>
                <div className="rounded-xl border border-subtle bg-elevated p-4">
                  <p className="text-xs font-medium text-secondary">
                    Unique Artists
                  </p>
                  <p className="mt-1 text-xl font-bold text-primary tabular-nums md:text-2xl">
                    {recap.uniqueArtists}
                  </p>
                </div>
                <div className="rounded-xl border border-subtle bg-elevated p-4">
                  <p className="text-xs font-medium text-secondary">
                    Longest Streak
                  </p>
                  <p className="mt-1 text-xl font-bold text-primary tabular-nums md:text-2xl">
                    {recap.longestStreakDays === 1
                      ? '1 day'
                      : `${recap.longestStreakDays} days`}
                  </p>
                </div>
              </div>
            </div>
          </motion.section>

          {recap.totalPlays === 0 ? (
            <div className="rounded-2xl border border-subtle bg-surface p-6 text-sm text-secondary">
              No listening history for {periodLabel} yet. Play a few Tracks past
              the scrobble mark and check back to see your live Recap.
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-3">
              <section aria-labelledby="recap-top-tracks" className="space-y-3">
                <h3
                  id="recap-top-tracks"
                  className="text-[18px] font-semibold text-primary"
                >
                  Top Tracks
                </h3>
                <ol className="space-y-2">
                  {topTracks.map((item, index) => (
                    <li key={item.track.id}>
                      <button
                        type="button"
                        onClick={() =>
                          onPlayTracks(
                            topTracks.map((t) => t.track),
                            index,
                          )
                        }
                        className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 text-left transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <span className="w-5 shrink-0 text-center text-sm font-bold text-accent tabular-nums">
                          {index + 1}
                        </span>
                        <CoverArt
                          src={item.track.coverArtUrl}
                          alt={item.track.album}
                          kind="track"
                          className="h-10 w-10 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-primary">
                            {item.track.title}
                          </p>
                          <p className="truncate text-xs text-secondary">
                            {item.track.artist}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-muted tabular-nums">
                          {formatCount(item.playCount, 'play')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>

              <section aria-labelledby="recap-top-artists" className="space-y-3">
                <h3
                  id="recap-top-artists"
                  className="text-[18px] font-semibold text-primary"
                >
                  Top Artists
                </h3>
                <ol className="space-y-2">
                  {topArtists.map((artist, index) => (
                    <li key={`${artist.id ?? artist.name}-${index}`}>
                      <button
                        type="button"
                        disabled={!artist.id}
                        onClick={() => {
                          if (artist.id) {
                            onSelectArtist({
                              id: artist.id,
                              name: artist.name,
                            });
                          }
                        }}
                        className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 text-left transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:hover:bg-elevated"
                      >
                        <span className="w-5 shrink-0 text-center text-sm font-bold text-accent tabular-nums">
                          {index + 1}
                        </span>
                        <CoverArt
                          src={artist.coverArtUrl}
                          alt={artist.name}
                          kind="artist"
                          className="h-10 w-10 shrink-0"
                        />
                        <p className="min-w-0 flex-1 truncate text-sm font-medium text-primary">
                          {artist.name}
                        </p>
                        <span className="shrink-0 text-xs text-muted tabular-nums">
                          {formatCount(artist.playCount, 'play')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>

              <section aria-labelledby="recap-top-albums" className="space-y-3">
                <h3
                  id="recap-top-albums"
                  className="text-[18px] font-semibold text-primary"
                >
                  Top Albums
                </h3>
                <ol className="space-y-2">
                  {topAlbums.map((album, index) => (
                    <li key={`${album.id ?? album.name}-${index}`}>
                      <button
                        type="button"
                        disabled={!album.id}
                        onClick={() => {
                          if (album.id) {
                            onSelectAlbum({ id: album.id, name: album.name });
                          }
                        }}
                        className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-xl border border-subtle bg-elevated px-3 py-2 text-left transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:hover:bg-elevated"
                      >
                        <span className="w-5 shrink-0 text-center text-sm font-bold text-accent tabular-nums">
                          {index + 1}
                        </span>
                        <CoverArt
                          src={album.coverArtUrl}
                          alt={album.name}
                          kind="album"
                          className="h-10 w-10 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-primary">
                            {album.name}
                          </p>
                          <p className="truncate text-xs text-secondary">
                            {album.artist}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-muted tabular-nums">
                          {formatCount(album.playCount, 'play')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          )}
        </>
      )}
    </section>
  );
}
