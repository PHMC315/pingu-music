pub mod cache;
pub mod credentials;
pub mod media_session;
pub mod opensubsonic;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use cache::{server_cache_key, DownloadedTrack, ListeningRecap, MetadataCache};
use credentials::{CredentialStore, OsCredentialStore};
use opensubsonic::{
    build_cover_art_url, build_stream_url, create_playlist as remote_create_playlist,
    delete_playlist as remote_delete_playlist, generate_salt, get_album, get_album_list2,
    get_all_albums, get_artist_detail as fetch_artist_detail, get_artists,
    get_lyrics_by_song_id, get_playlist, get_playlists, get_starred2,
    resolve_best_server_config, scrobble, search3, set_favorite as remote_set_favorite,
    sign_album_detail_urls, sign_artist_detail_urls, sign_favorites_urls, sign_home_urls,
    sign_library_urls, sign_playback_state_urls, sign_playlist_detail_urls, sign_playlists_urls,
    sign_search_results_urls, update_playlist as remote_update_playlist, AlbumDetail,
    ArtistDetail, FavoriteKind, FavoritesData, HomeData, HttpTransport, LibraryData,
    PersistedPlaybackState, Playlist, PlaylistDetail, ReqwestTransport, SearchResults,
    ServerConfig, StreamQuality, Track, TrackLyrics,
};
use serde::{Deserialize, Serialize};
use tauri::{Manager, State};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServerStatus {
    pub connected: bool,
    pub configured: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "primaryUrl")]
    pub primary_url: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty", rename = "fallbackUrls")]
    pub fallback_urls: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub const UPDATE_MANIFEST_URL: &str =
    "https://github.com/PHMC315/pingu-music-releases/releases/latest/download/latest.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub android_apk_url: Option<String>,
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().trim_start_matches('v').trim_start_matches('V');
    let core = trimmed.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(c), Some(l)) => l > c,
        _ => false,
    }
}

pub fn default_server_status() -> ServerStatus {
    ServerStatus {
        connected: false,
        configured: false,
        url: None,
        primary_url: None,
        fallback_urls: Vec::new(),
        username: None,
        error: Some("Server not configured".to_string()),
    }
}

fn now_unix_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub struct AppCore {
    transport: Arc<dyn HttpTransport>,
    credentials: Arc<dyn CredentialStore>,
    cache: Arc<MetadataCache>,
    cover_salt: String,
    use_local_art_protocol: bool,
    downloads_dir: Option<PathBuf>,
    active_url: Mutex<Option<String>>,
}

impl AppCore {
    pub fn new(
        transport: Arc<dyn HttpTransport>,
        credentials: Arc<dyn CredentialStore>,
    ) -> Self {
        let cache = MetadataCache::open_in_memory().expect("open in-memory metadata cache");
        Self::with_cache(transport, credentials, Arc::new(cache))
    }

    pub fn with_cache(
        transport: Arc<dyn HttpTransport>,
        credentials: Arc<dyn CredentialStore>,
        cache: Arc<MetadataCache>,
    ) -> Self {
        let cover_salt = generate_salt().unwrap_or_else(|_| "pingu-session-salt".to_string());
        Self {
            transport,
            credentials,
            cache,
            cover_salt,
            use_local_art_protocol: false,
            downloads_dir: None,
            active_url: Mutex::new(None),
        }
    }

    fn set_active_url(&self, url: Option<String>) {
        if let Ok(mut guard) = self.active_url.lock() {
            *guard = url;
        }
    }

    fn load_active_and_key(&self) -> Result<Option<(ServerConfig, String)>, String> {
        let Some(saved) = self.credentials.load()? else {
            return Ok(None);
        };
        let key = server_cache_key(&saved);
        let pinned = self.active_url.lock().ok().and_then(|guard| guard.clone());
        let mut active = saved;
        if let Some(url) = pinned {
            if !url.is_empty() {
                active.url = url;
            }
        }
        Ok(Some((active, key)))
    }

    fn require_active_credentials(&self) -> Result<(ServerConfig, String), String> {
        self.load_active_and_key()?
            .ok_or_else(|| "Server not configured".to_string())
    }

    pub fn enable_local_art_protocol(&mut self) {
        self.use_local_art_protocol = true;
    }

    pub fn set_downloads_dir(&mut self, dir: PathBuf) {
        self.downloads_dir = Some(dir);
    }

    fn safe_download_filename(track_id: &str) -> String {
        let safe: String = track_id
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        format!("{safe}.bin")
    }

    #[cfg(not(target_os = "android"))]
    fn local_media_url(track_id: &str) -> String {
        let encoded: String = url::form_urlencoded::byte_serialize(track_id.as_bytes()).collect();
        #[cfg(target_os = "windows")]
        {
            format!("http://pingu-media.localhost/{encoded}")
        }
        #[cfg(not(target_os = "windows"))]
        {
            format!("pingu-media://localhost/{encoded}")
        }
    }

    fn sign_downloaded_track(&self, mut entry: DownloadedTrack, config: &ServerConfig) -> DownloadedTrack {
        let fallback = entry.track.cover_art_id.as_deref().and_then(|id| {
            build_cover_art_url(&config.url, &config.username, &config.password, &self.cover_salt, id, Some(600)).ok()
        });
        entry.track.cover_art_url =
            self.rewrite_opt_cover(entry.track.cover_art_id.as_deref(), fallback);
        entry
    }

    pub fn download_track(&self, track: Track) -> Result<DownloadedTrack, String> {
        let (config, key) = self.require_active_credentials()?;
        let dir = self
            .downloads_dir
            .as_ref()
            .ok_or_else(|| "Downloads directory is not configured".to_string())?;
        std::fs::create_dir_all(dir)
            .map_err(|err| format!("Failed to create downloads directory: {err}"))?;
        let salt = generate_salt().map_err(|err| err.message)?;
        let url = build_stream_url(
            &config.url,
            &config.username,
            &config.password,
            &salt,
            &track.id,
            StreamQuality::Original,
        )
        .map_err(|err| err.message)?;
        let (bytes, content_type) = self
            .transport
            .get_bytes(&url)
            .map_err(|err| err.message)?;
        let file_path = dir.join(Self::safe_download_filename(&track.id));
        std::fs::write(&file_path, &bytes)
            .map_err(|err| format!("Failed to save downloaded Track: {err}"))?;
        let path_str = file_path.to_string_lossy().to_string();
        let size_bytes = bytes.len() as u64;
        let downloaded_at = now_unix_seconds();
        self.cache.save_download(
            &key,
            &track,
            &path_str,
            &content_type,
            size_bytes,
            downloaded_at,
        )?;
        Ok(self.sign_downloaded_track(
            DownloadedTrack {
                track,
                size_bytes,
                downloaded_at,
            },
            &config,
        ))
    }

    pub fn download_album(&self, album_id: &str) -> Result<Vec<DownloadedTrack>, String> {
        let (_config, key) = self.require_active_credentials()?;
        let detail = self.get_album_detail(album_id)?;
        let mut downloaded = Vec::new();
        for track in detail.tracks {
            if let Some((path, _)) = self.cache.get_download(&key, &track.id)? {
                if std::path::Path::new(&path).exists() {
                    continue;
                }
            }
            downloaded.push(self.download_track(track)?);
        }
        Ok(downloaded)
    }

    pub fn list_downloads(&self) -> Result<Vec<DownloadedTrack>, String> {
        let Some((config, key)) = self.load_active_and_key()? else {
            return Ok(Vec::new());
        };
        let entries = self.cache.list_downloads(&key)?;
        Ok(entries
            .into_iter()
            .map(|entry| self.sign_downloaded_track(entry, &config))
            .collect())
    }

    pub fn remove_downloaded_track(&self, track_id: &str) -> Result<(), String> {
        let (_config, key) = self.require_active_credentials()?;
        if let Some(path) = self.cache.remove_download(&key, track_id)? {
            let _ = std::fs::remove_file(path);
        }
        Ok(())
    }

    pub fn remove_downloaded_album(&self, album_id: &str) -> Result<(), String> {
        let (_config, key) = self.require_active_credentials()?;
        for path in self.cache.remove_album_downloads(&key, album_id)? {
            let _ = std::fs::remove_file(path);
        }
        Ok(())
    }

    pub fn record_play(&self, track: Track, duration_seconds: u64) -> Result<(), String> {
        let Some((_config, key)) = self.load_active_and_key()? else {
            return Ok(());
        };
        self.cache
            .record_play(&key, &track, duration_seconds, now_unix_seconds())
    }

    pub fn get_listening_recap(
        &self,
        year: i32,
        month: Option<u32>,
    ) -> Result<ListeningRecap, String> {
        let Some((config, key)) = self.load_active_and_key()? else {
            return Ok(ListeningRecap::empty(year, month));
        };
        let mut recap = self.cache.get_listening_recap(&key, year, month)?;
        let sign_id = |id: Option<&str>| {
            let fallback = id.and_then(|cover_id| {
                build_cover_art_url(
                    &config.url,
                    &config.username,
                    &config.password,
                    &self.cover_salt,
                    cover_id,
                    Some(600),
                )
                .ok()
            });
            self.rewrite_opt_cover(id, fallback)
        };
        for item in &mut recap.top_tracks {
            item.track.cover_art_url = sign_id(item.track.cover_art_id.as_deref());
        }
        for item in &mut recap.top_artists {
            item.cover_art_url = sign_id(item.cover_art_id.as_deref());
        }
        for item in &mut recap.top_albums {
            item.cover_art_url = sign_id(item.cover_art_id.as_deref());
        }
        Ok(recap)
    }

    pub fn read_downloaded_track_bytes(
        &self,
        track_id: &str,
    ) -> Result<(Vec<u8>, String), String> {
        let (_config, key) = self.require_active_credentials()?;
        let (path, content_type) = self
            .cache
            .get_download(&key, track_id)?
            .ok_or_else(|| "Downloaded Track not found".to_string())?;
        let bytes = std::fs::read(&path)
            .map_err(|err| format!("Failed to read downloaded Track: {err}"))?;
        Ok((bytes, content_type))
    }

    fn local_art_url(id: &str) -> String {
        let encoded: String = url::form_urlencoded::byte_serialize(id.as_bytes()).collect();
        #[cfg(any(target_os = "windows", target_os = "android"))]
        {
            format!("http://pingu-art.localhost/{encoded}")
        }
        #[cfg(not(any(target_os = "windows", target_os = "android")))]
        {
            format!("pingu-art://localhost/{encoded}")
        }
    }

    fn rewrite_opt_cover(&self, id: Option<&str>, fallback: Option<String>) -> Option<String> {
        if self.use_local_art_protocol {
            id.map(str::trim)
                .filter(|v| !v.is_empty())
                .map(Self::local_art_url)
        } else {
            fallback
        }
    }

    fn sign_home(&self, data: HomeData, config: &ServerConfig) -> HomeData {
        let mut signed = sign_home_urls(data, config, &self.cover_salt);
        if self.use_local_art_protocol {
            for album in &mut signed.recently_played {
                album.cover_art_url =
                    self.rewrite_opt_cover(album.cover_art_id.as_deref(), album.cover_art_url.take());
            }
            for album in &mut signed.recently_added {
                album.cover_art_url =
                    self.rewrite_opt_cover(album.cover_art_id.as_deref(), album.cover_art_url.take());
            }
        }
        signed
    }

    fn sign_library(&self, data: LibraryData, config: &ServerConfig) -> LibraryData {
        let mut signed = sign_library_urls(data, config, &self.cover_salt);
        if self.use_local_art_protocol {
            for album in &mut signed.albums {
                album.cover_art_url =
                    self.rewrite_opt_cover(album.cover_art_id.as_deref(), album.cover_art_url.take());
            }
            for artist in &mut signed.artists {
                artist.cover_art_url =
                    self.rewrite_opt_cover(artist.cover_art_id.as_deref(), artist.cover_art_url.take());
            }
            for playlist in &mut signed.playlists {
                playlist.cover_art_url =
                    self.rewrite_opt_cover(playlist.cover_art_id.as_deref(), playlist.cover_art_url.take());
            }
            for album in &mut signed.favorites.albums {
                album.cover_art_url =
                    self.rewrite_opt_cover(album.cover_art_id.as_deref(), album.cover_art_url.take());
            }
            for artist in &mut signed.favorites.artists {
                artist.cover_art_url =
                    self.rewrite_opt_cover(artist.cover_art_id.as_deref(), artist.cover_art_url.take());
            }
            for track in &mut signed.favorites.tracks {
                track.cover_art_url =
                    self.rewrite_opt_cover(track.cover_art_id.as_deref(), track.cover_art_url.take());
            }
        }
        signed
    }

    pub fn get_cover_art_bytes(&self, cover_art_id: &str) -> Result<(Vec<u8>, String), String> {
        let trimmed = cover_art_id.trim();
        if trimmed.is_empty() {
            return Err("Cover art ID is required".to_string());
        }
        let (config, key) = self.require_active_credentials()?;
        if let Some(hit) = self.cache.get_artwork(&key, trimmed)? {
            return Ok(hit);
        }
        let salt = generate_salt().map_err(|err| err.message)?;
        let url = build_cover_art_url(
            &config.url,
            &config.username,
            &config.password,
            &salt,
            trimmed,
            Some(600),
        )
        .map_err(|err| err.message)?;
        let (bytes, content_type) = self
            .transport
            .get_bytes(&url)
            .map_err(|err| err.message)?;
        let _ = self
            .cache
            .save_artwork(&key, trimmed, &content_type, &bytes, now_unix_seconds());
        Ok((bytes, content_type))
    }

    fn require_credentials(&self) -> Result<ServerConfig, String> {
        self.require_active_credentials().map(|(config, _)| config)
    }

    fn resolve_password_if_empty(&self, mut config: ServerConfig) -> ServerConfig {
        if config.password.is_empty() {
            if let Ok(Some(saved)) = self.credentials.load() {
                config.password = saved.password;
            }
        }
        config
    }

    pub fn test_connection(&self, config: ServerConfig) -> ServerStatus {
        let config = self.resolve_password_if_empty(config);
        let salt = match generate_salt() {
            Ok(salt) => salt,
            Err(err) => {
                return ServerStatus {
                    connected: false,
                    configured: false,
                    url: Some(config.url.clone()),
                    primary_url: Some(config.url),
                    fallback_urls: config.fallback_urls,
                    username: Some(config.username),
                    error: Some(err.message),
                };
            }
        };

        match resolve_best_server_config(self.transport.as_ref(), &config, &salt) {
            Ok((validated, winning_url)) => ServerStatus {
                connected: true,
                configured: false,
                url: Some(winning_url),
                primary_url: Some(validated.url),
                fallback_urls: validated.fallback_urls,
                username: Some(validated.username),
                error: None,
            },
            Err(err) => ServerStatus {
                connected: false,
                configured: false,
                url: Some(config.url.trim().to_string()),
                primary_url: Some(config.url.trim().to_string()),
                fallback_urls: config.fallback_urls,
                username: Some(config.username.trim().to_string()),
                error: Some(err.message),
            },
        }
    }

    pub fn save_config(&self, config: ServerConfig) -> ServerStatus {
        let config = self.resolve_password_if_empty(config);
        let salt = match generate_salt() {
            Ok(salt) => salt,
            Err(err) => {
                return ServerStatus {
                    connected: false,
                    configured: false,
                    url: Some(config.url.clone()),
                    primary_url: Some(config.url),
                    fallback_urls: config.fallback_urls,
                    username: Some(config.username),
                    error: Some(err.message),
                };
            }
        };

        let (validated, winning_url) =
            match resolve_best_server_config(self.transport.as_ref(), &config, &salt) {
                Ok(pair) => pair,
                Err(err) => {
                    return ServerStatus {
                        connected: false,
                        configured: false,
                        url: Some(config.url.trim().to_string()),
                        primary_url: Some(config.url.trim().to_string()),
                        fallback_urls: config.fallback_urls,
                        username: Some(config.username.trim().to_string()),
                        error: Some(err.message),
                    };
                }
            };

        let previous_key = self
            .credentials
            .load()
            .ok()
            .flatten()
            .map(|c| server_cache_key(&c));

        if let Err(err) = self.credentials.save(&validated) {
            return ServerStatus {
                connected: false,
                configured: false,
                url: Some(winning_url),
                primary_url: Some(validated.url),
                fallback_urls: validated.fallback_urls,
                username: Some(validated.username),
                error: Some(err),
            };
        }

        if previous_key.as_deref() != Some(server_cache_key(&validated).as_str()) {
            let _ = self.cache.clear();
        }
        self.set_active_url(Some(winning_url.clone()));

        ServerStatus {
            connected: true,
            configured: true,
            url: Some(winning_url),
            primary_url: Some(validated.url),
            fallback_urls: validated.fallback_urls,
            username: Some(validated.username),
            error: None,
        }
    }

    pub fn get_status(&self) -> ServerStatus {
        let config = match self.credentials.load() {
            Ok(Some(config)) => config,
            Ok(None) => {
                self.set_active_url(None);
                return default_server_status();
            }
            Err(err) => {
                return ServerStatus {
                    connected: false,
                    configured: false,
                    url: None,
                    primary_url: None,
                    fallback_urls: Vec::new(),
                    username: None,
                    error: Some(err),
                };
            }
        };

        let salt = match generate_salt() {
            Ok(salt) => salt,
            Err(err) => {
                return ServerStatus {
                    connected: false,
                    configured: true,
                    url: Some(config.url.clone()),
                    primary_url: Some(config.url),
                    fallback_urls: config.fallback_urls,
                    username: Some(config.username),
                    error: Some(err.message),
                };
            }
        };

        match resolve_best_server_config(self.transport.as_ref(), &config, &salt) {
            Ok((validated, winning_url)) => {
                self.set_active_url(Some(winning_url.clone()));
                ServerStatus {
                    connected: true,
                    configured: true,
                    url: Some(winning_url),
                    primary_url: Some(validated.url),
                    fallback_urls: validated.fallback_urls,
                    username: Some(validated.username),
                    error: None,
                }
            }
            Err(err) => ServerStatus {
                connected: false,
                configured: true,
                url: Some(config.url.clone()),
                primary_url: Some(config.url),
                fallback_urls: config.fallback_urls,
                username: Some(config.username),
                error: Some(err.message),
            },
        }
    }

    pub fn clear_config(&self) -> ServerStatus {
        match self.credentials.clear() {
            Ok(()) => {
                self.set_active_url(None);
                let _ = self.cache.clear();
                default_server_status()
            }
            Err(err) => ServerStatus {
                connected: false,
                configured: true,
                url: None,
                primary_url: None,
                fallback_urls: Vec::new(),
                username: None,
                error: Some(err),
            },
        }
    }

    pub fn get_cached_home(&self) -> Result<Option<HomeData>, String> {
        let Some((config, key)) = self.load_active_and_key()? else {
            return Ok(None);
        };
        Ok(self
            .cache
            .get_home(&key)?
            .map(|data| self.sign_home(data, &config)))
    }

    pub fn refresh_home(&self) -> Result<HomeData, String> {
        let (config, key) = self.require_active_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        let recently_played = get_album_list2(
            self.transport.as_ref(),
            &config,
            &salt,
            "recent",
            20,
            0,
        )
        .map_err(|err| err.message)?;
        let recently_added = get_album_list2(
            self.transport.as_ref(),
            &config,
            &salt,
            "newest",
            20,
            0,
        )
        .map_err(|err| err.message)?;

        let data = HomeData {
            recently_played,
            recently_added,
            synced_at: Some(now_unix_seconds()),
        };

        self.cache.save_home(&key, &data)?;
        Ok(self.sign_home(data, &config))
    }

    pub fn get_cached_library(&self) -> Result<Option<LibraryData>, String> {
        let Some((config, key)) = self.load_active_and_key()? else {
            return Ok(None);
        };
        Ok(self
            .cache
            .get_library(&key)?
            .map(|data| self.sign_library(data, &config)))
    }

    pub fn refresh_library(&self) -> Result<LibraryData, String> {
        let (config, key) = self.require_active_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        let albums = get_all_albums(self.transport.as_ref(), &config, &salt)
            .map_err(|err| err.message)?;
        let artists =
            get_artists(self.transport.as_ref(), &config, &salt).map_err(|err| err.message)?;
        let playlists =
            get_playlists(self.transport.as_ref(), &config, &salt).map_err(|err| err.message)?;
        let favorites =
            get_starred2(self.transport.as_ref(), &config, &salt).map_err(|err| err.message)?;

        let data = LibraryData {
            albums,
            artists,
            playlists,
            favorites,
            synced_at: Some(now_unix_seconds()),
        };

        self.cache.save_library(&key, &data)?;
        Ok(self.sign_library(data, &config))
    }

    pub fn search_library(&self, query: &str) -> Result<SearchResults, String> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Ok(SearchResults::default());
        }
        let config = self.require_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        let results =
            search3(self.transport.as_ref(), &config, &salt, trimmed).map_err(|err| err.message)?;
        Ok(sign_search_results_urls(results, &config, &self.cover_salt))
    }

    pub fn get_album_detail(&self, id: &str) -> Result<AlbumDetail, String> {
        let config = self.require_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        let detail = get_album(self.transport.as_ref(), &config, &salt, id)
            .map_err(|err| err.message)?;
        Ok(sign_album_detail_urls(detail, &config, &self.cover_salt))
    }

    pub fn get_artist_detail(&self, id: &str) -> Result<ArtistDetail, String> {
        let config = self.require_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        let detail = fetch_artist_detail(self.transport.as_ref(), &config, &salt, id)
            .map_err(|err| err.message)?;
        Ok(sign_artist_detail_urls(detail, &config, &self.cover_salt))
    }

    pub fn get_playlist_detail(&self, id: &str) -> Result<PlaylistDetail, String> {
        let config = self.require_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        let detail = get_playlist(self.transport.as_ref(), &config, &salt, id)
            .map_err(|err| err.message)?;
        Ok(sign_playlist_detail_urls(detail, &config, &self.cover_salt))
    }

    pub fn get_track_lyrics(&self, track_id: &str) -> Result<Option<TrackLyrics>, String> {
        let config = self.require_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        get_lyrics_by_song_id(self.transport.as_ref(), &config, &salt, track_id)
            .map_err(|err| err.message)
    }

    pub fn get_stream_url(
        &self,
        track_id: &str,
        quality: StreamQuality,
    ) -> Result<String, String> {
        let (config, key) = self.require_active_credentials()?;
        if let Some((path, _)) = self.cache.get_download(&key, track_id)? {
            if std::path::Path::new(&path).exists() {
                #[cfg(target_os = "android")]
                {
                    return Ok(format!("file://{path}"));
                }
                #[cfg(not(target_os = "android"))]
                {
                    return Ok(Self::local_media_url(track_id));
                }
            }
        }
        let salt = generate_salt().map_err(|err| err.message)?;
        build_stream_url(
            &config.url,
            &config.username,
            &config.password,
            &salt,
            track_id,
            quality,
        )
        .map_err(|err| err.message)
    }

    pub fn scrobble_track(&self, track_id: &str, submission: bool) -> Result<(), String> {
        let config = self.require_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        scrobble(
            self.transport.as_ref(),
            &config,
            &salt,
            track_id,
            submission,
        )
        .map_err(|err| err.message)
    }

    pub fn save_playback_state(&self, mut state: PersistedPlaybackState) -> Result<(), String> {
        let (_config, key) = self.require_active_credentials()?;
        state.updated_at = Some(now_unix_seconds());
        self.cache.save_playback_state(&key, &state)
    }

    pub fn get_playback_state(&self) -> Result<Option<PersistedPlaybackState>, String> {
        let Some((config, key)) = self.load_active_and_key()? else {
            return Ok(None);
        };
        Ok(self
            .cache
            .get_playback_state(&key)?
            .map(|state| sign_playback_state_urls(state, &config, &self.cover_salt)))
    }

    fn refresh_playlists_cache(
        &self,
        config: &ServerConfig,
        key: &str,
        salt: &str,
    ) -> Result<Vec<Playlist>, String> {
        let playlists =
            get_playlists(self.transport.as_ref(), config, salt).map_err(|err| err.message)?;
        if let Some(mut cached) = self.cache.get_library(key)? {
            cached.playlists = playlists.clone();
            cached.synced_at = Some(now_unix_seconds());
            self.cache.save_library(key, &cached)?;
        }
        Ok(sign_playlists_urls(playlists, config, &self.cover_salt))
    }

    pub fn set_favorite(
        &self,
        kind: FavoriteKind,
        id: &str,
        starred: bool,
    ) -> Result<FavoritesData, String> {
        let (config, key) = self.require_active_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        remote_set_favorite(self.transport.as_ref(), &config, &salt, kind, id, starred)
            .map_err(|err| err.message)?;
        let favorites =
            get_starred2(self.transport.as_ref(), &config, &salt).map_err(|err| err.message)?;
        if let Some(mut cached) = self.cache.get_library(&key)? {
            cached.favorites = favorites.clone();
            cached.synced_at = Some(now_unix_seconds());
            self.cache.save_library(&key, &cached)?;
        }
        Ok(sign_favorites_urls(favorites, &config, &self.cover_salt))
    }

    pub fn create_playlist(
        &self,
        name: &str,
        track_ids: &[String],
    ) -> Result<Vec<Playlist>, String> {
        let (config, key) = self.require_active_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        remote_create_playlist(self.transport.as_ref(), &config, &salt, name, track_ids)
            .map_err(|err| err.message)?;
        self.refresh_playlists_cache(&config, &key, &salt)
    }

    pub fn add_tracks_to_playlist(
        &self,
        playlist_id: &str,
        track_ids: &[String],
    ) -> Result<Vec<Playlist>, String> {
        let (config, key) = self.require_active_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        remote_update_playlist(
            self.transport.as_ref(),
            &config,
            &salt,
            playlist_id,
            track_ids,
            &[],
        )
        .map_err(|err| err.message)?;
        self.refresh_playlists_cache(&config, &key, &salt)
    }

    pub fn remove_track_from_playlist(
        &self,
        playlist_id: &str,
        track_index: usize,
    ) -> Result<Vec<Playlist>, String> {
        let (config, key) = self.require_active_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        remote_update_playlist(
            self.transport.as_ref(),
            &config,
            &salt,
            playlist_id,
            &[],
            &[track_index],
        )
        .map_err(|err| err.message)?;
        self.refresh_playlists_cache(&config, &key, &salt)
    }

    pub fn check_app_update(&self) -> Result<UpdateInfo, String> {
        let current_version = env!("CARGO_PKG_VERSION").to_string();
        let body = self
            .transport
            .get_fast(UPDATE_MANIFEST_URL)
            .map_err(|err| err.message)?;
        let json: serde_json::Value = serde_json::from_str(&body)
            .map_err(|_| "Update manifest could not be parsed".to_string())?;
        let latest_version = json
            .get("version")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Update manifest is missing version".to_string())?
            .trim()
            .trim_start_matches('v')
            .to_string();
        let notes = json
            .get("notes")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let android_apk_url = json
            .get("platforms")
            .and_then(|p| p.get("android"))
            .and_then(|a| a.get("url"))
            .and_then(|u| u.as_str())
            .or_else(|| json.get("android").and_then(|a| a.get("url")).and_then(|u| u.as_str()))
            .map(str::trim)
            .filter(|s| s.starts_with("https://"))
            .map(str::to_string);
        Ok(UpdateInfo {
            update_available: is_newer_version(&current_version, &latest_version),
            current_version,
            latest_version,
            notes,
            android_apk_url,
        })
    }

    pub fn delete_playlist(&self, playlist_id: &str) -> Result<Vec<Playlist>, String> {
        let (config, key) = self.require_active_credentials()?;
        let salt = generate_salt().map_err(|err| err.message)?;
        remote_delete_playlist(self.transport.as_ref(), &config, &salt, playlist_id)
            .map_err(|err| err.message)?;
        self.refresh_playlists_cache(&config, &key, &salt)
    }
}

#[tauri::command]
async fn test_server_connection(
    core: State<'_, Arc<AppCore>>,
    url: String,
    fallback_urls: Option<Vec<String>>,
    username: String,
    password: String,
) -> Result<ServerStatus, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || {
        core.test_connection(ServerConfig {
            url,
            fallback_urls: fallback_urls.unwrap_or_default(),
            username,
            password,
        })
    })
    .await
    .map_err(|err| format!("Failed to test Server connection: {err}"))
}

#[tauri::command]
async fn save_server_config(
    core: State<'_, Arc<AppCore>>,
    url: String,
    fallback_urls: Option<Vec<String>>,
    username: String,
    password: String,
) -> Result<ServerStatus, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || {
        core.save_config(ServerConfig {
            url,
            fallback_urls: fallback_urls.unwrap_or_default(),
            username,
            password,
        })
    })
    .await
    .map_err(|err| format!("Failed to save Server configuration: {err}"))
}

#[tauri::command]
async fn get_server_status(core: State<'_, Arc<AppCore>>) -> Result<ServerStatus, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_status())
        .await
        .map_err(|err| format!("Failed to check Server status: {err}"))
}

#[tauri::command]
async fn clear_server_config(core: State<'_, Arc<AppCore>>) -> Result<ServerStatus, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.clear_config())
        .await
        .map_err(|err| format!("Failed to clear Server configuration: {err}"))
}

#[tauri::command]
async fn get_cached_home(core: State<'_, Arc<AppCore>>) -> Result<Option<HomeData>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_cached_home())
        .await
        .map_err(|err| format!("Failed to read cached Home data: {err}"))?
}

#[tauri::command]
async fn refresh_home(core: State<'_, Arc<AppCore>>) -> Result<HomeData, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.refresh_home())
        .await
        .map_err(|err| format!("Failed to refresh Home from Server: {err}"))?
}

#[tauri::command]
async fn get_cached_library(core: State<'_, Arc<AppCore>>) -> Result<Option<LibraryData>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_cached_library())
        .await
        .map_err(|err| format!("Failed to read cached Library data: {err}"))?
}

#[tauri::command]
async fn refresh_library(core: State<'_, Arc<AppCore>>) -> Result<LibraryData, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.refresh_library())
        .await
        .map_err(|err| format!("Failed to refresh Library from Server: {err}"))?
}

#[tauri::command]
async fn search_library(
    core: State<'_, Arc<AppCore>>,
    query: String,
) -> Result<SearchResults, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.search_library(&query))
        .await
        .map_err(|err| format!("Failed to search Server: {err}"))?
}

#[tauri::command]
async fn get_album_detail(
    core: State<'_, Arc<AppCore>>,
    id: String,
) -> Result<AlbumDetail, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_album_detail(&id))
        .await
        .map_err(|err| format!("Failed to load Album detail from Server: {err}"))?
}

#[tauri::command]
async fn get_artist_detail(
    core: State<'_, Arc<AppCore>>,
    id: String,
) -> Result<ArtistDetail, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_artist_detail(&id))
        .await
        .map_err(|err| format!("Failed to load Artist detail from Server: {err}"))?
}

#[tauri::command]
async fn get_playlist_detail(
    core: State<'_, Arc<AppCore>>,
    id: String,
) -> Result<PlaylistDetail, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_playlist_detail(&id))
        .await
        .map_err(|err| format!("Failed to load Playlist detail from Server: {err}"))?
}

#[tauri::command]
async fn get_stream_url(
    core: State<'_, Arc<AppCore>>,
    track_id: String,
    quality: StreamQuality,
) -> Result<String, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_stream_url(&track_id, quality))
        .await
        .map_err(|err| format!("Failed to build Stream URL: {err}"))?
}

#[tauri::command]
async fn scrobble_track(
    core: State<'_, Arc<AppCore>>,
    track_id: String,
    submission: bool,
) -> Result<(), String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.scrobble_track(&track_id, submission))
        .await
        .map_err(|err| format!("Failed to send Scrobble to Server: {err}"))?
}

#[tauri::command]
async fn save_playback_state(
    core: State<'_, Arc<AppCore>>,
    state: PersistedPlaybackState,
) -> Result<(), String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.save_playback_state(state))
        .await
        .map_err(|err| format!("Failed to save playback state: {err}"))?
}

#[tauri::command]
async fn get_playback_state(
    core: State<'_, Arc<AppCore>>,
) -> Result<Option<PersistedPlaybackState>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_playback_state())
        .await
        .map_err(|err| format!("Failed to read playback state: {err}"))?
}

#[tauri::command]
async fn set_favorite(
    core: State<'_, Arc<AppCore>>,
    kind: FavoriteKind,
    id: String,
    starred: bool,
) -> Result<FavoritesData, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.set_favorite(kind, &id, starred))
        .await
        .map_err(|err| format!("Failed to update Favorite on Server: {err}"))?
}

#[tauri::command]
async fn create_playlist(
    core: State<'_, Arc<AppCore>>,
    name: String,
    track_ids: Vec<String>,
) -> Result<Vec<Playlist>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.create_playlist(&name, &track_ids))
        .await
        .map_err(|err| format!("Failed to create Playlist on Server: {err}"))?
}

#[tauri::command]
async fn add_tracks_to_playlist(
    core: State<'_, Arc<AppCore>>,
    playlist_id: String,
    track_ids: Vec<String>,
) -> Result<Vec<Playlist>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || {
        core.add_tracks_to_playlist(&playlist_id, &track_ids)
    })
    .await
    .map_err(|err| format!("Failed to add Tracks to Playlist on Server: {err}"))?
}

#[tauri::command]
async fn remove_track_from_playlist(
    core: State<'_, Arc<AppCore>>,
    playlist_id: String,
    track_index: usize,
) -> Result<Vec<Playlist>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || {
        core.remove_track_from_playlist(&playlist_id, track_index)
    })
    .await
    .map_err(|err| format!("Failed to remove Track from Playlist on Server: {err}"))?
}

#[tauri::command]
async fn get_track_lyrics(
    core: State<'_, Arc<AppCore>>,
    track_id: String,
) -> Result<Option<TrackLyrics>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_track_lyrics(&track_id))
        .await
        .map_err(|err| format!("Failed to load lyrics from Server: {err}"))?
}

#[tauri::command]
async fn download_track(
    core: State<'_, Arc<AppCore>>,
    track: Track,
) -> Result<DownloadedTrack, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.download_track(track))
        .await
        .map_err(|err| format!("Failed to download Track: {err}"))?
}

#[tauri::command]
async fn download_album(
    core: State<'_, Arc<AppCore>>,
    album_id: String,
) -> Result<Vec<DownloadedTrack>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.download_album(&album_id))
        .await
        .map_err(|err| format!("Failed to download Album: {err}"))?
}

#[tauri::command]
async fn list_downloads(core: State<'_, Arc<AppCore>>) -> Result<Vec<DownloadedTrack>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.list_downloads())
        .await
        .map_err(|err| format!("Failed to list downloads: {err}"))?
}

#[tauri::command]
async fn remove_downloaded_track(
    core: State<'_, Arc<AppCore>>,
    track_id: String,
) -> Result<(), String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.remove_downloaded_track(&track_id))
        .await
        .map_err(|err| format!("Failed to remove downloaded Track: {err}"))?
}

#[tauri::command]
async fn remove_downloaded_album(
    core: State<'_, Arc<AppCore>>,
    album_id: String,
) -> Result<(), String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.remove_downloaded_album(&album_id))
        .await
        .map_err(|err| format!("Failed to remove downloaded Album: {err}"))?
}

#[tauri::command]
async fn record_play(
    core: State<'_, Arc<AppCore>>,
    track: Track,
    duration_seconds: u64,
) -> Result<(), String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.record_play(track, duration_seconds))
        .await
        .map_err(|err| format!("Failed to record play history: {err}"))?
}

#[tauri::command]
async fn get_listening_recap(
    core: State<'_, Arc<AppCore>>,
    year: i32,
    month: Option<u32>,
) -> Result<ListeningRecap, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.get_listening_recap(year, month))
        .await
        .map_err(|err| format!("Failed to load listening Recap: {err}"))?
}

#[tauri::command]
async fn check_app_update(core: State<'_, Arc<AppCore>>) -> Result<UpdateInfo, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.check_app_update())
        .await
        .map_err(|err| format!("Failed to check for updates: {err}"))?
}

#[tauri::command]
async fn delete_playlist(
    core: State<'_, Arc<AppCore>>,
    playlist_id: String,
) -> Result<Vec<Playlist>, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || core.delete_playlist(&playlist_id))
        .await
        .map_err(|err| format!("Failed to delete Playlist on Server: {err}"))?
}

fn open_runtime_cache(app: &tauri::App) -> MetadataCache {
    let cache_path = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("app_data_dir unavailable: {err}"))
        .and_then(|dir| {
            std::fs::create_dir_all(&dir)
                .map_err(|err| format!("create_dir_all failed: {err}"))?;
            Ok(dir.join("cache.sqlite"))
        })
        .and_then(|path| MetadataCache::open(&path));

    match cache_path {
        Ok(cache) => cache,
        Err(err) => {
            eprintln!("Falling back to in-memory metadata cache: {err}");
            MetadataCache::open_in_memory().expect("open fallback in-memory metadata cache")
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let transport =
        ReqwestTransport::new().expect("failed to initialize HTTP transport for Pingu Music");
    let credentials = OsCredentialStore::new();

    #[cfg_attr(not(target_os = "android"), allow(unused_mut))]
    let mut builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    {
        builder = builder.plugin(tauri_plugin_media_session::init());
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }

    builder
        .setup(move |app| {
            let cache = Arc::new(open_runtime_cache(app));
            #[cfg(target_os = "android")]
            let cred_store: Arc<dyn CredentialStore> = {
                let handle = app
                    .state::<tauri_plugin_media_session::MediaSessionHandle<tauri::Wry>>()
                    .inner()
                    .clone();
                let _ = credentials;
                Arc::new(credentials::AndroidCredentialStore::new(handle))
            };
            #[cfg(not(target_os = "android"))]
            let cred_store: Arc<dyn CredentialStore> = Arc::new(credentials);
            let mut app_core = AppCore::with_cache(
                Arc::new(transport),
                cred_store,
                cache,
            );
            app_core.enable_local_art_protocol();
            if let Ok(dir) = app.path().app_data_dir() {
                app_core.set_downloads_dir(dir.join("downloads"));
            }
            let core = Arc::new(app_core);
            app.manage(core);
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("pingu-art", |ctx, request, responder| {
            let app_handle = ctx.app_handle().clone();
            let raw_id = request.uri().path().trim_start_matches('/').to_string();
            let decoded_id = url::form_urlencoded::parse(format!("id={raw_id}").as_bytes())
                .find(|(k, _)| k == "id")
                .map(|(_, v)| v.into_owned())
                .unwrap_or(raw_id);
            tauri::async_runtime::spawn_blocking(move || {
                let core = app_handle.state::<Arc<AppCore>>();
                let response = match core.get_cover_art_bytes(&decoded_id) {
                    Ok((bytes, content_type)) => tauri::http::Response::builder()
                        .status(200)
                        .header("Content-Type", content_type)
                        .header("Cache-Control", "public, max-age=31536000, immutable")
                        .body(bytes),
                    Err(err) => tauri::http::Response::builder()
                        .status(404)
                        .header("Content-Type", "text/plain")
                        .body(err.into_bytes()),
                };
                if let Ok(res) = response {
                    responder.respond(res);
                }
            });
        })
        .register_asynchronous_uri_scheme_protocol("pingu-media", |ctx, request, responder| {
            let app_handle = ctx.app_handle().clone();
            let raw_id = request.uri().path().trim_start_matches('/').to_string();
            let decoded_id = url::form_urlencoded::parse(format!("id={raw_id}").as_bytes())
                .find(|(k, _)| k == "id")
                .map(|(_, v)| v.into_owned())
                .unwrap_or(raw_id);
            let range_header = request
                .headers()
                .get("range")
                .and_then(|v| v.to_str().ok())
                .map(str::to_string);
            tauri::async_runtime::spawn_blocking(move || {
                let core = app_handle.state::<Arc<AppCore>>();
                let response = match core.read_downloaded_track_bytes(&decoded_id) {
                    Ok((bytes, content_type)) => {
                        let total = bytes.len();
                        if let Some(range) = range_header.and_then(|h| h.strip_prefix("bytes=").map(str::to_string)) {
                            let mut parts = range.split('-');
                            let start = parts.next().and_then(|s| s.parse::<usize>().ok()).unwrap_or(0);
                            let end = parts
                                .next()
                                .and_then(|s| if s.is_empty() { None } else { s.parse::<usize>().ok() })
                                .unwrap_or_else(|| total.saturating_sub(1))
                                .min(total.saturating_sub(1));
                            if start <= end && start < total {
                                let slice = bytes[start..=end].to_vec();
                                tauri::http::Response::builder()
                                    .status(206)
                                    .header("Content-Type", content_type)
                                    .header("Accept-Ranges", "bytes")
                                    .header("Content-Range", format!("bytes {start}-{end}/{total}"))
                                    .header("Content-Length", slice.len().to_string())
                                    .body(slice)
                            } else {
                                tauri::http::Response::builder()
                                    .status(416)
                                    .header("Content-Range", format!("bytes */{total}"))
                                    .body(Vec::new())
                            }
                        } else {
                            tauri::http::Response::builder()
                                .status(200)
                                .header("Content-Type", content_type)
                                .header("Accept-Ranges", "bytes")
                                .header("Content-Length", total.to_string())
                                .body(bytes)
                        }
                    }
                    Err(err) => tauri::http::Response::builder()
                        .status(404)
                        .header("Content-Type", "text/plain")
                        .body(err.into_bytes()),
                };
                if let Ok(res) = response {
                    responder.respond(res);
                }
            });
        })
        .invoke_handler(tauri::generate_handler![
            test_server_connection,
            save_server_config,
            get_server_status,
            clear_server_config,
            get_cached_home,
            refresh_home,
            get_cached_library,
            refresh_library,
            search_library,
            get_album_detail,
            get_artist_detail,
            get_playlist_detail,
            get_track_lyrics,
            get_stream_url,
            scrobble_track,
            save_playback_state,
            get_playback_state,
            set_favorite,
            create_playlist,
            add_tracks_to_playlist,
            remove_track_from_playlist,
            delete_playlist,
            download_track,
            download_album,
            list_downloads,
            remove_downloaded_track,
            remove_downloaded_album,
            record_play,
            get_listening_recap,
            check_app_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running Pingu Music");
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::credentials::MemoryCredentialStore;
    use crate::opensubsonic::TransportError;

    struct ConfigurableTransport {
        response: Mutex<Result<String, TransportError>>,
    }

    impl ConfigurableTransport {
        fn new(response: Result<String, TransportError>) -> Self {
            Self {
                response: Mutex::new(response),
            }
        }

        fn set_response(&self, response: Result<String, TransportError>) {
            *self.response.lock().expect("lock response") = response;
        }
    }

    impl HttpTransport for ConfigurableTransport {
        fn get(&self, _url: &str) -> Result<String, TransportError> {
            self.response.lock().expect("lock response").clone()
        }
    }

    const OK_PING: &str = r#"{"subsonic-response":{"status":"ok","version":"1.16.1"}}"#;
    const AUTH_FAIL_PING: &str = r#"{"subsonic-response":{"status":"failed","version":"1.16.1","error":{"code":40,"message":"Wrong username or password"}}}"#;

    #[test]
    fn default_server_status_reports_unconfigured_server() {
        let status = default_server_status();
        assert!(!status.connected);
        assert!(!status.configured);
        assert_eq!(status.url, None);
        assert_eq!(status.username, None);
        assert_eq!(status.error.as_deref(), Some("Server not configured"));

        let json = serde_json::to_value(&status).expect("serialize ServerStatus");
        assert_eq!(json["connected"], false);
        assert_eq!(json["configured"], false);
        assert_eq!(json["error"], "Server not configured");
        assert!(json.get("url").is_none());
        assert!(json.get("password").is_none());
    }

    #[test]
    fn save_config_verifies_ping_before_persisting_and_get_status_reconnects() {
        let transport = Arc::new(ConfigurableTransport::new(Ok(AUTH_FAIL_PING.to_string())));
        let credentials = Arc::new(MemoryCredentialStore::new());
        let core = AppCore::new(transport.clone(), credentials.clone());

        let failed = core.save_config(ServerConfig {
            url: "https://music.example.com/".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "wrong".to_string(),
        });
        assert!(!failed.connected);
        assert!(!failed.configured);
        assert_eq!(failed.error.as_deref(), Some("Invalid username or password"));
        assert_eq!(credentials.load().expect("load"), None);

        transport.set_response(Ok(OK_PING.to_string()));
        let saved = core.save_config(ServerConfig {
            url: "https://music.example.com/".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        });
        assert!(saved.connected);
        assert!(saved.configured);
        assert_eq!(saved.url.as_deref(), Some("https://music.example.com"));
        assert_eq!(saved.username.as_deref(), Some("alice"));
        assert_eq!(saved.error, None);

        let reconnected = core.get_status();
        assert!(reconnected.connected);
        assert!(reconnected.configured);
        assert_eq!(
            reconnected.url.as_deref(),
            Some("https://music.example.com")
        );

        let cleared = core.clear_config();
        assert!(!cleared.connected);
        assert!(!cleared.configured);
        assert_eq!(credentials.load().expect("load after clear"), None);
    }

    #[test]
    fn get_status_keeps_configured_flag_when_saved_server_is_unreachable() {
        let transport = Arc::new(ConfigurableTransport::new(Err(TransportError::new(
            "Could not reach Server",
        ))));
        let credentials = Arc::new(MemoryCredentialStore::new());
        credentials
            .save(&ServerConfig {
                url: "https://music.example.com".to_string(),
                fallback_urls: Vec::new(),
                username: "alice".to_string(),
                password: "secret".to_string(),
            })
            .expect("seed credentials");

        let core = AppCore::new(transport, credentials);
        let status = core.get_status();
        assert!(!status.connected);
        assert!(status.configured);
        assert_eq!(status.url.as_deref(), Some("https://music.example.com"));
        assert_eq!(status.username.as_deref(), Some("alice"));
        assert_eq!(status.error.as_deref(), Some("Could not reach Server"));
    }

    #[test]
    fn test_connection_does_not_persist_credentials() {
        let transport = Arc::new(ConfigurableTransport::new(Ok(OK_PING.to_string())));
        let credentials = Arc::new(MemoryCredentialStore::new());
        let core = AppCore::new(transport, credentials.clone());

        let result = core.test_connection(ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        });
        assert!(result.connected);
        assert!(!result.configured);
        assert_eq!(credentials.load().expect("load"), None);
    }

    struct RoutingTransport {
        fail: Mutex<bool>,
    }

    impl RoutingTransport {
        fn new(fail: bool) -> Self {
            Self {
                fail: Mutex::new(fail),
            }
        }

        fn set_fail(&self, fail: bool) {
            *self.fail.lock().expect("lock fail") = fail;
        }
    }

    impl HttpTransport for RoutingTransport {
        fn get(&self, url: &str) -> Result<String, TransportError> {
            if *self.fail.lock().expect("lock fail") {
                return Err(TransportError::new("Could not reach Server"));
            }
            if url.contains("/rest/ping") {
                return Ok(OK_PING.to_string());
            }
            if url.contains("/rest/getAlbumList2") && url.contains("type=recent") {
                return Ok(r#"{"subsonic-response":{"status":"ok","albumList2":{"album":[{"id":"al-r1","name":"Recent One","artist":"Artist A","coverArt":"al-r1"}]}}}"#.to_string());
            }
            if url.contains("/rest/getAlbumList2") && url.contains("type=newest") {
                return Ok(r#"{"subsonic-response":{"status":"ok","albumList2":{"album":[{"id":"al-n1","name":"Newest One","artist":"Artist B","coverArt":"al-n1"}]}}}"#.to_string());
            }
            if url.contains("/rest/getAlbumList2") && url.contains("type=alphabeticalByName") {
                return Ok(r#"{"subsonic-response":{"status":"ok","albumList2":{"album":[{"id":"al-a1","name":"Alpha Album","artist":"Artist A","coverArt":"al-a1"}]}}}"#.to_string());
            }
            if url.contains("/rest/getArtists") {
                return Ok(r#"{"subsonic-response":{"status":"ok","artists":{"index":[{"name":"A","artist":[{"id":"ar-1","name":"Artist A","albumCount":3,"coverArt":"ar-1"}]}]}}}"#.to_string());
            }
            if url.contains("/rest/getPlaylists") {
                return Ok(r#"{"subsonic-response":{"status":"ok","playlists":{"playlist":[{"id":"pl-1","name":"Road Trip","songCount":12,"coverArt":"pl-1"}]}}}"#.to_string());
            }
            if url.contains("/rest/getStarred2") {
                return Ok(r#"{"subsonic-response":{"status":"ok","starred2":{"album":[{"id":"al-a1","name":"Alpha Album","artist":"Artist A","coverArt":"al-a1"}],"artist":[],"song":[{"id":"tr-1","title":"Night Drive","artist":"Artist A","album":"Alpha Album","duration":200,"track":1,"coverArt":"al-a1"}]}}}"#.to_string());
            }
            if url.contains("/rest/getAlbum?") {
                return Ok(r#"{"subsonic-response":{"status":"ok","album":{"id":"al-a1","name":"Alpha Album","artist":"Artist A","artistId":"ar-1","coverArt":"al-a1","year":2024,"genre":"Electronic","songCount":1,"duration":200,"song":[{"id":"tr-1","title":"Night Drive","artist":"Artist A","album":"Alpha Album","albumId":"al-a1","artistId":"ar-1","duration":200,"track":1,"suffix":"flac","bitRate":960,"bitDepth":16,"samplingRate":44100,"coverArt":"al-a1"}]}}}"#.to_string());
            }
            if url.contains("/rest/getArtist?") {
                return Ok(r#"{"subsonic-response":{"status":"ok","artist":{"id":"ar-1","name":"Artist A","albumCount":1,"coverArt":"ar-1","album":[{"id":"al-a1","name":"Alpha Album","artist":"Artist A","artistId":"ar-1","coverArt":"al-a1"}]}}}"#.to_string());
            }
            if url.contains("/rest/getTopSongs?") {
                return Ok(r#"{"subsonic-response":{"status":"ok","topSongs":{"song":[{"id":"tr-1","title":"Night Drive","artist":"Artist A","album":"Alpha Album","albumId":"al-a1","duration":200,"coverArt":"al-a1"}]}}}"#.to_string());
            }
            if url.contains("/rest/getPlaylist?") {
                return Ok(r#"{"subsonic-response":{"status":"ok","playlist":{"id":"pl-1","name":"Road Trip","songCount":1,"duration":200,"coverArt":"pl-1","entry":[{"id":"tr-1","title":"Night Drive","artist":"Artist A","album":"Alpha Album","albumId":"al-a1","duration":200,"coverArt":"al-a1"}]}}}"#.to_string());
            }
            Err(TransportError::new(format!("Unexpected URL: {url}")))
        }
    }

    #[test]
    fn app_core_caches_home_and_library_signs_artwork_and_preserves_cache_on_error() {
        let transport = Arc::new(RoutingTransport::new(false));
        let credentials = Arc::new(MemoryCredentialStore::new());
        let cache = Arc::new(MetadataCache::open_in_memory().expect("open cache"));
        let core = AppCore::with_cache(transport.clone(), credentials, cache.clone());

        assert_eq!(core.get_cached_home().expect("unconfigured home"), None);
        assert_eq!(
            core.get_cached_library().expect("unconfigured library"),
            None
        );

        let saved = core.save_config(ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        });
        assert!(saved.connected);

        let home = core.refresh_home().expect("refresh home");
        assert_eq!(home.recently_played[0].name, "Recent One");
        assert_eq!(home.recently_added[0].name, "Newest One");
        let art_url = home.recently_played[0]
            .cover_art_url
            .as_deref()
            .expect("signed cover art url");
        assert!(art_url.contains("/rest/getCoverArt?"));
        assert!(!art_url.contains("secret"));

        let library = core.refresh_library().expect("refresh library");
        assert_eq!(library.albums[0].name, "Alpha Album");
        assert_eq!(library.artists[0].name, "Artist A");
        assert_eq!(library.playlists[0].name, "Road Trip");
        assert_eq!(library.favorites.tracks[0].title, "Night Drive");
        assert!(library.playlists[0].cover_art_url.is_some());

        // Cached raw rows contain no signed URLs, while AppCore re-signs on read.
        let raw_home = cache
            .get_home("https://music.example.com|alice")
            .expect("raw home")
            .expect("some raw home");
        assert_eq!(raw_home.recently_played[0].cover_art_url, None);

        transport.set_fail(true);
        assert!(core.refresh_home().is_err());
        let cached_home = core
            .get_cached_home()
            .expect("cached home after fail")
            .expect("still present");
        assert_eq!(cached_home.recently_played[0].name, "Recent One");
        assert!(cached_home.recently_played[0].cover_art_url.is_some());

        // Clearing Server config invalidates cached metadata.
        core.clear_config();
        assert!(cache
            .get_home("https://music.example.com|alice")
            .expect("raw home after clear")
            .is_none());
    }

    #[test]
    fn save_config_clears_cache_when_switching_server_or_user() {
        let transport = Arc::new(RoutingTransport::new(false));
        let credentials = Arc::new(MemoryCredentialStore::new());
        let cache = Arc::new(MetadataCache::open_in_memory().expect("open cache"));
        let core = AppCore::with_cache(transport, credentials, cache.clone());

        core.save_config(ServerConfig {
            url: "https://one.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        });
        core.refresh_home().expect("refresh one");
        assert!(cache
            .get_home("https://one.example.com|alice")
            .expect("read one")
            .is_some());

        core.save_config(ServerConfig {
            url: "https://two.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        });
        assert!(cache
            .get_home("https://one.example.com|alice")
            .expect("read one after switch")
            .is_none());
    }

    #[test]
    fn app_core_search_library_signs_urls_and_skips_network_for_blank_query() {
        struct CountingSearchTransport {
            calls: Mutex<Vec<String>>,
        }

        impl HttpTransport for CountingSearchTransport {
            fn get(&self, url: &str) -> Result<String, TransportError> {
                self.calls.lock().expect("lock").push(url.to_string());
                if url.contains("/rest/ping") {
                    return Ok(OK_PING.to_string());
                }
                if url.contains("/rest/search3") {
                    return Ok(r#"{"subsonic-response":{"status":"ok","searchResult3":{"artist":[{"id":"ar-1","name":"Boards of Canada","coverArt":"ar-1"}],"album":[{"id":"al-1","name":"Music Has the Right to Children","artist":"Boards of Canada","coverArt":"al-1"}],"song":[{"id":"tr-1","title":"Roygbiv","artist":"Boards of Canada","album":"Music Has the Right to Children","duration":151,"coverArt":"al-1"}]}}}"#.to_string());
                }
                Err(TransportError::new(format!("Unexpected URL: {url}")))
            }
        }

        let transport = Arc::new(CountingSearchTransport {
            calls: Mutex::new(Vec::new()),
        });
        let credentials = Arc::new(MemoryCredentialStore::new());
        let core = AppCore::new(transport.clone(), credentials);

        // Blank/whitespace query skips network even before Server is configured.
        let blank = core.search_library("   ").expect("blank search");
        assert!(blank.tracks.is_empty());
        assert!(blank.albums.is_empty());
        assert!(blank.artists.is_empty());
        assert!(transport.calls.lock().expect("lock").is_empty());

        core.save_config(ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        });

        let results = core.search_library("  roygbiv  ").expect("search results");
        assert_eq!(results.tracks[0].title, "Roygbiv");
        assert_eq!(results.albums[0].name, "Music Has the Right to Children");
        assert_eq!(results.artists[0].name, "Boards of Canada");

        let track_art = results.tracks[0]
            .cover_art_url
            .as_deref()
            .expect("signed track cover art");
        let album_art = results.albums[0]
            .cover_art_url
            .as_deref()
            .expect("signed album cover art");
        let artist_art = results.artists[0]
            .cover_art_url
            .as_deref()
            .expect("signed artist cover art");

        assert!(track_art.contains("/rest/getCoverArt?"));
        assert!(album_art.contains("/rest/getCoverArt?"));
        assert!(artist_art.contains("/rest/getCoverArt?"));
        assert!(!track_art.contains("secret"));

        let calls = transport.calls.lock().expect("lock");
        let last = calls.last().expect("search call");
        assert!(last.contains("/rest/search3?"));
        assert!(last.contains("query=roygbiv"));
    }

    #[test]
    fn app_core_fetches_detail_views_and_signs_cover_art_with_session_salt() {
        let transport = Arc::new(RoutingTransport::new(false));
        let credentials = Arc::new(MemoryCredentialStore::new());
        let core = AppCore::new(transport.clone(), credentials);

        assert!(core.get_album_detail("al-a1").is_err());

        core.save_config(ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        });

        let album_detail = core.get_album_detail("al-a1").expect("album detail");
        assert_eq!(album_detail.album.name, "Alpha Album");
        assert_eq!(album_detail.tracks.len(), 1);
        let album_art = album_detail.album.cover_art_url.as_deref().expect("album art");
        assert!(album_art.contains(&format!("s={}", core.cover_salt)));
        assert!(!album_art.contains("secret"));
        assert!(album_detail.tracks[0]
            .cover_art_url
            .as_deref()
            .expect("track art")
            .contains(&format!("s={}", core.cover_salt)));

        let artist_detail = core.get_artist_detail("ar-1").expect("artist detail");
        assert_eq!(artist_detail.artist.name, "Artist A");
        assert!(artist_detail.artist.cover_art_url.as_deref().expect("artist art").contains(&format!("s={}", core.cover_salt)));
        assert!(artist_detail.albums[0].cover_art_url.as_deref().expect("artist album art").contains(&format!("s={}", core.cover_salt)));
        assert!(artist_detail.top_tracks[0].cover_art_url.as_deref().expect("top track art").contains(&format!("s={}", core.cover_salt)));

        let playlist_detail = core.get_playlist_detail("pl-1").expect("playlist detail");
        assert_eq!(playlist_detail.playlist.name, "Road Trip");
        assert!(playlist_detail.playlist.cover_art_url.as_deref().expect("playlist art").contains(&format!("s={}", core.cover_salt)));
        assert!(playlist_detail.tracks[0].cover_art_url.as_deref().expect("playlist track art").contains(&format!("s={}", core.cover_salt)));

        transport.set_fail(true);
        assert!(core.get_album_detail("al-a1").is_err());
        assert!(core.get_artist_detail("ar-1").is_err());
        assert!(core.get_playlist_detail("pl-1").is_err());
    }

    #[test]
    fn app_core_builds_stream_urls_scrobbles_and_persists_playback_state_without_secrets() {
        struct RecordingTransport {
            urls: Mutex<Vec<String>>,
        }

        impl HttpTransport for RecordingTransport {
            fn get(&self, url: &str) -> Result<String, TransportError> {
                self.urls.lock().expect("lock").push(url.to_string());
                if url.contains("/rest/ping") || url.contains("/rest/scrobble") {
                    return Ok(OK_PING.to_string());
                }
                Err(TransportError::new(format!("Unexpected URL: {url}")))
            }
        }

        let transport = Arc::new(RecordingTransport {
            urls: Mutex::new(Vec::new()),
        });
        let credentials = Arc::new(MemoryCredentialStore::new());
        let cache = Arc::new(MetadataCache::open_in_memory().expect("open cache"));
        let core = AppCore::with_cache(transport.clone(), credentials, cache.clone());

        assert!(core
            .get_stream_url("tr-1", StreamQuality::Original)
            .is_err());
        assert_eq!(core.get_playback_state().expect("unconfigured"), None);

        core.save_config(ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        });

        let original = core
            .get_stream_url("tr-1", StreamQuality::Original)
            .expect("original stream url");
        assert!(original.contains("/rest/stream?"));
        assert!(original.contains("format=raw"));
        assert!(!original.contains("maxBitRate="));
        assert!(!original.contains("secret"));

        let transcoded = core
            .get_stream_url("tr-1", StreamQuality::Transcoded)
            .expect("transcoded stream url");
        assert!(transcoded.contains("maxBitRate=192"));
        assert!(transcoded.contains("format=opus"));
        assert!(!transcoded.contains("secret"));

        core.scrobble_track("tr-1", false).expect("now playing");
        core.scrobble_track("tr-1", true).expect("submission");
        let urls = transport.urls.lock().expect("lock");
        assert!(urls.iter().any(|u| u.contains("/rest/scrobble?") && u.contains("id=tr-1") && u.contains("submission=false")));
        assert!(urls.iter().any(|u| u.contains("/rest/scrobble?") && u.contains("id=tr-1") && u.contains("submission=true")));
        drop(urls);

        let state = PersistedPlaybackState {
            queue: vec![opensubsonic::Track {
                id: "tr-1".to_string(),
                title: "Night Drive".to_string(),
                artist: "Artist A".to_string(),
                album: "Alpha Album".to_string(),
                album_id: Some("al-a1".to_string()),
                artist_id: Some("ar-1".to_string()),
                duration: Some(200),
                track_number: Some(1),
                disc_number: None,
                suffix: Some("flac".to_string()),
                bit_rate: Some(960),
                bit_depth: Some(16),
                sampling_rate: Some(44100),
                cover_art_id: Some("al-a1".to_string()),
                cover_art_url: Some("https://music.example.com/rest/getCoverArt?t=stale&s=old".to_string()),
            }],
            current_index: Some(0),
            position_seconds: 55.0,
            quality: StreamQuality::Transcoded,
            shuffle: true,
            repeat: opensubsonic::RepeatMode::One,
            volume: 0.75,
            updated_at: None,
        };
        core.save_playback_state(state).expect("save playback");

        // Raw SQLite record strips signed cover art URLs and stores no tokens/passwords.
        let raw = cache
            .get_playback_state("https://music.example.com|alice")
            .expect("raw read")
            .expect("some raw");
        assert_eq!(raw.queue[0].cover_art_url, None);

        // AppCore re-signs cover art URLs with session salt on read.
        let restored = core
            .get_playback_state()
            .expect("restored read")
            .expect("some restored");
        let art = restored.queue[0]
            .cover_art_url
            .as_deref()
            .expect("resigned art");
        assert!(art.contains(&format!("s={}", core.cover_salt)));
        assert!(!art.contains("secret"));
        assert_eq!(restored.position_seconds, 55.0);
        assert_eq!(restored.quality, StreamQuality::Transcoded);
        assert!(restored.shuffle);
        assert_eq!(restored.repeat, opensubsonic::RepeatMode::One);
        assert_eq!(restored.volume, 0.75);

        core.clear_config();
        assert_eq!(
            cache
                .get_playback_state("https://music.example.com|alice")
                .expect("cleared"),
            None
        );
    }

    #[test]
    fn app_core_syncs_favorite_and_playlist_mutations_into_metadata_cache() {
        struct MutationTransport {
            urls: Mutex<Vec<String>>,
            fail_mutations: Mutex<bool>,
            playlists_json: Mutex<String>,
            starred_json: Mutex<String>,
        }

        impl HttpTransport for MutationTransport {
            fn get(&self, url: &str) -> Result<String, TransportError> {
                self.urls.lock().expect("lock").push(url.to_string());
                if url.contains("/rest/ping") {
                    return Ok(OK_PING.to_string());
                }
                if url.contains("/rest/getAlbumList2") {
                    return Ok(r#"{"subsonic-response":{"status":"ok","albumList2":{"album":[]}}}"#.to_string());
                }
                if url.contains("/rest/getArtists") {
                    return Ok(r#"{"subsonic-response":{"status":"ok","artists":{"index":[]}}}"#.to_string());
                }
                if url.contains("/rest/getPlaylists") {
                    return Ok(self.playlists_json.lock().expect("lock").clone());
                }
                if url.contains("/rest/getStarred2") {
                    return Ok(self.starred_json.lock().expect("lock").clone());
                }
                if *self.fail_mutations.lock().expect("lock") {
                    return Err(TransportError::new("Server unavailable"));
                }
                if url.contains("/rest/star?") || url.contains("/rest/unstar?") {
                    return Ok(OK_PING.to_string());
                }
                if url.contains("/rest/createPlaylist?")
                    || url.contains("/rest/updatePlaylist?")
                    || url.contains("/rest/deletePlaylist?")
                {
                    return Ok(OK_PING.to_string());
                }
                Err(TransportError::new(format!("Unexpected URL: {url}")))
            }
        }

        let transport = Arc::new(MutationTransport {
            urls: Mutex::new(Vec::new()),
            fail_mutations: Mutex::new(false),
            playlists_json: Mutex::new(
                r#"{"subsonic-response":{"status":"ok","playlists":{"playlist":[{"id":"pl-1","name":"Road Trip","songCount":1,"coverArt":"pl-1"}]}}}"#.to_string(),
            ),
            starred_json: Mutex::new(
                r#"{"subsonic-response":{"status":"ok","starred2":{"album":[],"artist":[],"song":[{"id":"tr-1","title":"Night Drive","artist":"Artist A","album":"Alpha","coverArt":"al-1"}]}}}"#.to_string(),
            ),
        });
        let credentials = Arc::new(MemoryCredentialStore::new());
        let cache = Arc::new(MetadataCache::open_in_memory().expect("open cache"));
        let core = AppCore::with_cache(transport.clone(), credentials, cache.clone());

        core.save_config(ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        });
        core.refresh_library().expect("seed library cache");

        // Star album refreshes starred2 into cache and signs URLs.
        *transport.starred_json.lock().expect("lock") =
            r#"{"subsonic-response":{"status":"ok","starred2":{"album":[{"id":"al-2","name":"Fav Album","artist":"Artist B","coverArt":"al-2"}],"artist":[],"song":[{"id":"tr-1","title":"Night Drive","artist":"Artist A","album":"Alpha","coverArt":"al-1"}]}}}"#.to_string();
        let favs = core
            .set_favorite(opensubsonic::FavoriteKind::Album, "al-2", true)
            .expect("star album");
        assert_eq!(favs.albums.len(), 1);
        assert!(favs.albums[0].cover_art_url.is_some());
        let cached_after_fav = cache
            .get_library("https://music.example.com|alice")
            .expect("read cache")
            .expect("some library");
        assert_eq!(cached_after_fav.favorites.albums[0].id, "al-2");
        assert_eq!(cached_after_fav.favorites.albums[0].cover_art_url, None);

        // Create playlist refreshes playlists into cache.
        *transport.playlists_json.lock().expect("lock") =
            r#"{"subsonic-response":{"status":"ok","playlists":{"playlist":[{"id":"pl-1","name":"Road Trip","songCount":1,"coverArt":"pl-1"},{"id":"pl-2","name":"Focus","songCount":1,"coverArt":"pl-2"}]}}}"#.to_string();
        let playlists = core
            .create_playlist("Focus", &["tr-1".to_string()])
            .expect("create playlist");
        assert_eq!(playlists.len(), 2);
        assert!(playlists[1].cover_art_url.is_some());
        let cached_after_create = cache
            .get_library("https://music.example.com|alice")
            .expect("read cache")
            .expect("some library");
        assert_eq!(cached_after_create.playlists.len(), 2);
        assert_eq!(cached_after_create.playlists[1].cover_art_url, None);

        // Add tracks & remove track & delete playlist all succeed and refresh cache.
        let _ = core
            .add_tracks_to_playlist("pl-2", &["tr-2".to_string()])
            .expect("add tracks");
        let _ = core
            .remove_track_from_playlist("pl-2", 0)
            .expect("remove track");
        *transport.playlists_json.lock().expect("lock") =
            r#"{"subsonic-response":{"status":"ok","playlists":{"playlist":[{"id":"pl-1","name":"Road Trip","songCount":1,"coverArt":"pl-1"}]}}}"#.to_string();
        let remaining = core.delete_playlist("pl-2").expect("delete playlist");
        assert_eq!(remaining.len(), 1);
        let cached_after_delete = cache
            .get_library("https://music.example.com|alice")
            .expect("read cache")
            .expect("some library");
        assert_eq!(cached_after_delete.playlists.len(), 1);

        // Failed mutation does not corrupt cache.
        *transport.fail_mutations.lock().expect("lock") = true;
        assert!(core
            .set_favorite(opensubsonic::FavoriteKind::Track, "tr-9", true)
            .is_err());
        assert!(core.delete_playlist("pl-1").is_err());
        let cached_after_fail = cache
            .get_library("https://music.example.com|alice")
            .expect("read cache")
            .expect("some library");
        assert_eq!(cached_after_fail.playlists.len(), 1);
        assert_eq!(cached_after_fail.favorites.tracks.len(), 1);
    }

    #[test]
    fn app_core_caches_cover_art_bytes_and_skips_repeat_network_calls() {
        struct CountingArtTransport {
            fetches: Mutex<usize>,
        }

        impl HttpTransport for CountingArtTransport {
            fn get(&self, _url: &str) -> Result<String, TransportError> {
                Ok(OK_PING.to_string())
            }

            fn get_bytes(&self, url: &str) -> Result<(Vec<u8>, String), TransportError> {
                assert!(url.contains("/rest/getCoverArt?"));
                assert!(url.contains("id=al-42"));
                *self.fetches.lock().expect("lock fetches") += 1;
                Ok((b"fake-jpeg".to_vec(), "image/jpeg".to_string()))
            }
        }

        let transport = Arc::new(CountingArtTransport {
            fetches: Mutex::new(0),
        });
        let creds = Arc::new(MemoryCredentialStore::new());
        creds
            .save(&ServerConfig {
                url: "https://music.example.com".to_string(),
                fallback_urls: Vec::new(),
                username: "alice".to_string(),
                password: "secret".to_string(),
            })
            .expect("save creds");
        let cache = Arc::new(MetadataCache::open_in_memory().expect("open cache"));
        let mut core = AppCore::with_cache(transport.clone(), creds, cache);
        core.enable_local_art_protocol();

        let first = core.get_cover_art_bytes("al-42").expect("first fetch");
        assert_eq!(first, (b"fake-jpeg".to_vec(), "image/jpeg".to_string()));
        assert_eq!(*transport.fetches.lock().expect("lock"), 1);

        let second = core.get_cover_art_bytes("al-42").expect("cached read");
        assert_eq!(second, (b"fake-jpeg".to_vec(), "image/jpeg".to_string()));
        assert_eq!(*transport.fetches.lock().expect("lock"), 1);

        let url = AppCore::local_art_url("al/42?x=1");
        #[cfg(any(target_os = "windows", target_os = "android"))]
        assert!(url.starts_with("http://pingu-art.localhost/"));
        #[cfg(not(any(target_os = "windows", target_os = "android")))]
        assert!(url.starts_with("pingu-art://localhost/"));
    }

    #[test]
    fn app_core_downloads_track_serves_offline_stream_url_and_removes_file() {
        struct DownloadStubTransport {
            fetches: Mutex<usize>,
        }

        impl HttpTransport for DownloadStubTransport {
            fn get(&self, _url: &str) -> Result<String, TransportError> {
                Ok(OK_PING.to_string())
            }

            fn get_bytes(&self, url: &str) -> Result<(Vec<u8>, String), TransportError> {
                assert!(url.contains("/rest/stream?"));
                *self.fetches.lock().expect("lock fetches") += 1;
                Ok((b"offline-audio-bytes".to_vec(), "audio/ogg".to_string()))
            }
        }

        let tmp_dir = std::env::temp_dir().join(format!(
            "pingu-music-dl-test-{}",
            now_unix_seconds()
        ));
        let _ = std::fs::remove_dir_all(&tmp_dir);

        let transport = Arc::new(DownloadStubTransport {
            fetches: Mutex::new(0),
        });
        let creds = Arc::new(MemoryCredentialStore::new());
        creds
            .save(&ServerConfig {
                url: "https://music.example.com".to_string(),
                fallback_urls: Vec::new(),
                username: "alice".to_string(),
                password: "secret".to_string(),
            })
            .expect("save creds");
        let cache = Arc::new(MetadataCache::open_in_memory().expect("open cache"));
        let mut core = AppCore::with_cache(transport, creds, cache);
        core.set_downloads_dir(tmp_dir.clone());

        let track = Track {
            id: "tr-dl-1".to_string(),
            title: "Offline Tune".to_string(),
            artist: "Synth Club".to_string(),
            album: "Midnight Echo".to_string(),
            album_id: Some("al-1".to_string()),
            artist_id: None,
            duration: Some(180),
            track_number: Some(1),
            disc_number: None,
            suffix: Some("opus".to_string()),
            bit_rate: Some(192),
            bit_depth: None,
            sampling_rate: None,
            cover_art_id: Some("al-1".to_string()),
            cover_art_url: None,
        };

        let saved = core.download_track(track).expect("download track");
        assert_eq!(saved.size_bytes, b"offline-audio-bytes".len() as u64);
        assert_eq!(core.list_downloads().expect("list").len(), 1);

        let expected_file = tmp_dir.join("tr-dl-1.bin");
        assert!(expected_file.exists());

        let offline_url = core
            .get_stream_url("tr-dl-1", StreamQuality::Transcoded)
            .expect("offline stream url");
        assert!(
            offline_url.starts_with("http://pingu-media.localhost/")
                || offline_url.starts_with("pingu-media://localhost/")
                || offline_url.starts_with("file://")
        );

        let (bytes, mime) = core
            .read_downloaded_track_bytes("tr-dl-1")
            .expect("read downloaded bytes");
        assert_eq!(bytes, b"offline-audio-bytes");
        assert_eq!(mime, "audio/ogg");

        core.remove_downloaded_track("tr-dl-1")
            .expect("remove download");
        assert!(!expected_file.exists());
        assert!(core.list_downloads().expect("list after remove").is_empty());

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn app_core_records_play_and_signs_listening_recap_cover_art() {
        struct NoopTransport;
        impl HttpTransport for NoopTransport {
            fn get(&self, _url: &str) -> Result<String, TransportError> {
                Ok(OK_PING.to_string())
            }
        }

        let creds = Arc::new(MemoryCredentialStore::new());
        creds
            .save(&ServerConfig {
                url: "https://music.example.com".to_string(),
                fallback_urls: Vec::new(),
                username: "alice".to_string(),
                password: "secret".to_string(),
            })
            .expect("save creds");
        let cache = Arc::new(MetadataCache::open_in_memory().expect("open cache"));
        let core = AppCore::with_cache(Arc::new(NoopTransport), creds, cache);

        let track = Track {
            id: "tr-recap-1".to_string(),
            title: "Glow".to_string(),
            artist: "Synth Club".to_string(),
            album: "Midnight Echo".to_string(),
            album_id: Some("al-1".to_string()),
            artist_id: Some("ar-1".to_string()),
            duration: Some(200),
            track_number: Some(1),
            disc_number: None,
            suffix: None,
            bit_rate: None,
            bit_depth: None,
            sampling_rate: None,
            cover_art_id: Some("al-1".to_string()),
            cover_art_url: None,
        };

        core.record_play(track, 200).expect("record play");
        let now = now_unix_seconds();
        // Query current UTC year via cache's available years
        let probe = core.get_listening_recap(2026, None).expect("probe recap");
        let year = probe.available_years.first().copied().unwrap_or(2026);
        assert!(now > 0);
        let recap = core.get_listening_recap(year, None).expect("get recap");
        assert_eq!(recap.total_plays, 1);
        assert!(recap.top_tracks[0]
            .track
            .cover_art_url
            .as_deref()
            .is_some_and(|u| u.contains("getCoverArt")));
        assert!(recap.top_artists[0]
            .cover_art_url
            .as_deref()
            .is_some_and(|u| u.contains("getCoverArt")));
        assert!(recap.top_albums[0]
            .cover_art_url
            .as_deref()
            .is_some_and(|u| u.contains("getCoverArt")));
    }

    #[test]
    fn multi_url_failover_pins_winning_url_and_keeps_cache_intact() {
        struct FailoverTransport {
            local_up: Mutex<bool>,
            seen_urls: Mutex<Vec<String>>,
        }

        impl HttpTransport for FailoverTransport {
            fn get(&self, url: &str) -> Result<String, TransportError> {
                self.seen_urls.lock().expect("lock").push(url.to_string());
                if url.starts_with("http://192.168.1.165:4533") {
                    if *self.local_up.lock().expect("lock") {
                        if url.contains("/rest/getAlbumList2?") {
                            return Ok(r#"{"subsonic-response":{"status":"ok","version":"1.16.1","albumList2":{"album":[]}}}"#.to_string());
                        }
                        return Ok(OK_PING.to_string());
                    }
                    return Err(TransportError::new("Could not reach local Server"));
                }
                if url.starts_with("https://tailscale.example.ts.net") {
                    if url.contains("/rest/getAlbumList2?") {
                        return Ok(r#"{"subsonic-response":{"status":"ok","version":"1.16.1","albumList2":{"album":[]}}}"#.to_string());
                    }
                    return Ok(OK_PING.to_string());
                }
                Err(TransportError::new("Unknown host"))
            }
        }

        let transport = Arc::new(FailoverTransport {
            local_up: Mutex::new(false),
            seen_urls: Mutex::new(Vec::new()),
        });
        let creds = Arc::new(MemoryCredentialStore::new());
        let cache = Arc::new(MetadataCache::open_in_memory().expect("cache"));
        let core = AppCore::with_cache(transport.clone(), creds, cache);

        // Save with local unreachable and Tailscale reachable -> picks Tailscale and pins it.
        let saved = core.save_config(ServerConfig {
            url: "http://192.168.1.165:4533".to_string(),
            fallback_urls: vec!["https://tailscale.example.ts.net".to_string()],
            username: "alice".to_string(),
            password: "secret".to_string(),
        });
        assert!(saved.connected);
        assert_eq!(saved.url.as_deref(), Some("https://tailscale.example.ts.net"));
        assert_eq!(saved.primary_url.as_deref(), Some("http://192.168.1.165:4533"));
        assert_eq!(saved.fallback_urls, vec!["https://tailscale.example.ts.net".to_string()]);

        // Record a play under the canonical server key while pinned to Tailscale.
        core.record_play(
            Track {
                id: "tr-pin-1".to_string(),
                title: "Pinned Song".to_string(),
                artist: "Artist".to_string(),
                album: "Album".to_string(),
                album_id: None,
                artist_id: None,
                duration: Some(180),
                track_number: Some(1),
                disc_number: None,
                suffix: None,
                bit_rate: None,
                bit_depth: None,
                sampling_rate: None,
                cover_art_id: None,
                cover_art_url: None,
            },
            180,
        )
        .expect("record play");

        // Subsequent refresh_home uses pinned Tailscale URL (never retries local mid-session).
        transport.seen_urls.lock().expect("lock").clear();
        let _ = core.refresh_home().expect("refresh home via pinned url");
        let calls = transport.seen_urls.lock().expect("lock").clone();
        assert!(!calls.is_empty());
        assert!(calls.iter().all(|u| u.starts_with("https://tailscale.example.ts.net")));

        // Reconnect when local comes back up -> switches to local AND keeps recap/cache intact!
        *transport.local_up.lock().expect("lock") = true;
        let reconnected = core.get_status();
        assert!(reconnected.connected);
        assert_eq!(reconnected.url.as_deref(), Some("http://192.168.1.165:4533"));
        let probe = core.get_listening_recap(2026, None).expect("recap probe");
        let year = probe.available_years.first().copied().unwrap_or(2026);
        let recap = core.get_listening_recap(year, None).expect("recap after switch");
        assert_eq!(recap.total_plays, 1);
    }

    #[test]
    fn save_config_reuses_saved_password_when_updating_urls_with_empty_password() {
        let transport = Arc::new(ConfigurableTransport::new(Ok(OK_PING.to_string())));
        let creds = Arc::new(MemoryCredentialStore::new());
        let core = AppCore::new(transport, creds.clone());

        let initial = core.save_config(ServerConfig {
            url: "http://192.168.1.165:4533".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "saved-password".to_string(),
        });
        assert!(initial.connected);

        let updated = core.save_config(ServerConfig {
            url: "http://192.168.1.165:4533".to_string(),
            fallback_urls: vec!["https://tailscale.example.ts.net".to_string()],
            username: "alice".to_string(),
            password: String::new(),
        });
        assert!(updated.connected);
        assert_eq!(
            updated.fallback_urls,
            vec!["https://tailscale.example.ts.net".to_string()]
        );
        assert_eq!(
            creds.load().expect("load").expect("saved").password,
            "saved-password"
        );
    }

    #[test]
    fn is_newer_version_and_check_app_update_parse_manifest() {
        assert!(is_newer_version("0.1.0", "0.2.0"));
        assert!(is_newer_version("0.1.0", "v1.0.0"));
        assert!(!is_newer_version("0.1.0", "0.1.0"));
        assert!(!is_newer_version("1.2.0", "1.1.9"));
        assert!(!is_newer_version("0.1.0", "invalid"));

        let manifest = r#"{
            "version": "99.0.0",
            "notes": "New features!",
            "platforms": {
                "android": {
                    "url": "https://github.com/PHMC315/pingu-music-releases/releases/download/v99.0.0/pingu-music-android.apk"
                }
            }
        }"#;
        let transport = Arc::new(ConfigurableTransport::new(Ok(manifest.to_string())));
        let core = AppCore::new(transport, Arc::new(MemoryCredentialStore::new()));
        let info = core.check_app_update().expect("check update");
        assert!(info.update_available);
        assert_eq!(info.latest_version, "99.0.0");
        assert_eq!(info.notes.as_deref(), Some("New features!"));
        assert_eq!(
            info.android_apk_url.as_deref(),
            Some("https://github.com/PHMC315/pingu-music-releases/releases/download/v99.0.0/pingu-music-android.apk")
        );
    }
}
