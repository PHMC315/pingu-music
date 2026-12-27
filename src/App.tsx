import { CheckCircle2, Download, Trash2 } from 'lucide-react';
import { motion } from 'motion/react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AddToPlaylistMenu } from './components/AddToPlaylistMenu';
import { AlbumDetailView } from './components/AlbumDetailView';
import { AppShell } from './components/AppShell';
import { ArtistDetailView } from './components/ArtistDetailView';
import { CreatePlaylistDialog } from './components/CreatePlaylistDialog';
import { DeletePlaylistDialog } from './components/DeletePlaylistDialog';
import { DesktopPlayerBar } from './components/DesktopPlayerBar';
import { FavoriteButton } from './components/FavoriteButton';
import { HomeView } from './components/HomeView';
import { LibraryView } from './components/LibraryView';
import { MobileMiniPlayer } from './components/MobileMiniPlayer';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { PlaylistDetailView } from './components/PlaylistDetailView';
import { QueueDrawer } from './components/QueueDrawer';
import { RecapView } from './components/RecapView';
import { SearchView } from './components/SearchView';
import { ServerSetupForm } from './components/ServerSetupForm';
import { SettingsView } from './components/SettingsView';
import { TrackOverflowMenu } from './components/TrackOverflowMenu';
import { Button } from './components/ui/button';
import { usePlayerController } from './hooks/usePlayerController';
import type {
  Album,
  Artist,
  FavoriteKind,
  FavoritesData,
  Playlist,
  Track,
  UpdateInfo,
} from './lib/ports';
import { installAppUpdate } from './lib/updater';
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
  const downloads = useAppStore((s) => s.downloads);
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
  const setDownloads = useAppStore((s) => s.setDownloads);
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
  const sleepTimerMode = usePlayerStore((s) => s.sleepTimerMode);
  const sleepTimerEndsAt = usePlayerStore((s) => s.sleepTimerEndsAt);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const setNowPlayingOpen = usePlayerStore((s) => s.setNowPlayingOpen);
  const activeTrack = getActiveTrack({ queue: playerQueue, currentIndex });

  const player = usePlayerController(Boolean(serverStatus?.configured));

  const syncGenRef = useRef(0);
  const libraryMutationGenRef = useRef(0);
  const favoriteSeqRef = useRef(0);
  const playlistSeqRef = useRef(0);
  const initialSyncDoneRef = useRef(false);
  const tempPlaylistSeqRef = useRef(0);

  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [seedTrackForPlaylist, setSeedTrackForPlaylist] = useState<Track | null>(null);
  const [playlistToDelete, setPlaylistToDelete] = useState<Playlist | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const updateCheckedRef = useRef(false);

  const formatErrorMessage = (err: unknown, fallback: string): string => {
    if (err instanceof Error && err.message.trim()) return err.message;
    if (typeof err === 'string' && err.trim()) return err;
    return fallback;
  };

  const handleCheckUpdate = useCallback(
    async (silent = false) => {
      if (!silent) {
        setCheckingUpdate(true);
      }
      try {
        const info = await backend.checkAppUpdate();
        setUpdateInfo(info);
        if (info.updateAvailable) {
          toast.info(`Update v${info.latestVersion} available — open Settings to install`);
        } else if (!silent) {
          toast.success(`You are up to date (v${info.latestVersion})`);
        }
      } catch (err) {
        if (!silent) {
          toast.error(
            formatErrorMessage(err, 'Unable to check for updates'),
          );
        }
      } finally {
        if (!silent) {
          setCheckingUpdate(false);
        }
      }
    },
    [backend],
  );

  const handleInstallUpdate = useCallback(async () => {
    if (!updateInfo?.updateAvailable) return;
    setInstallingUpdate(true);
    try {
      await installAppUpdate(updateInfo);
    } catch (err) {
      toast.error(
        formatErrorMessage(err, 'Unable to install update'),
      );
    } finally {
      setInstallingUpdate(false);
    }
  }, [updateInfo]);

  useEffect(() => {
    if (updateCheckedRef.current) return;
    updateCheckedRef.current = true;
    void handleCheckUpdate(true);
  }, [handleCheckUpdate]);

  const emptyLibrary = useMemo(
    () => ({
      albums: [] as Album[],
      artists: [] as Artist[],
      playlists: [] as Playlist[],
      favorites: { albums: [], artists: [], tracks: [] } as FavoritesData,
    }),
    [],
  );

  const favoriteAlbumIds = useMemo(
    () => new Set((libraryData?.favorites.albums ?? []).map((a) => a.id)),
    [libraryData?.favorites.albums],
  );
  const favoriteArtistIds = useMemo(
    () => new Set((libraryData?.favorites.artists ?? []).map((a) => a.id)),
    [libraryData?.favorites.artists],
  );
  const favoriteTrackIds = useMemo(
    () => new Set((libraryData?.favorites.tracks ?? []).map((t) => t.id)),
    [libraryData?.favorites.tracks],
  );
  const downloadedTrackIds = useMemo(
    () => new Set(downloads.map((d) => d.track.id)),
    [downloads],
  );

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
      const mutGen = libraryMutationGenRef.current;
      setLibrarySyncing(true);
      setLibraryError(null);

      if (readCache) {
        try {
          const cached = await backend.getCachedLibrary();
          if (
            gen === syncGenRef.current &&
            mutGen === libraryMutationGenRef.current &&
            cached
          ) {
            setLibraryData(cached);
          }
        } catch {
          // Cache read failures are non-fatal; continue to live Server refresh.
        }
      }

      try {
        const fresh = await backend.refreshLibrary();
        if (gen === syncGenRef.current) {
          if (mutGen === libraryMutationGenRef.current) {
            setLibraryData(fresh);
          } else {
            const latest = useAppStore.getState().libraryData;
            setLibraryData(
              latest
                ? {
                    ...fresh,
                    playlists: latest.playlists,
                    favorites: latest.favorites,
                  }
                : fresh,
            );
          }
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
      try {
        const dl = await backend.listDownloads();
        if (gen === syncGenRef.current) {
          setDownloads(dl);
        }
      } catch {
        // Non-fatal: keep existing downloads list.
      }
    },
    [backend, setDownloads, setLibraryData, setLibraryError, setLibrarySyncing],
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
        if (status.connected) {
          const latest = useAppStore.getState();
          if (latest.homeData === null || latest.libraryData === null) {
            void syncHome(true);
            void syncLibrary(true);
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
    [backend, setCheckingServer, setServerStatus, syncHome, syncLibrary],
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
  }, [
    serverStatus?.configured,
    serverStatus?.url,
    serverStatus?.username,
    syncHome,
    syncLibrary,
  ]);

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

  const applyFavoriteDelta = useCallback(
    (
      favorites: FavoritesData,
      kind: FavoriteKind,
      item: Album | Artist | Track,
      starred: boolean,
    ): FavoritesData => {
      if (kind === 'album') {
        const album = item as Album;
        return {
          ...favorites,
          albums: starred
            ? favorites.albums.some((a) => a.id === album.id)
              ? favorites.albums
              : [...favorites.albums, album]
            : favorites.albums.filter((a) => a.id !== album.id),
        };
      }
      if (kind === 'artist') {
        const artist = item as Artist;
        return {
          ...favorites,
          artists: starred
            ? favorites.artists.some((a) => a.id === artist.id)
              ? favorites.artists
              : [...favorites.artists, artist]
            : favorites.artists.filter((a) => a.id !== artist.id),
        };
      }
      const track = item as Track;
      return {
        ...favorites,
        tracks: starred
          ? favorites.tracks.some((t) => t.id === track.id)
            ? favorites.tracks
            : [...favorites.tracks, track]
          : favorites.tracks.filter((t) => t.id !== track.id),
      };
    },
    [],
  );

  const handleToggleFavorite = useCallback(
    async (
      kind: FavoriteKind,
      item: Album | Artist | Track,
      nextStarred: boolean,
    ) => {
      const gen = syncGenRef.current;
      libraryMutationGenRef.current += 1;
      const favSeq = ++favoriteSeqRef.current;
      const current = useAppStore.getState().libraryData ?? emptyLibrary;
      setLibraryData({
        ...current,
        favorites: applyFavoriteDelta(
          current.favorites,
          kind,
          item,
          nextStarred,
        ),
      });

      try {
        const freshFavorites = await backend.setFavorite(
          kind,
          item.id,
          nextStarred,
        );
        if (gen === syncGenRef.current && favSeq === favoriteSeqRef.current) {
          const latest = useAppStore.getState().libraryData ?? emptyLibrary;
          setLibraryData({ ...latest, favorites: freshFavorites });
        }
      } catch (err) {
        if (gen === syncGenRef.current) {
          const latest = useAppStore.getState().libraryData ?? emptyLibrary;
          setLibraryData({
            ...latest,
            favorites: applyFavoriteDelta(
              latest.favorites,
              kind,
              item,
              !nextStarred,
            ),
          });
          const message =
            err instanceof Error
              ? err.message
              : 'Failed to update Favorite on Server';
          toast.error(message);
        }
      }
    },
    [applyFavoriteDelta, backend, emptyLibrary, setLibraryData],
  );

  const handleUnstarFavorite = useCallback(
    (kind: FavoriteKind, id: string) => {
      const current = useAppStore.getState().libraryData;
      if (!current) return;
      const item =
        kind === 'album'
          ? current.favorites.albums.find((a) => a.id === id)
          : kind === 'artist'
            ? current.favorites.artists.find((a) => a.id === id)
            : current.favorites.tracks.find((t) => t.id === id);
      if (item) {
        void handleToggleFavorite(kind, item, false);
      }
    },
    [handleToggleFavorite],
  );

  const handleOpenNewPlaylist = useCallback((seedTrack: Track | null = null) => {
    setSeedTrackForPlaylist(seedTrack);
    setCreatePlaylistOpen(true);
  }, []);

  const handlePlaylistsSynced = useCallback(
    (playlists: Playlist[]) => {
      libraryMutationGenRef.current += 1;
      playlistSeqRef.current += 1;
      const latest = useAppStore.getState().libraryData ?? emptyLibrary;
      setLibraryData({ ...latest, playlists });
    },
    [emptyLibrary, setLibraryData],
  );

  const handleCreatePlaylist = useCallback(
    async (name: string, trackIds: string[]) => {
      const gen = syncGenRef.current;
      libraryMutationGenRef.current += 1;
      const plSeq = ++playlistSeqRef.current;
      const tempId = `temp-${++tempPlaylistSeqRef.current}`;
      const placeholder: Playlist = {
        id: tempId,
        name,
        trackCount: trackIds.length,
        duration: 0,
      };
      const current = useAppStore.getState().libraryData ?? emptyLibrary;
      setLibraryData({
        ...current,
        playlists: [...current.playlists, placeholder],
      });

      try {
        const playlists = await backend.createPlaylist(name, trackIds);
        if (gen === syncGenRef.current) {
          if (plSeq === playlistSeqRef.current) {
            const latest = useAppStore.getState().libraryData ?? emptyLibrary;
            setLibraryData({ ...latest, playlists });
          }
          toast.success(`Created Playlist "${name}"`);
        }
      } catch (err) {
        if (gen === syncGenRef.current) {
          const latest = useAppStore.getState().libraryData ?? emptyLibrary;
          setLibraryData({
            ...latest,
            playlists: latest.playlists.filter((p) => p.id !== tempId),
          });
          const message =
            err instanceof Error
              ? err.message
              : 'Failed to create Playlist on Server';
          toast.error(message);
        }
      }
    },
    [backend, emptyLibrary, setLibraryData],
  );

  const handleAddTrackToPlaylist = useCallback(
    async (playlist: Playlist, track: Track) => {
      const gen = syncGenRef.current;
      libraryMutationGenRef.current += 1;
      const plSeq = ++playlistSeqRef.current;
      const current = useAppStore.getState().libraryData ?? emptyLibrary;
      const previousCount = playlist.trackCount;
      setLibraryData({
        ...current,
        playlists: current.playlists.map((p) =>
          p.id === playlist.id
            ? { ...p, trackCount: (p.trackCount ?? 0) + 1 }
            : p,
        ),
      });

      try {
        const playlists = await backend.addTracksToPlaylist(playlist.id, [
          track.id,
        ]);
        if (gen === syncGenRef.current) {
          if (plSeq === playlistSeqRef.current) {
            const latest = useAppStore.getState().libraryData ?? emptyLibrary;
            setLibraryData({ ...latest, playlists });
          }
          toast.success(`Added "${track.title}" to ${playlist.name}`);
        }
      } catch (err) {
        if (gen === syncGenRef.current) {
          const latest = useAppStore.getState().libraryData ?? emptyLibrary;
          setLibraryData({
            ...latest,
            playlists: latest.playlists.map((p) =>
              p.id === playlist.id ? { ...p, trackCount: previousCount } : p,
            ),
          });
          const message =
            err instanceof Error
              ? err.message
              : 'Failed to add Track to Playlist';
          toast.error(message);
        }
      }
    },
    [backend, emptyLibrary, setLibraryData],
  );

  const handleDeletePlaylist = useCallback(
    async (playlist: Playlist) => {
      const gen = syncGenRef.current;
      libraryMutationGenRef.current += 1;
      const plSeq = ++playlistSeqRef.current;
      const current = useAppStore.getState().libraryData ?? emptyLibrary;
      const previousPlaylists = current.playlists;
      setLibraryData({
        ...current,
        playlists: current.playlists.filter((p) => p.id !== playlist.id),
      });
      setLibraryFilter('playlists');
      navigate({ view: 'library' });

      try {
        const playlists = await backend.deletePlaylist(playlist.id);
        if (gen === syncGenRef.current) {
          if (plSeq === playlistSeqRef.current) {
            const latest = useAppStore.getState().libraryData ?? emptyLibrary;
            setLibraryData({ ...latest, playlists });
          }
          toast.success(`Deleted "${playlist.name}"`);
        }
      } catch (err) {
        if (gen === syncGenRef.current) {
          const latest = useAppStore.getState().libraryData ?? emptyLibrary;
          setLibraryData({ ...latest, playlists: previousPlaylists });
          const message =
            err instanceof Error
              ? err.message
              : 'Failed to delete Playlist on Server';
          toast.error(message);
        }
      }
    },
    [backend, emptyLibrary, navigate, setLibraryData, setLibraryFilter],
  );

  const handleToggleDownloadTrack = useCallback(
    async (track: Track) => {
      const isDownloaded = downloadedTrackIds.has(track.id);
      try {
        if (isDownloaded) {
          await backend.removeDownloadedTrack(track.id);
          toast.success(`Removed "${track.title}" from downloads`);
        } else {
          await backend.downloadTrack(track);
          toast.success(`Downloaded "${track.title}"`);
        }
        setDownloads(await backend.listDownloads());
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : 'Unable to update download',
        );
      }
    },
    [backend, downloadedTrackIds, setDownloads],
  );

  const handleToggleDownloadAlbum = useCallback(
    async (albumId: string, albumName: string, allDownloaded: boolean) => {
      try {
        if (allDownloaded) {
          await backend.removeDownloadedAlbum(albumId);
          toast.success(`Removed "${albumName}" from downloads`);
        } else {
          await backend.downloadAlbum(albumId);
          toast.success(`Downloaded "${albumName}"`);
        }
        setDownloads(await backend.listDownloads());
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : 'Unable to update Album download',
        );
      }
    },
    [backend, setDownloads],
  );

  const renderTrackActions = useCallback(
    (track: Track) => {
      const isDownloaded = downloadedTrackIds.has(track.id);
      return (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleToggleDownloadTrack(track);
            }}
            aria-label={
              isDownloaded
                ? `Remove ${track.title} download`
                : `Download ${track.title}`
            }
            aria-pressed={isDownloaded}
            className="flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center rounded-lg text-secondary hover:bg-hover hover:text-primary active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent md:min-h-9 md:min-w-9"
          >
            {isDownloaded ? (
              <CheckCircle2
                className="h-4 w-4 text-accent"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <Download
                className="h-4 w-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
          </button>
          <FavoriteButton
            starred={favoriteTrackIds.has(track.id)}
            label={track.title}
            onToggle={(next) => void handleToggleFavorite('track', track, next)}
          />
          <AddToPlaylistMenu
            track={track}
            playlists={libraryData?.playlists ?? []}
            onAddToPlaylist={(playlist, item) =>
              void handleAddTrackToPlaylist(playlist, item)
            }
            onCreatePlaylistForTrack={(item) => handleOpenNewPlaylist(item)}
            onPlayNext={(item) => void player.playNext([item])}
            onAddToQueue={(item) => void player.addToQueue([item])}
          />
        </>
      );
    },
    [
      downloadedTrackIds,
      favoriteTrackIds,
      handleAddTrackToPlaylist,
      handleOpenNewPlaylist,
      handleToggleDownloadTrack,
      handleToggleFavorite,
      libraryData?.playlists,
      player,
    ],
  );

  const renderMobileTrackMenu = useCallback(
    (
      track: Track,
      _index: number,
      extra?: { onRemoveFromPlaylist?: () => void },
    ) => (
      <TrackOverflowMenu
        track={track}
        starred={favoriteTrackIds.has(track.id)}
        downloaded={downloadedTrackIds.has(track.id)}
        playlists={libraryData?.playlists ?? []}
        onToggleFavorite={(next) =>
          void handleToggleFavorite('track', track, next)
        }
        onToggleDownload={() => void handleToggleDownloadTrack(track)}
        onAddToPlaylist={(playlist) =>
          void handleAddTrackToPlaylist(playlist, track)
        }
        onCreatePlaylistForTrack={() => handleOpenNewPlaylist(track)}
        onRemoveFromPlaylist={extra?.onRemoveFromPlaylist}
        onPlayNext={() => void player.playNext([track])}
        onAddToQueue={() => void player.addToQueue([track])}
      />
    ),
    [
      downloadedTrackIds,
      favoriteTrackIds,
      handleAddTrackToPlaylist,
      handleOpenNewPlaylist,
      handleToggleDownloadTrack,
      handleToggleFavorite,
      libraryData?.playlists,
      player,
    ],
  );

  const renderPlayerTrackAction = useCallback(
    (track: Track) =>
      trackActionSlot ? (
        trackActionSlot(track)
      ) : (
        <FavoriteButton
          starred={favoriteTrackIds.has(track.id)}
          label={track.title}
          onToggle={(next) => void handleToggleFavorite('track', track, next)}
        />
      ),
    [favoriteTrackIds, handleToggleFavorite, trackActionSlot],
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
            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-accent-soft">
              <img
                src="/pingu-icon.png"
                alt=""
                className="h-full w-full object-cover"
              />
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
              initialUrl={serverStatus.primaryUrl ?? serverStatus.url ?? ''}
              initialFallbackUrls={serverStatus.fallbackUrls ?? []}
              initialUsername={serverStatus.username ?? ''}
              isEditing={serverStatus.configured}
              onSaved={(status) => {
                const prevCanonical =
                  serverStatus.primaryUrl ?? serverStatus.url;
                const nextCanonical = status.primaryUrl ?? status.url;
                const switchedServer =
                  nextCanonical !== prevCanonical ||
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
        onEditServer={() => handleNavigate({ view: 'settings' })}
        onReconnectServer={() => void checkServer(true)}
        onNewPlaylist={() => handleOpenNewPlaylist(null)}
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
            onPlayTrack={(track) => {
              onPlayTrack?.(track);
              void player.playTrack(track);
            }}
            onNewPlaylist={() => handleOpenNewPlaylist(null)}
            onUnstarFavorite={handleUnstarFavorite}
            downloads={downloads}
            onRemoveDownload={(trackId) => {
              const found = downloads.find((d) => d.track.id === trackId);
              if (found) {
                void handleToggleDownloadTrack(found.track);
              }
            }}
          />
        ) : currentRoute.view === 'recap' ? (
          <RecapView
            onPlayTracks={(tracks, startIndex = 0) => {
              const track = tracks[startIndex];
              if (track) {
                onPlayTrack?.(track);
              }
              void player.playTracks(tracks, startIndex);
            }}
            onSelectArtist={handleSelectArtist}
            onSelectAlbum={handleSelectAlbum}
          />
        ) : currentRoute.view === 'settings' ? (
          <SettingsView
            serverStatus={serverStatus}
            checkingServer={checkingServer}
            quality={quality}
            onReconnect={() => void checkServer(true)}
            onToggleQuality={() => void player.toggleQuality()}
            onCancel={goBack}
            updateInfo={updateInfo}
            checkingUpdate={checkingUpdate}
            installingUpdate={installingUpdate}
            onCheckUpdate={() => void handleCheckUpdate(false)}
            onInstallUpdate={() => void handleInstallUpdate()}
            onSaved={(status) => {
              const prevCanonical =
                serverStatus.primaryUrl ?? serverStatus.url;
              const nextCanonical = status.primaryUrl ?? status.url;
              const switchedServer =
                nextCanonical !== prevCanonical ||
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
              handleNavigate({ view: 'home' });
            }}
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
            headerActions={(detail) => {
              const allDownloaded =
                detail.tracks.length > 0 &&
                detail.tracks.every((t) => downloadedTrackIds.has(t.id));
              return (
                <>
                  <FavoriteButton
                    starred={favoriteAlbumIds.has(detail.album.id)}
                    label={detail.album.name}
                    onToggle={(next) =>
                      void handleToggleFavorite('album', detail.album, next)
                    }
                    className="min-h-12 min-w-12 rounded-lg border border-subtle bg-elevated md:min-h-11 md:min-w-11"
                  />
                  <Button
                    variant="surface"
                    disabled={detail.tracks.length === 0}
                    onClick={() =>
                      void handleToggleDownloadAlbum(
                        detail.album.id,
                        detail.album.name,
                        allDownloaded,
                      )
                    }
                    aria-label={allDownloaded ? 'Remove Album download' : 'Download Album'}
                    className="min-h-12 md:min-h-11"
                  >
                    {allDownloaded ? (
                      <CheckCircle2
                        className="h-4 w-4 text-accent"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <Download
                        className="h-4 w-4"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    )}
                    {allDownloaded ? 'Downloaded' : 'Download'}
                  </Button>
                </>
              );
            }}
            renderTrackActions={renderTrackActions}
            renderMobileTrackMenu={renderMobileTrackMenu}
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
            headerActions={(detail) => (
              <FavoriteButton
                starred={favoriteArtistIds.has(detail.artist.id)}
                label={detail.artist.name}
                onToggle={(next) =>
                  void handleToggleFavorite('artist', detail.artist, next)
                }
                className="min-h-12 min-w-12 rounded-lg border border-subtle bg-elevated md:min-h-11 md:min-w-11"
              />
            )}
            renderTrackActions={renderTrackActions}
            renderMobileTrackMenu={renderMobileTrackMenu}
          />
        ) : (
          <PlaylistDetailView
            playlistId={currentRoute.id}
            initialName={currentRoute.name}
            onBack={goBack}
            onSelectArtist={handleSelectArtist}
            onSelectAlbum={handleSelectAlbum}
            onPlaylistsSynced={handlePlaylistsSynced}
            canRemoveTracks
            onPlayPlaylist={(detail, startIndex = 0) => {
              const track = detail.tracks[startIndex];
              if (track) {
                onPlayTrack?.(track);
              }
              void player.playTracks(detail.tracks, startIndex);
            }}
            shuffle={shuffle}
            repeat={repeat}
            onCycleRepeat={player.cycleRepeat}
            onShufflePlaylist={(detail) => {
              const activeInPlaylist =
                activeTrack !== null &&
                detail.tracks.some((t) => t.id === activeTrack.id);
              if (shuffle && activeInPlaylist) {
                player.toggleShuffle();
              } else {
                void player.playTracksShuffled(detail.tracks);
              }
            }}
            headerActions={(detail) => (
              <Button
                variant="surface"
                onClick={() => setPlaylistToDelete(detail.playlist)}
                aria-label="Delete Playlist"
                className="min-h-12 border-status-error/30 text-secondary hover:bg-status-error/10 hover:text-status-error md:min-h-11"
              >
                <Trash2
                  className="h-4 w-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Delete
              </Button>
            )}
            renderTrackActions={renderTrackActions}
            renderMobileTrackMenu={renderMobileTrackMenu}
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
            trackActionSlot={renderPlayerTrackAction}
            sleepTimerMode={sleepTimerMode}
            sleepTimerEndsAt={sleepTimerEndsAt}
            onSetSleepTimerMinutes={player.setSleepTimerMinutes}
            onSetSleepTimerEndOfTrack={player.setSleepTimerEndOfTrack}
            onClearSleepTimer={player.clearSleepTimer}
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
            trackActionSlot={renderPlayerTrackAction}
            sleepTimerMode={sleepTimerMode}
            sleepTimerEndsAt={sleepTimerEndsAt}
            onSetSleepTimerMinutes={player.setSleepTimerMinutes}
            onSetSleepTimerEndOfTrack={player.setSleepTimerEndOfTrack}
            onClearSleepTimer={player.clearSleepTimer}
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

      <CreatePlaylistDialog
        open={createPlaylistOpen}
        seedTrack={seedTrackForPlaylist}
        onOpenChange={(open) => {
          setCreatePlaylistOpen(open);
          if (!open) {
            setSeedTrackForPlaylist(null);
          }
        }}
        onCreate={(name, trackIds) => void handleCreatePlaylist(name, trackIds)}
      />

      <DeletePlaylistDialog
        playlist={playlistToDelete}
        onOpenChange={(open) => {
          if (!open) {
            setPlaylistToDelete(null);
          }
        }}
        onConfirmDelete={(playlist) => void handleDeletePlaylist(playlist)}
      />
    </>
  );
}
