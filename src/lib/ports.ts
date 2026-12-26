export interface ServerStatus {
  connected: boolean;
  configured: boolean;
  url?: string;
  primaryUrl?: string;
  fallbackUrls?: string[];
  username?: string;
  error?: string;
}

export interface ServerCredentials {
  url: string;
  fallbackUrls?: string[];
  username: string;
  password: string;
}

export interface Album {
  id: string;
  name: string;
  artist: string;
  artistId?: string;
  coverArtId?: string;
  coverArtUrl?: string;
  year?: number;
  genre?: string;
  trackCount?: number;
  duration?: number;
}

export interface Artist {
  id: string;
  name: string;
  albumCount?: number;
  coverArtId?: string;
  coverArtUrl?: string;
}

export interface Playlist {
  id: string;
  name: string;
  comment?: string;
  trackCount?: number;
  duration?: number;
  coverArtId?: string;
  coverArtUrl?: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId?: string;
  artistId?: string;
  duration?: number;
  trackNumber?: number;
  discNumber?: number;
  suffix?: string;
  bitRate?: number;
  bitDepth?: number;
  samplingRate?: number;
  coverArtId?: string;
  coverArtUrl?: string;
}

export interface AlbumDetail {
  album: Album;
  tracks: Track[];
}

export interface ArtistDetail {
  artist: Artist;
  albums: Album[];
  topTracks: Track[];
}

export interface PlaylistDetail {
  playlist: Playlist;
  tracks: Track[];
}

export interface FavoritesData {
  albums: Album[];
  artists: Artist[];
  tracks: Track[];
}

export interface HomeData {
  recentlyPlayed: Album[];
  recentlyAdded: Album[];
  syncedAt?: number;
}

export interface LibraryData {
  albums: Album[];
  artists: Artist[];
  playlists: Playlist[];
  favorites: FavoritesData;
  syncedAt?: number;
}

export interface SearchResults {
  tracks: Track[];
  albums: Album[];
  artists: Artist[];
}

export type LibraryFilter =
  | 'albums'
  | 'artists'
  | 'playlists'
  | 'favorites'
  | 'downloaded';

export interface DownloadedTrack {
  track: Track;
  sizeBytes: number;
  downloadedAt: number;
}

export type StreamQuality = 'original' | 'transcoded';
export type RepeatMode = 'off' | 'all' | 'one';

export interface PersistedPlaybackState {
  queue: Track[];
  currentIndex: number | null;
  positionSeconds: number;
  quality: StreamQuality;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  updatedAt?: number;
}

export interface LyricLine {
  startMs?: number;
  value: string;
}

export interface TrackLyrics {
  synced: boolean;
  lines: LyricLine[];
}

export interface RecapTrackItem {
  track: Track;
  playCount: number;
  totalSeconds: number;
}

export interface RecapArtistItem {
  id?: string;
  name: string;
  coverArtId?: string;
  coverArtUrl?: string;
  playCount: number;
  totalSeconds: number;
}

export interface RecapAlbumItem {
  id?: string;
  name: string;
  artist: string;
  coverArtId?: string;
  coverArtUrl?: string;
  playCount: number;
  totalSeconds: number;
}

export interface RecapPeriodOption {
  year: number;
  month?: number;
}

export interface ListeningRecap {
  year: number;
  month?: number;
  totalPlays: number;
  totalSeconds: number;
  uniqueTracks: number;
  uniqueArtists: number;
  activeDays: number;
  longestStreakDays: number;
  topTracks: RecapTrackItem[];
  topArtists: RecapArtistItem[];
  topAlbums: RecapAlbumItem[];
  availableMonths: RecapPeriodOption[];
  availableYears: number[];
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  notes?: string;
  androidApkUrl?: string;
}

export type FavoriteKind = 'track' | 'album' | 'artist';

export interface BackendBridge {
  getServerStatus(): Promise<ServerStatus>;
  testServerConnection(credentials: ServerCredentials): Promise<ServerStatus>;
  saveServerConfig(credentials: ServerCredentials): Promise<ServerStatus>;
  clearServerConfig(): Promise<ServerStatus>;
  getCachedHome(): Promise<HomeData | null>;
  refreshHome(): Promise<HomeData>;
  getCachedLibrary(): Promise<LibraryData | null>;
  refreshLibrary(): Promise<LibraryData>;
  searchLibrary(query: string): Promise<SearchResults>;
  getAlbumDetail(id: string): Promise<AlbumDetail>;
  getArtistDetail(id: string): Promise<ArtistDetail>;
  getPlaylistDetail(id: string): Promise<PlaylistDetail>;
  getTrackLyrics(trackId: string): Promise<TrackLyrics | null>;
  getStreamUrl(trackId: string, quality: StreamQuality): Promise<string>;
  scrobbleTrack(trackId: string, submission: boolean): Promise<void>;
  savePlaybackState(state: PersistedPlaybackState): Promise<void>;
  getPlaybackState(): Promise<PersistedPlaybackState | null>;
  setFavorite(
    kind: FavoriteKind,
    id: string,
    starred: boolean,
  ): Promise<FavoritesData>;
  createPlaylist(name: string, trackIds?: string[]): Promise<Playlist[]>;
  addTracksToPlaylist(
    playlistId: string,
    trackIds: string[],
  ): Promise<Playlist[]>;
  removeTrackFromPlaylist(
    playlistId: string,
    trackIndex: number,
  ): Promise<Playlist[]>;
  deletePlaylist(playlistId: string): Promise<Playlist[]>;
  downloadTrack(track: Track): Promise<DownloadedTrack>;
  downloadAlbum(albumId: string): Promise<DownloadedTrack[]>;
  listDownloads(): Promise<DownloadedTrack[]>;
  removeDownloadedTrack(trackId: string): Promise<void>;
  removeDownloadedAlbum(albumId: string): Promise<void>;
  recordPlay(track: Track, durationSeconds: number): Promise<void>;
  getListeningRecap(year: number, month?: number | null): Promise<ListeningRecap>;
  checkAppUpdate(): Promise<UpdateInfo>;
}

export type PlaybackState = 'idle' | 'playing' | 'paused';

export type MediaRemoteCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'toggle' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'seek'; positionSeconds: number };

export type AudioEvent =
  | { type: 'ended' }
  | { type: 'error'; message: string }
  | { type: 'remote'; command: MediaRemoteCommand };

export interface AudioLoadOptions {
  startPositionSeconds?: number;
  metadata?: Track;
}

export interface AudioSnapshot {
  state: PlaybackState;
  streamUrl: string | null;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
}

export interface AudioPort {
  getSnapshot(): AudioSnapshot;
  load(streamUrl: string, options?: AudioLoadOptions): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(positionSeconds: number): Promise<void>;
  setVolume(volume: number): void;
  subscribe(listener: (snapshot: AudioSnapshot) => void): () => void;
  subscribeEvents?(listener: (event: AudioEvent) => void): () => void;
}
