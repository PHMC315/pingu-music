import { invoke } from '@tauri-apps/api/core';
import type {
  AlbumDetail,
  ArtistDetail,
  BackendBridge,
  DownloadedTrack,
  FavoriteKind,
  FavoritesData,
  HomeData,
  LibraryData,
  ListeningRecap,
  PersistedPlaybackState,
  Playlist,
  PlaylistDetail,
  SearchResults,
  ServerCredentials,
  ServerStatus,
  StreamQuality,
  Track,
  TrackLyrics,
  UpdateInfo,
} from '../ports';

export function createTauriBackendBridge(): BackendBridge {
  return {
    getServerStatus() {
      return invoke<ServerStatus>('get_server_status');
    },
    testServerConnection(credentials: ServerCredentials) {
      return invoke<ServerStatus>('test_server_connection', {
        url: credentials.url,
        fallbackUrls: credentials.fallbackUrls ?? [],
        username: credentials.username,
        password: credentials.password,
      });
    },
    saveServerConfig(credentials: ServerCredentials) {
      return invoke<ServerStatus>('save_server_config', {
        url: credentials.url,
        fallbackUrls: credentials.fallbackUrls ?? [],
        username: credentials.username,
        password: credentials.password,
      });
    },
    clearServerConfig() {
      return invoke<ServerStatus>('clear_server_config');
    },
    getCachedHome() {
      return invoke<HomeData | null>('get_cached_home');
    },
    refreshHome() {
      return invoke<HomeData>('refresh_home');
    },
    getCachedLibrary() {
      return invoke<LibraryData | null>('get_cached_library');
    },
    refreshLibrary() {
      return invoke<LibraryData>('refresh_library');
    },
    searchLibrary(query: string) {
      return invoke<SearchResults>('search_library', { query });
    },
    getAlbumDetail(id: string) {
      return invoke<AlbumDetail>('get_album_detail', { id });
    },
    getArtistDetail(id: string) {
      return invoke<ArtistDetail>('get_artist_detail', { id });
    },
    getPlaylistDetail(id: string) {
      return invoke<PlaylistDetail>('get_playlist_detail', { id });
    },
    getTrackLyrics(trackId: string) {
      return invoke<TrackLyrics | null>('get_track_lyrics', { trackId });
    },
    getStreamUrl(trackId: string, quality: StreamQuality) {
      return invoke<string>('get_stream_url', { trackId, quality });
    },
    scrobbleTrack(trackId: string, submission: boolean) {
      return invoke<void>('scrobble_track', { trackId, submission });
    },
    savePlaybackState(state: PersistedPlaybackState) {
      return invoke<void>('save_playback_state', { state });
    },
    getPlaybackState() {
      return invoke<PersistedPlaybackState | null>('get_playback_state');
    },
    setFavorite(kind: FavoriteKind, id: string, starred: boolean) {
      return invoke<FavoritesData>('set_favorite', { kind, id, starred });
    },
    createPlaylist(name: string, trackIds: string[] = []) {
      return invoke<Playlist[]>('create_playlist', { name, trackIds });
    },
    addTracksToPlaylist(playlistId: string, trackIds: string[]) {
      return invoke<Playlist[]>('add_tracks_to_playlist', {
        playlistId,
        trackIds,
      });
    },
    removeTrackFromPlaylist(playlistId: string, trackIndex: number) {
      return invoke<Playlist[]>('remove_track_from_playlist', {
        playlistId,
        trackIndex,
      });
    },
    deletePlaylist(playlistId: string) {
      return invoke<Playlist[]>('delete_playlist', { playlistId });
    },
    downloadTrack(track: Track) {
      return invoke<DownloadedTrack>('download_track', { track });
    },
    downloadAlbum(albumId: string) {
      return invoke<DownloadedTrack[]>('download_album', { albumId });
    },
    listDownloads() {
      return invoke<DownloadedTrack[]>('list_downloads');
    },
    removeDownloadedTrack(trackId: string) {
      return invoke<void>('remove_downloaded_track', { trackId });
    },
    removeDownloadedAlbum(albumId: string) {
      return invoke<void>('remove_downloaded_album', { albumId });
    },
    recordPlay(track: Track, durationSeconds: number) {
      return invoke<void>('record_play', {
        track,
        durationSeconds: Math.max(0, Math.round(durationSeconds)),
      });
    },
    getListeningRecap(year: number, month?: number | null) {
      return invoke<ListeningRecap>('get_listening_recap', {
        year,
        month: month ?? null,
      });
    },
    checkAppUpdate() {
      return invoke<UpdateInfo>('check_app_update');
    },
  };
}
