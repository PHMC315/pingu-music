import { Disc3 } from 'lucide-react';
import { motion } from 'motion/react';
import { type ReactNode, useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { AlbumDetailView } from './components/AlbumDetailView';
import { AppShell } from './components/AppShell';
import { ArtistDetailView } from './components/ArtistDetailView';
import { DesktopPlayerBar } from './components/DesktopPlayerBar';
import { HomeView } from './components/HomeView';
import { LibraryView } from './components/LibraryView';
import { MobileMiniPlayer } from './components/MobileMiniPlayer';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { PlaylistDetailView } from './components/PlaylistDetailView';
import { QueueDrawer } from './components/QueueDrawer';
import { SearchView } from './components/SearchView';
import { ServerSetupForm } from './components/ServerSetupForm';
import { usePlayerController } from './hooks/usePlayerController';
import type { Playlist, Track } from './lib/ports';
import { useBackendBridge } from './providers/usePorts';
import { type AppRoute, useAppStore } from './store/useAppStore';
import { getActiveTrack, usePlayerStore } from './store/usePlayerStore';

export interface AppProps {
  onPlayTrack?: (track: Track) => void;
  trackActionSlot?: (track: Track) => ReactNode;
}

export function App({ onPlayTrack, trackActionSlot }: AppProps = {}) {
  const backend = useBackendBridge();
  const serverStatus = useAppStore((s) => s.serverStatus);
  const checkingServer = useAppStore((s) => s.checkingServer);
  const editingServer = useAppStore((s) => s.editingServer);
  const history = useAppStore((s) => s.history);
  const historyIndex = useAppStore((s) => s.historyIndex);
  const libraryFilter = useAppStore((s) => s.libraryFilter);
  const homeData = useAppStore((s) => s.homeData);
  const homeSyncing = useAppStore((s) => s.homeSyncing);
  const homeError = useAppStore((s) => s.homeError);
  const libraryData = useAppStore((s) => s.libraryData);
  const librarySyncing = useAppStore((s) => s.librarySyncing);
  const libraryError = useAppStore((s) => s.libraryError);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const searchFocusNonce = useAppStore((s) => s.searchFocusNonce);

  const setServerStatus = useAppStore((s) => s.setServerStatus);
  const setCheckingServer = useAppStore((s) => s.setCheckingServer);
  const setEditingServer = useAppStore((s) => s.setEditingServer);
  const navigate = useAppStore((s) => s.navigate);
  const goBack = useAppStore((s) => s.goBack);
  const goForward = useAppStore((s) => s.goForward);
  const setLibraryFilter = useAppStore((s) => s.setLibraryFilter);
  const setHomeData = useAppStore((s) => s.setHomeData);
  const setHomeSyncing = useAppStore((s) => s.setHomeSyncing);
  const setHomeError = useAppStore((s) => s.setHomeError);
  const setLibraryData = useAppStore((s) => s.setLibraryData);
  const setLibrarySyncing = useAppStore((s) => s.setLibrarySyncing);
  const setLibraryError = useAppStore((s) => s.setLibraryError);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const requestSearchFocus = useAppStore((s) => s.requestSearchFocus);
  const resetBrowseState = useAppStore((s) => s.resetBrowseState);

  const playerQueue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const quality = usePlayerStore((s) => s.quality);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const volume = usePlayerStore((s) => s.volume);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const positionSeconds = usePlayerStore((s) => s.positionSeconds);
  const durationSeconds = usePlayerStore((s) => s.durationSeconds);
  const queueOpen = usePlayerStore((s) => s.queueOpen);
  const nowPlayingOpen = usePlayerStore((s) => s.nowPlayingOpen);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const setNowPlayingOpen = usePlayerStore((s) => s.setNowPlayingOpen);
  const activeTrack = getActiveTrack({ queue: playerQueue, currentIndex });

  const player = usePlayerController(Boolean(serverStatus?.configured));

  const syncGenRef = useRef(0);
  const initialSyncDoneRef = useRef(false);

  const syncHome = useCallback(
    async (readCache: boolean) => {
      const gen = syncGenRef.current;
      setHomeSyncing(true);
      setHomeError(null);

      if (readCache) {
        try {
          const cached = await backend.getCachedHome();
          if (gen === syncGenRef.current && cached) {
            setHomeData(cached);
          }
        } catch {
          // Cache read failures are non-fatal; continue to live Server refresh.
        }
      }

      try {
        const fresh = await backend.refreshHome();
        if (gen === syncGenRef.current) {
          setHomeData(fresh);
          setHomeError(null);
        }
      } catch (err) {
        if (gen === syncGenRef.current) {
          const message =
            err instanceof Error ? err.message : 'Unable to reach Server';
          setHomeError(message);
        }
      } finally {
        if (gen === syncGenRef.current) {
          setHomeSyncing(false);
        }
      }
    },
    [backend, setHomeData, setHomeError, setHomeSyncing],
  );

  const syncLibrary = useCallback(
    async (readCache: boolean) => {
      const gen = syncGenRef.current;
      setLibrarySyncing(true);
      setLibraryError(null);

      if (readCache) {
        try {
          const cached = await backend.getCachedLibrary();
          if (gen === syncGenRef.current && cached) {
            setLibraryData(cached);
          }
        } catch {
          // Cache read failures are non-fatal; continue to live Server refresh.
        }
      }

      try {
        const fresh = await backend.refreshLibrary();
        if (gen === syncGenRef.current) {
          setLibraryData(fresh);
          setLibraryError(null);
        }
      } catch (err) {
        if (gen === syncGenRef.current) {
          const message =
            err instanceof Error ? err.message : 'Unable to reach Server';
          setLibraryError(message);
        }
      } finally {
        if (gen === syncGenRef.current) {
          setLibrarySyncing(false);
        }
      }
    },
    [backend, setLibraryData, setLibraryError, setLibrarySyncing],
  );

  const checkServer = useCallback(
    async (notify = false) => {
      setCheckingServer(true);
      try {
        const status = await backend.getServerStatus();
        setServerStatus(status);
        if (notify) {
          if (status.connected) {
            toast.success('Connected to Server');
          } else {
            toast.error(status.error ?? 'Server unavailable');
          }
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to reach Server';
        setServerStatus({ connected: false, configured: true, error: message });
        if (notify) {
          toast.error(message);
        }
      } finally {
        setCheckingServer(false);
      }
    },
    [backend, setCheckingServer, setServerStatus],
  );

  useEffect(() => {
    void checkServer(false);
  }, [checkServer]);

  useEffect(() => {
    if (!serverStatus?.configured) {
      initialSyncDoneRef.current = false;
      return;
    }
    if (!initialSyncDoneRef.current) {
      initialSyncDoneRef.current = true;
      void syncHome(true);
      void syncLibrary(true);
    }
  }, [serverStatus?.configured, syncHome, syncLibrary]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        navigate({ view: 'search' });
        requestSearchFocus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, requestSearchFocus]);

  const handleNavigate = useCallback(
    (route: AppRoute) => {
      navigate(route);
      if (route.view === 'search') {
        requestSearchFocus();
      }
    },
    [navigate, requestSearchFocus],
  );

  const showSetup =
    serverStatus !== null && (!serverStatus.configured || editingServer);

  const currentRoute = history[historyIndex] ?? { view: 'home' as const };
  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex < history.length - 1;

  const handleSelectAlbum = useCallback(
    (album: { id: string; name: string }) => {
      navigate({ view: 'album', id: album.id, title: album.name });
    },
    [navigate],
  );

  const handleSelectArtist = useCallback(
    (artist: { id: string; name: string }) => {
      navigate({ view: 'artist', id: artist.id, name: artist.name });
    },
    [navigate],
  );

  const handleSelectPlaylist = useCallback(
    (playlist: Playlist) => {
      navigate({ view: 'playlist', id: playlist.id, name: playlist.name });
    },
    [navigate],
  );

  if (serverStatus === null || showSetup) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 py-10 text-primary sm:px-6 sm:py-12">
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-lg rounded-2xl border border-subtle bg-surface p-6 sm:p-8"
        >
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Disc3 className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary sm:text-[28px]">
                Pingu Music
              </h1>
              <p className="text-sm text-secondary">
                {showSetup
                  ? 'Connect to your Navidrome Server'
                  : 'Personal Navidrome streaming client'}
              </p>
            </div>
          </div>

          {serverStatus === null ? (
            <div className="flex items-center gap-3 rounded-xl border border-subtle bg-elevated p-4 text-sm text-secondary">
              <span
                className="h-2 w-2 rounded-full bg-muted"
                aria-hidden="true"
              />
              Checking Server…
            </div>
          ) : (
            <ServerSetupForm
              initialUrl={serverStatus.url ?? ''}
              initialUsername={serverStatus.username ?? ''}
              isEditing={serverStatus.configured}
              onSaved={(status) => {
                const switchedServer =
                  status.url !== serverStatus.url ||
                  status.username !== serverStatus.username;
                if (switchedServer) {
                  syncGenRef.current += 1;
                  resetBrowseState();
                  player.resetPlayback();
                  initialSyncDoneRef.current = false;
                }
                setServerStatus(status);
                setEditingServer(false);
              }}
              onCleared={(status) => {
                syncGenRef.current += 1;
                resetBrowseState();
                player.resetPlayback();
                initialSyncDoneRef.current = false;
                setServerStatus(status);
                setEditingServer(false);
              }}
              onCancel={
                serverStatus.configured
                  ? () => setEditingServer(false)
                  : undefined
              }
            />
          )}
        </motion.section>
      </main>
    );
  }

  return (
    <>
      <AppShell
        route={currentRoute}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        serverStatus={serverStatus}
        checkingServer={checkingServer}
        playlists={libraryData?.playlists ?? []}
        hasPlayer={activeTrack !== null}
        onNavigate={handleNavigate}
        onBack={goBack}
        onForward={goForward}
        onEditServer={() => setEditingServer(true)}
        onReconnectServer={() => void checkServer(true)}
      >
        {currentRoute.view === 'home' ? (
          <HomeView
            data={homeData}
            syncing={homeSyncing}
            error={homeError}
            onRetry={() => void syncHome(false)}
            onSelectAlbum={handleSelectAlbum}
          />
        ) : currentRoute.view === 'search' ? (
          <SearchView
            query={searchQuery}
            focusNonce={searchFocusNonce}
            onQueryChange={setSearchQuery}
            onSelectAlbum={handleSelectAlbum}
            onSelectArtist={handleSelectArtist}
            onPlayTrack={(track) => {
              onPlayTrack?.(track);
              void player.playTrack(track);
            }}
          />
        ) : currentRoute.view === 'library' ? (
          <LibraryView
            data={libraryData}
            filter={libraryFilter}
            syncing={librarySyncing}
            error={libraryError}
            onFilterChange={setLibraryFilter}
            onRetry={() => void syncLibrary(false)}
            onSelectAlbum={handleSelectAlbum}
            onSelectArtist={handleSelectArtist}
            onSelectPlaylist={handleSelectPlaylist}
          />
        ) : currentRoute.view === 'album' ? (
          <AlbumDetailView
            albumId={currentRoute.id}
            initialTitle={currentRoute.title}
            onBack={goBack}
            onSelectArtist={handleSelectArtist}
            onPlayAlbum={(detail, startIndex = 0) => {
              const track = detail.tracks[startIndex];
              if (track) {
                onPlayTrack?.(track);
              }
              void player.playTracks(detail.tracks, startIndex);
            }}
          />
        ) : currentRoute.view === 'artist' ? (
          <ArtistDetailView
            artistId={currentRoute.id}
            initialName={currentRoute.name}
            onBack={goBack}
            onSelectAlbum={handleSelectAlbum}
            onPlayArtist={(detail, startIndex = 0) => {
              const track = detail.topTracks[startIndex];
              if (track) {
                onPlayTrack?.(track);
              }
              void player.playTracks(detail.topTracks, startIndex);
            }}
          />
        ) : (
          <PlaylistDetailView
            playlistId={currentRoute.id}
            initialName={currentRoute.name}
            onBack={goBack}
            onSelectArtist={handleSelectArtist}
            onSelectAlbum={handleSelectAlbum}
            onPlayPlaylist={(detail, startIndex = 0) => {
              const track = detail.tracks[startIndex];
              if (track) {
                onPlayTrack?.(track);
              }
              void player.playTracks(detail.tracks, startIndex);
            }}
          />
        )}
      </AppShell>

      {activeTrack && (
        <>
          <DesktopPlayerBar
            track={activeTrack}
            isPlaying={isPlaying}
            positionSeconds={positionSeconds}
            durationSeconds={durationSeconds}
            quality={quality}
            shuffle={shuffle}
            repeat={repeat}
            volume={volume}
            queueOpen={queueOpen}
            onTogglePlayPause={() => void player.togglePlayPause()}
            onPrevious={() => void player.previous()}
            onNext={() => void player.next(true)}
            onSeek={(pos) => void player.seek(pos)}
            onToggleShuffle={player.toggleShuffle}
            onCycleRepeat={player.cycleRepeat}
            onToggleQuality={() => void player.toggleQuality()}
            onToggleQueue={() => setQueueOpen(!queueOpen)}
            onVolumeChange={player.setVolume}
            trackActionSlot={trackActionSlot}
          />

          <MobileMiniPlayer
            track={activeTrack}
            isPlaying={isPlaying}
            positionSeconds={positionSeconds}
            durationSeconds={durationSeconds}
            onTogglePlayPause={() => void player.togglePlayPause()}
            onExpand={() => setNowPlayingOpen(true)}
          />

          <NowPlayingSheet
            open={nowPlayingOpen}
            track={activeTrack}
            isPlaying={isPlaying}
            positionSeconds={positionSeconds}
            durationSeconds={durationSeconds}
            quality={quality}
            shuffle={shuffle}
            repeat={repeat}
            onClose={() => setNowPlayingOpen(false)}
            onTogglePlayPause={() => void player.togglePlayPause()}
            onPrevious={() => void player.previous()}
            onNext={() => void player.next(true)}
            onSeek={(pos) => void player.seek(pos)}
            onToggleShuffle={player.toggleShuffle}
            onCycleRepeat={player.cycleRepeat}
            onToggleQuality={() => void player.toggleQuality()}
            onOpenQueue={() => setQueueOpen(true)}
            trackActionSlot={trackActionSlot}
          />
        </>
      )}

      <QueueDrawer
        open={queueOpen}
        queue={playerQueue}
        currentIndex={currentIndex}
        onOpenChange={setQueueOpen}
        onJumpTo={(index) => void player.jumpToQueueIndex(index)}
        onRemove={(index) => void player.removeFromQueue(index)}
        onMove={player.moveInQueue}
      />
    </>
  );
}
