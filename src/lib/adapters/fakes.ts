import type {
  AlbumDetail,
  ArtistDetail,
  AudioEvent,
  AudioLoadOptions,
  AudioPort,
  AudioSnapshot,
  BackendBridge,
  DownloadedTrack,
  FavoritesData,
  HomeData,
  LibraryData,
  ListeningRecap,
  PersistedPlaybackState,
  Playlist,
  PlaylistDetail,
  RecapAlbumItem,
  RecapArtistItem,
  RecapPeriodOption,
  RecapTrackItem,
  SearchResults,
  ServerCredentials,
  ServerStatus,
  StreamQuality,
  Track,
  TrackLyrics,
  UpdateInfo,
} from '../ports';

export interface PlayHistoryEntry {
  track: Track;
  durationSeconds: number;
  playedAt: number; // Unix seconds (UTC)
}

export interface ScrobbleCall {
  trackId: string;
  submission: boolean;
}

export interface FakeCallCounts {
  getStatus: number;
  testConnection: number;
  saveConfig: number;
  clearConfig: number;
  getCachedHome: number;
  refreshHome: number;
  getCachedLibrary: number;
  refreshLibrary: number;
  searchLibrary: number;
  getAlbumDetail: number;
  getArtistDetail: number;
  getPlaylistDetail: number;
  getTrackLyrics: number;
  getStreamUrl: number;
  scrobbleTrack: number;
  savePlaybackState: number;
  getPlaybackState: number;
  setFavorite: number;
  createPlaylist: number;
  addTracksToPlaylist: number;
  removeTrackFromPlaylist: number;
  deletePlaylist: number;
  downloadTrack: number;
  downloadAlbum: number;
  listDownloads: number;
  removeDownloadedTrack: number;
  removeDownloadedAlbum: number;
  recordPlay: number;
  getListeningRecap: number;
  checkAppUpdate: number;
}

export interface FakeBackendBridge extends BackendBridge {
  setServerStatus(status: ServerStatus): void;
  setTestResponse(status: ServerStatus | null): void;
  setSaveResponse(status: ServerStatus | null): void;
  setCachedHome(data: HomeData | null): void;
  setRefreshHomeResponse(data: HomeData | Error): void;
  setCachedLibrary(data: LibraryData | null): void;
  setRefreshLibraryResponse(data: LibraryData | Error): void;
  setSearchResponse(data: SearchResults | Error): void;
  setAlbumDetailResponse(id: string, data: AlbumDetail | Error): void;
  setArtistDetailResponse(id: string, data: ArtistDetail | Error): void;
  setPlaylistDetailResponse(id: string, data: PlaylistDetail | Error): void;
  setTrackLyricsResponse(trackId: string, data: TrackLyrics | null | Error): void;
  setStreamUrlResponse(fn: ((trackId: string, quality: StreamQuality) => string | Error) | null): void;
  setSavedPlaybackState(state: PersistedPlaybackState | null): void;
  setScrobbleError(error: Error | null): void;
  setFavoriteResponse(data: FavoritesData | Error | null): void;
  setPlaylistMutationResponse(data: Playlist[] | Error | null): void;
  getCallCounts(): FakeCallCounts;
  getLastCredentials(): ServerCredentials | null;
  getLastSearchQuery(): string | null;
  getScrobbles(): ScrobbleCall[];
  getSavedPlaybackState(): PersistedPlaybackState | null;
  getLastStreamRequest(): { trackId: string; quality: StreamQuality } | null;
  seedPlayHistory(entries: PlayHistoryEntry[]): void;
  getPlayHistory(): PlayHistoryEntry[];
  setUpdateInfoResponse(info: UpdateInfo | Error | null): void;
}

const EMPTY_HOME: HomeData = { recentlyPlayed: [], recentlyAdded: [] };
const EMPTY_LIBRARY: LibraryData = {
  albums: [],
  artists: [],
  playlists: [],
  favorites: { albums: [], artists: [], tracks: [] },
};
const EMPTY_SEARCH: SearchResults = { tracks: [], albums: [], artists: [] };

export function createFakeBackendBridge(
  initialStatus: ServerStatus = {
    connected: false,
    configured: false,
    error: 'Server not configured',
  },
): FakeBackendBridge {
  let status = initialStatus;
  let testResponse: ServerStatus | null = null;
  let saveResponse: ServerStatus | null = null;
  let lastCredentials: ServerCredentials | null = null;
  let cachedHome: HomeData | null = null;
  let refreshHomeResponse: HomeData | Error | null = null;
  let cachedLibrary: LibraryData | null = null;
  let refreshLibraryResponse: LibraryData | Error | null = null;
  let searchResponse: SearchResults | Error | null = null;
  let lastSearchQuery: string | null = null;
  const albumDetailResponses = new Map<string, AlbumDetail | Error>();
  const artistDetailResponses = new Map<string, ArtistDetail | Error>();
  const playlistDetailResponses = new Map<string, PlaylistDetail | Error>();
  const trackLyricsResponses = new Map<string, TrackLyrics | null | Error>();
  let downloadedTracks: DownloadedTrack[] = [];
  let playHistory: PlayHistoryEntry[] = [];
  let updateInfoResponse: UpdateInfo | Error | null = null;
  let streamUrlResponder:
    | ((trackId: string, quality: StreamQuality) => string | Error)
    | null = null;
  let lastStreamRequest: { trackId: string; quality: StreamQuality } | null =
    null;
  let savedPlaybackState: PersistedPlaybackState | null = null;
  let scrobbleError: Error | null = null;
  const scrobbles: ScrobbleCall[] = [];
  let favoriteResponse: FavoritesData | Error | null = null;
  let playlistMutationResponse: Playlist[] | Error | null = null;
  let nextPlaylistId = 1;
  const calls: FakeCallCounts = {
    getStatus: 0,
    testConnection: 0,
    saveConfig: 0,
    clearConfig: 0,
    getCachedHome: 0,
    refreshHome: 0,
    getCachedLibrary: 0,
    refreshLibrary: 0,
    searchLibrary: 0,
    getAlbumDetail: 0,
    getArtistDetail: 0,
    getPlaylistDetail: 0,
    getTrackLyrics: 0,
    getStreamUrl: 0,
    scrobbleTrack: 0,
    savePlaybackState: 0,
    getPlaybackState: 0,
    setFavorite: 0,
    createPlaylist: 0,
    addTracksToPlaylist: 0,
    removeTrackFromPlaylist: 0,
    deletePlaylist: 0,
    downloadTrack: 0,
    downloadAlbum: 0,
    listDownloads: 0,
    removeDownloadedTrack: 0,
    removeDownloadedAlbum: 0,
    recordPlay: 0,
    getListeningRecap: 0,
    checkAppUpdate: 0,
  };

  const ensureLibrary = (): LibraryData => {
    if (!cachedLibrary) {
      cachedLibrary = {
        albums: [],
        artists: [],
        playlists: [],
        favorites: { albums: [], artists: [], tracks: [] },
      };
    }
    return cachedLibrary;
  };

  return {
    async getServerStatus() {
      calls.getStatus += 1;
      return status;
    },
    async testServerConnection(credentials) {
      calls.testConnection += 1;
      lastCredentials = credentials;
      if (testResponse) {
        return testResponse;
      }
      const primaryUrl = credentials.url.trim().replace(/\/+$/, '');
      const fallbackUrls = (credentials.fallbackUrls ?? [])
        .map((u) => u.trim().replace(/\/+$/, ''))
        .filter((u) => u.length > 0 && u !== primaryUrl);
      return {
        connected: true,
        configured: false,
        url: primaryUrl,
        primaryUrl,
        fallbackUrls,
        username: credentials.username.trim(),
      };
    },
    async saveServerConfig(credentials) {
      calls.saveConfig += 1;
      lastCredentials = credentials;
      if (saveResponse) {
        if (saveResponse.connected) {
          status = { ...saveResponse, configured: true };
        }
        return saveResponse;
      }
      const primaryUrl = credentials.url.trim().replace(/\/+$/, '');
      const fallbackUrls = (credentials.fallbackUrls ?? [])
        .map((u) => u.trim().replace(/\/+$/, ''))
        .filter((u) => u.length > 0 && u !== primaryUrl);
      const saved: ServerStatus = {
        connected: true,
        configured: true,
        url: primaryUrl,
        primaryUrl,
        fallbackUrls,
        username: credentials.username.trim(),
      };
      status = saved;
      return saved;
    },
    async clearServerConfig() {
      calls.clearConfig += 1;
      lastCredentials = null;
      cachedHome = null;
      cachedLibrary = null;
      savedPlaybackState = null;
      status = {
        connected: false,
        configured: false,
        error: 'Server not configured',
      };
      return status;
    },
    async getCachedHome() {
      calls.getCachedHome += 1;
      return cachedHome;
    },
    async refreshHome() {
      calls.refreshHome += 1;
      if (refreshHomeResponse instanceof Error) {
        throw refreshHomeResponse;
      }
      const next = refreshHomeResponse ?? cachedHome ?? EMPTY_HOME;
      cachedHome = next;
      return next;
    },
    async getCachedLibrary() {
      calls.getCachedLibrary += 1;
      return cachedLibrary;
    },
    async refreshLibrary() {
      calls.refreshLibrary += 1;
      if (refreshLibraryResponse instanceof Error) {
        throw refreshLibraryResponse;
      }
      const next = refreshLibraryResponse ?? cachedLibrary ?? EMPTY_LIBRARY;
      cachedLibrary = next;
      return next;
    },
    async searchLibrary(query) {
      calls.searchLibrary += 1;
      lastSearchQuery = query;
      if (!query.trim()) {
        return EMPTY_SEARCH;
      }
      if (searchResponse instanceof Error) {
        throw searchResponse;
      }
      return searchResponse ?? EMPTY_SEARCH;
    },
    async getAlbumDetail(id) {
      calls.getAlbumDetail += 1;
      const response = albumDetailResponses.get(id);
      if (response instanceof Error) {
        throw response;
      }
      if (!response) {
        throw new Error(`Album not found: ${id}`);
      }
      return response;
    },
    async getArtistDetail(id) {
      calls.getArtistDetail += 1;
      const response = artistDetailResponses.get(id);
      if (response instanceof Error) {
        throw response;
      }
      if (!response) {
        throw new Error(`Artist not found: ${id}`);
      }
      return response;
    },
    async getPlaylistDetail(id) {
      calls.getPlaylistDetail += 1;
      const response = playlistDetailResponses.get(id);
      if (response instanceof Error) {
        throw response;
      }
      if (!response) {
        throw new Error(`Playlist not found: ${id}`);
      }
      return response;
    },
    async getTrackLyrics(trackId) {
      calls.getTrackLyrics += 1;
      const response = trackLyricsResponses.get(trackId);
      if (response instanceof Error) {
        throw response;
      }
      return response ?? null;
    },
    async getStreamUrl(trackId, quality) {
      calls.getStreamUrl += 1;
      lastStreamRequest = { trackId, quality };
      if (streamUrlResponder) {
        const result = streamUrlResponder(trackId, quality);
        if (result instanceof Error) {
          throw result;
        }
        return result;
      }
      return quality === 'transcoded'
        ? `https://music.example.local/rest/stream?id=${encodeURIComponent(trackId)}&maxBitRate=192&format=opus`
        : `https://music.example.local/rest/stream?id=${encodeURIComponent(trackId)}&format=raw`;
    },
    async scrobbleTrack(trackId, submission) {
      calls.scrobbleTrack += 1;
      if (scrobbleError) {
        throw scrobbleError;
      }
      scrobbles.push({ trackId, submission });
    },
    async savePlaybackState(state) {
      calls.savePlaybackState += 1;
      savedPlaybackState = structuredClone(state);
    },
    async getPlaybackState() {
      calls.getPlaybackState += 1;
      return savedPlaybackState ? structuredClone(savedPlaybackState) : null;
    },
    async setFavorite(kind, id, starred) {
      calls.setFavorite += 1;
      if (favoriteResponse instanceof Error) {
        throw favoriteResponse;
      }
      if (favoriteResponse) {
        const lib = ensureLibrary();
        cachedLibrary = { ...lib, favorites: favoriteResponse };
        return favoriteResponse;
      }
      const lib = ensureLibrary();
      const favs = lib.favorites;
      let next: FavoritesData = favs;
      if (kind === 'album') {
        if (starred && !favs.albums.some((a) => a.id === id)) {
          const found =
            lib.albums.find((a) => a.id === id) ??
            (albumDetailResponses.get(id) instanceof Error
              ? undefined
              : (albumDetailResponses.get(id) as AlbumDetail | undefined)
                  ?.album) ?? { id, name: id, artist: 'Unknown Artist' };
          next = { ...favs, albums: [...favs.albums, found] };
        } else if (!starred) {
          next = { ...favs, albums: favs.albums.filter((a) => a.id !== id) };
        }
      } else if (kind === 'artist') {
        if (starred && !favs.artists.some((a) => a.id === id)) {
          const found =
            lib.artists.find((a) => a.id === id) ??
            (artistDetailResponses.get(id) instanceof Error
              ? undefined
              : (artistDetailResponses.get(id) as ArtistDetail | undefined)
                  ?.artist) ?? { id, name: id };
          next = { ...favs, artists: [...favs.artists, found] };
        } else if (!starred) {
          next = { ...favs, artists: favs.artists.filter((a) => a.id !== id) };
        }
      } else {
        if (starred && !favs.tracks.some((t) => t.id === id)) {
          let found = favs.tracks.find((t) => t.id === id);
          if (!found) {
            for (const detail of albumDetailResponses.values()) {
              if (!(detail instanceof Error)) {
                found = detail.tracks.find((t) => t.id === id);
                if (found) break;
              }
            }
          }
          if (!found) {
            for (const detail of artistDetailResponses.values()) {
              if (!(detail instanceof Error)) {
                found = detail.topTracks.find((t) => t.id === id);
                if (found) break;
              }
            }
          }
          if (!found) {
            for (const detail of playlistDetailResponses.values()) {
              if (!(detail instanceof Error)) {
                found = detail.tracks.find((t) => t.id === id);
                if (found) break;
              }
            }
          }
          next = {
            ...favs,
            tracks: [
              ...favs.tracks,
              found ?? {
                id,
                title: id,
                artist: 'Unknown Artist',
                album: 'Unknown Album',
              },
            ],
          };
        } else if (!starred) {
          next = { ...favs, tracks: favs.tracks.filter((t) => t.id !== id) };
        }
      }
      cachedLibrary = { ...lib, favorites: next };
      return next;
    },
    async createPlaylist(name, trackIds = []) {
      calls.createPlaylist += 1;
      if (playlistMutationResponse instanceof Error) {
        throw playlistMutationResponse;
      }
      if (playlistMutationResponse) {
        const lib = ensureLibrary();
        cachedLibrary = { ...lib, playlists: playlistMutationResponse };
        return playlistMutationResponse;
      }
      const lib = ensureLibrary();
      const created: Playlist = {
        id: `pl-created-${nextPlaylistId++}`,
        name: name.trim(),
        trackCount: trackIds.length,
        duration: 0,
      };
      const next = [...lib.playlists, created];
      cachedLibrary = { ...lib, playlists: next };
      return next;
    },
    async addTracksToPlaylist(playlistId, trackIds) {
      calls.addTracksToPlaylist += 1;
      if (playlistMutationResponse instanceof Error) {
        throw playlistMutationResponse;
      }
      if (playlistMutationResponse) {
        const lib = ensureLibrary();
        cachedLibrary = { ...lib, playlists: playlistMutationResponse };
        return playlistMutationResponse;
      }
      const lib = ensureLibrary();
      const next = lib.playlists.map((p) =>
        p.id === playlistId
          ? { ...p, trackCount: (p.trackCount ?? 0) + trackIds.length }
          : p,
      );
      cachedLibrary = { ...lib, playlists: next };
      return next;
    },
    async removeTrackFromPlaylist(playlistId, trackIndex) {
      calls.removeTrackFromPlaylist += 1;
      if (playlistMutationResponse instanceof Error) {
        throw playlistMutationResponse;
      }
      const detail = playlistDetailResponses.get(playlistId);
      if (detail && !(detail instanceof Error)) {
        const tracks = detail.tracks.filter((_, idx) => idx !== trackIndex);
        const duration = tracks.reduce((sum, t) => sum + (t.duration ?? 0), 0);
        playlistDetailResponses.set(playlistId, {
          playlist: { ...detail.playlist, trackCount: tracks.length, duration },
          tracks,
        });
      }
      if (playlistMutationResponse) {
        const lib = ensureLibrary();
        cachedLibrary = { ...lib, playlists: playlistMutationResponse };
        return playlistMutationResponse;
      }
      const lib = ensureLibrary();
      const next = lib.playlists.map((p) =>
        p.id === playlistId
          ? { ...p, trackCount: Math.max(0, (p.trackCount ?? 0) - 1) }
          : p,
      );
      cachedLibrary = { ...lib, playlists: next };
      return next;
    },
    async deletePlaylist(playlistId) {
      calls.deletePlaylist += 1;
      if (playlistMutationResponse instanceof Error) {
        throw playlistMutationResponse;
      }
      playlistDetailResponses.delete(playlistId);
      if (playlistMutationResponse) {
        const lib = ensureLibrary();
        cachedLibrary = { ...lib, playlists: playlistMutationResponse };
        return playlistMutationResponse;
      }
      const lib = ensureLibrary();
      const next = lib.playlists.filter((p) => p.id !== playlistId);
      cachedLibrary = { ...lib, playlists: next };
      return next;
    },
    async downloadTrack(track) {
      calls.downloadTrack += 1;
      const entry: DownloadedTrack = {
        track,
        sizeBytes: 1024,
        downloadedAt: Date.now(),
      };
      downloadedTracks = [
        entry,
        ...downloadedTracks.filter((item) => item.track.id !== track.id),
      ];
      return entry;
    },
    async downloadAlbum(albumId) {
      calls.downloadAlbum += 1;
      const detail = albumDetailResponses.get(albumId);
      if (detail instanceof Error) {
        throw detail;
      }
      if (!detail) {
        throw new Error(`Album not found: ${albumId}`);
      }
      const added: DownloadedTrack[] = [];
      for (const track of detail.tracks) {
        if (!downloadedTracks.some((item) => item.track.id === track.id)) {
          const entry: DownloadedTrack = {
            track,
            sizeBytes: 2048,
            downloadedAt: Date.now(),
          };
          downloadedTracks = [entry, ...downloadedTracks];
          added.push(entry);
        }
      }
      return added;
    },
    async listDownloads() {
      calls.listDownloads += 1;
      return [...downloadedTracks];
    },
    async removeDownloadedTrack(trackId) {
      calls.removeDownloadedTrack += 1;
      downloadedTracks = downloadedTracks.filter(
        (item) => item.track.id !== trackId,
      );
    },
    async removeDownloadedAlbum(albumId) {
      calls.removeDownloadedAlbum += 1;
      downloadedTracks = downloadedTracks.filter(
        (item) => item.track.albumId !== albumId,
      );
    },
    async recordPlay(track, durationSeconds) {
      calls.recordPlay += 1;
      playHistory.push({
        track,
        durationSeconds: Math.max(0, Math.round(durationSeconds)),
        playedAt: Math.floor(Date.now() / 1000),
      });
    },
    async getListeningRecap(year, month) {
      calls.getListeningRecap += 1;
      const monthKeys = new Set<string>();
      const yearSet = new Set<number>();
      for (const entry of playHistory) {
        const d = new Date(entry.playedAt * 1000);
        const y = d.getUTCFullYear();
        const m = d.getUTCMonth() + 1;
        monthKeys.add(`${y}-${String(m).padStart(2, '0')}`);
        yearSet.add(y);
      }
      const availableMonths: RecapPeriodOption[] = [...monthKeys]
        .sort()
        .reverse()
        .map((k) => {
          const [y, m] = k.split('-').map(Number);
          return { year: y, month: m };
        });
      const availableYears = [...yearSet].sort((a, b) => b - a);

      const filtered = playHistory.filter((entry) => {
        const d = new Date(entry.playedAt * 1000);
        if (d.getUTCFullYear() !== year) return false;
        if (month !== null && month !== undefined) {
          return d.getUTCMonth() + 1 === month;
        }
        return true;
      });

      const trackMap = new Map<string, RecapTrackItem>();
      const artistMap = new Map<string, RecapArtistItem>();
      const albumMap = new Map<string, RecapAlbumItem>();
      const daySet = new Set<number>();
      let totalSeconds = 0;

      for (const entry of filtered) {
        totalSeconds += entry.durationSeconds;
        daySet.add(Math.floor(entry.playedAt / 86_400));

        const existingTrack = trackMap.get(entry.track.id);
        if (existingTrack) {
          existingTrack.playCount += 1;
          existingTrack.totalSeconds += entry.durationSeconds;
        } else {
          trackMap.set(entry.track.id, {
            track: entry.track,
            playCount: 1,
            totalSeconds: entry.durationSeconds,
          });
        }

        const artistKey = entry.track.artistId ?? entry.track.artist.toLowerCase();
        const existingArtist = artistMap.get(artistKey);
        if (existingArtist) {
          existingArtist.playCount += 1;
          existingArtist.totalSeconds += entry.durationSeconds;
        } else {
          artistMap.set(artistKey, {
            id: entry.track.artistId,
            name: entry.track.artist,
            coverArtId: entry.track.coverArtId,
            coverArtUrl: entry.track.coverArtUrl,
            playCount: 1,
            totalSeconds: entry.durationSeconds,
          });
        }

        const albumKey =
          entry.track.albumId ??
          `${entry.track.artist.toLowerCase()}|${entry.track.album.toLowerCase()}`;
        const existingAlbum = albumMap.get(albumKey);
        if (existingAlbum) {
          existingAlbum.playCount += 1;
          existingAlbum.totalSeconds += entry.durationSeconds;
        } else {
          albumMap.set(albumKey, {
            id: entry.track.albumId,
            name: entry.track.album,
            artist: entry.track.artist,
            coverArtId: entry.track.coverArtId,
            coverArtUrl: entry.track.coverArtUrl,
            playCount: 1,
            totalSeconds: entry.durationSeconds,
          });
        }
      }

      const sortedDays = [...daySet].sort((a, b) => a - b);
      let longestStreakDays = 0;
      let currentStreak = 0;
      let prevDay: number | null = null;
      for (const day of sortedDays) {
        currentStreak = prevDay === day - 1 ? currentStreak + 1 : 1;
        if (currentStreak > longestStreakDays) longestStreakDays = currentStreak;
        prevDay = day;
      }

      const byPlays = <T extends { playCount: number; totalSeconds: number }>(
        a: T,
        b: T,
      ) => b.playCount - a.playCount || b.totalSeconds - a.totalSeconds;

      const recap: ListeningRecap = {
        year,
        month: month ?? undefined,
        totalPlays: filtered.length,
        totalSeconds,
        uniqueTracks: trackMap.size,
        uniqueArtists: artistMap.size,
        activeDays: sortedDays.length,
        longestStreakDays,
        topTracks: [...trackMap.values()].sort(byPlays).slice(0, 5),
        topArtists: [...artistMap.values()].sort(byPlays).slice(0, 5),
        topAlbums: [...albumMap.values()].sort(byPlays).slice(0, 5),
        availableMonths,
        availableYears,
      };
      return recap;
    },
    seedPlayHistory(entries) {
      playHistory = [...entries];
    },
    getPlayHistory() {
      return [...playHistory];
    },
    async checkAppUpdate() {
      calls.checkAppUpdate += 1;
      if (updateInfoResponse instanceof Error) {
        throw updateInfoResponse;
      }
      return (
        updateInfoResponse ?? {
          currentVersion: '0.1.0',
          latestVersion: '0.1.0',
          updateAvailable: false,
        }
      );
    },
    setUpdateInfoResponse(info) {
      updateInfoResponse = info;
    },
    setServerStatus(next) {
      status = next;
    },
    setTestResponse(next) {
      testResponse = next;
    },
    setSaveResponse(next) {
      saveResponse = next;
    },
    setCachedHome(next) {
      cachedHome = next;
    },
    setRefreshHomeResponse(next) {
      refreshHomeResponse = next;
    },
    setCachedLibrary(next) {
      cachedLibrary = next;
    },
    setRefreshLibraryResponse(next) {
      refreshLibraryResponse = next;
    },
    setSearchResponse(next) {
      searchResponse = next;
    },
    setAlbumDetailResponse(id, data) {
      albumDetailResponses.set(id, data);
    },
    setArtistDetailResponse(id, data) {
      artistDetailResponses.set(id, data);
    },
    setPlaylistDetailResponse(id, data) {
      playlistDetailResponses.set(id, data);
    },
    setTrackLyricsResponse(trackId, data) {
      trackLyricsResponses.set(trackId, data);
    },
    setStreamUrlResponse(fn) {
      streamUrlResponder = fn;
    },
    setSavedPlaybackState(state) {
      savedPlaybackState = state ? structuredClone(state) : null;
    },
    setScrobbleError(error) {
      scrobbleError = error;
    },
    setFavoriteResponse(data) {
      favoriteResponse = data;
    },
    setPlaylistMutationResponse(data) {
      playlistMutationResponse = data;
    },
    getCallCounts() {
      return { ...calls };
    },
    getLastCredentials() {
      return lastCredentials;
    },
    getLastSearchQuery() {
      return lastSearchQuery;
    },
    getScrobbles() {
      return [...scrobbles];
    },
    getSavedPlaybackState() {
      return savedPlaybackState ? structuredClone(savedPlaybackState) : null;
    },
    getLastStreamRequest() {
      return lastStreamRequest ? { ...lastStreamRequest } : null;
    },
  };
}

export interface FakeAudioPort extends AudioPort {
  emit(patch: Partial<AudioSnapshot>): void;
  emitEvent(event: AudioEvent): void;
  getLastLoadOptions(): AudioLoadOptions | undefined;
}

export function createFakeAudioPort(
  initial: Partial<AudioSnapshot> = {},
): FakeAudioPort {
  let snapshot: AudioSnapshot = {
    state: 'idle',
    streamUrl: null,
    positionSeconds: 0,
    durationSeconds: 0,
    volume: 1,
    ...initial,
  };
  let lastLoadOptions: AudioLoadOptions | undefined;
  const listeners = new Set<(next: AudioSnapshot) => void>();
  const eventListeners = new Set<(event: AudioEvent) => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const notifyEvent = (event: AudioEvent) => {
    for (const listener of eventListeners) {
      listener(event);
    }
  };

  return {
    getSnapshot() {
      return snapshot;
    },
    async load(streamUrl, options) {
      lastLoadOptions = options;
      const startPosition = options?.startPositionSeconds ?? 0;
      const metadataDuration = options?.metadata?.duration ?? 0;
      snapshot = {
        ...snapshot,
        streamUrl,
        positionSeconds: Math.max(0, startPosition),
        durationSeconds:
          metadataDuration > 0 ? metadataDuration : snapshot.durationSeconds,
        state: 'paused',
      };
      notify();
    },
    async play() {
      snapshot = { ...snapshot, state: 'playing' };
      notify();
    },
    async pause() {
      snapshot = { ...snapshot, state: 'paused' };
      notify();
    },
    async seek(positionSeconds) {
      snapshot = {
        ...snapshot,
        positionSeconds: Math.max(
          0,
          Math.min(positionSeconds, snapshot.durationSeconds || positionSeconds),
        ),
      };
      notify();
    },
    setVolume(volume) {
      snapshot = { ...snapshot, volume: Math.max(0, Math.min(1, volume)) };
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscribeEvents(listener) {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },
    emit(patch) {
      snapshot = { ...snapshot, ...patch };
      notify();
    },
    emitEvent(event) {
      notifyEvent(event);
    },
    getLastLoadOptions() {
      return lastLoadOptions;
    },
  };
}
