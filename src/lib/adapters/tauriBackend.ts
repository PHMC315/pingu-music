import { invoke } from '@tauri-apps/api/core';
import type {
  AlbumDetail,
  ArtistDetail,
  BackendBridge,
  FavoriteKind,
  FavoritesData,
  HomeData,
  LibraryData,
  Playlist,
  PlaylistDetail,
  SearchResults,
  ServerCredentials,
  ServerStatus,
} from '../ports';

export function createTauriBackendBridge(): BackendBridge {
  return {
    getServerStatus() {
      return invoke<ServerStatus>('get_server_status');
    },
    testServerConnection(credentials: ServerCredentials) {
      return invoke<ServerStatus>('test_server_connection', {
        url: credentials.url,
        username: credentials.username,
        password: credentials.password,
      });
    },
    saveServerConfig(credentials: ServerCredentials) {
      return invoke<ServerStatus>('save_server_config', {
        url: credentials.url,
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
  };
}
