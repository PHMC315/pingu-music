use std::fmt;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use url::Url;

pub const API_VERSION: &str = "1.16.1";
pub const CLIENT_NAME: &str = "pingu-music";
const HTTP_TIMEOUT: Duration = Duration::from_secs(10);
const PROBE_CONNECT_TIMEOUT: Duration = Duration::from_millis(1500);
const PROBE_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServerConfig {
    pub url: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fallback_urls: Vec<String>,
    pub username: String,
    pub password: String,
}

impl ServerConfig {
    pub fn single(url: impl Into<String>, username: impl Into<String>, password: impl Into<String>) -> Self {
        Self {
            url: url.into(),
            fallback_urls: Vec::new(),
            username: username.into(),
            password: password.into(),
        }
    }

    pub fn all_urls(&self) -> Vec<String> {
        let mut urls = Vec::with_capacity(1 + self.fallback_urls.len());
        let primary = self.url.trim().to_string();
        if !primary.is_empty() {
            urls.push(primary);
        }
        for raw in &self.fallback_urls {
            let trimmed = raw.trim().to_string();
            if !trimmed.is_empty() && !urls.contains(&trimmed) {
                urls.push(trimmed);
            }
        }
        urls
    }
}

impl fmt::Debug for ServerConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ServerConfig")
            .field("url", &self.url)
            .field("fallback_urls", &self.fallback_urls)
            .field("username", &self.username)
            .field("password", &"[REDACTED]")
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthParams {
    pub username: String,
    pub token: String,
    pub salt: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerError {
    pub message: String,
}

impl ServerError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

impl fmt::Display for ServerError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ServerError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TransportError {
    pub message: String,
}

impl TransportError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

pub trait HttpTransport: Send + Sync {
    fn get(&self, url: &str) -> Result<String, TransportError>;

    /// Fast probe GET used for multi-URL failover (short timeouts).
    fn get_fast(&self, url: &str) -> Result<String, TransportError> {
        self.get(url)
    }

    fn get_bytes(&self, _url: &str) -> Result<(Vec<u8>, String), TransportError> {
        Err(TransportError::new("Binary fetch not supported"))
    }
}

pub struct ReqwestTransport {
    client: reqwest::blocking::Client,
    probe_client: reqwest::blocking::Client,
}

impl ReqwestTransport {
    fn apply_platform_tls(
        builder: reqwest::blocking::ClientBuilder,
    ) -> reqwest::blocking::ClientBuilder {
        #[cfg(target_os = "android")]
        {
            let certs: Vec<reqwest::Certificate> = webpki_root_certs::TLS_SERVER_ROOT_CERTS
                .iter()
                .filter_map(|der| reqwest::Certificate::from_der(der.as_ref()).ok())
                .collect();
            return builder.tls_certs_only(certs);
        }
        #[cfg(not(target_os = "android"))]
        {
            builder
        }
    }

    pub fn new() -> Result<Self, TransportError> {
        // Use ring to avoid cmake/nasm toolchain requirements from aws-lc-rs on Windows.
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = Self::apply_platform_tls(reqwest::blocking::Client::builder())
            .timeout(HTTP_TIMEOUT)
            .build()
            .map_err(|err| TransportError::new(format!("Failed to initialize HTTP client: {err}")))?;
        let probe_client = Self::apply_platform_tls(reqwest::blocking::Client::builder())
            .connect_timeout(PROBE_CONNECT_TIMEOUT)
            .timeout(PROBE_TIMEOUT)
            .build()
            .map_err(|err| TransportError::new(format!("Failed to initialize HTTP probe client: {err}")))?;
        Ok(Self {
            client,
            probe_client,
        })
    }

    fn fetch_text(client: &reqwest::blocking::Client, url: &str) -> Result<String, TransportError> {
        let response = client.get(url).send().map_err(|err| {
            if err.is_timeout() {
                TransportError::new("Connection to Server timed out")
            } else if err.is_connect() {
                TransportError::new("Could not reach Server — check the URL and network connection")
            } else {
                TransportError::new("Unable to reach Server")
            }
        })?;

        let status = response.status();
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err(TransportError::new("Invalid username or password"));
        }
        if !status.is_success() {
            return Err(TransportError::new(format!(
                "Server responded with HTTP {} — verify the Navidrome URL",
                status.as_u16()
            )));
        }

        response
            .text()
            .map_err(|_| TransportError::new("Failed to read response from Server"))
    }
}

impl HttpTransport for ReqwestTransport {
    fn get(&self, url: &str) -> Result<String, TransportError> {
        Self::fetch_text(&self.client, url)
    }

    fn get_fast(&self, url: &str) -> Result<String, TransportError> {
        Self::fetch_text(&self.probe_client, url)
    }

    fn get_bytes(&self, url: &str) -> Result<(Vec<u8>, String), TransportError> {
        let response = self.client.get(url).send().map_err(|err| {
            if err.is_timeout() {
                TransportError::new("Connection to Server timed out")
            } else {
                TransportError::new("Could not fetch artwork from Server")
            }
        })?;

        let status = response.status();
        if !status.is_success() {
            return Err(TransportError::new(format!(
                "Artwork request failed with HTTP {}",
                status.as_u16()
            )));
        }

        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.split(';').next().unwrap_or(s).trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "image/jpeg".to_string());

        let bytes = response
            .bytes()
            .map_err(|_| TransportError::new("Failed to read artwork bytes from Server"))?;
        Ok((bytes.to_vec(), content_type))
    }
}

pub fn normalize_server_url(raw: &str) -> Result<String, ServerError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ServerError::new("Server URL is required"));
    }

    let mut parsed =
        Url::parse(trimmed).map_err(|_| ServerError::new("Enter a valid Server URL (for example, https://music.example.com)"))?;

    match parsed.scheme() {
        "http" | "https" => {}
        _ => {
            return Err(ServerError::new(
                "Server URL must start with http:// or https://",
            ));
        }
    }

    if parsed.host_str().is_none() {
        return Err(ServerError::new(
            "Enter a valid Server URL with a hostname or IP address",
        ));
    }

    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err(ServerError::new(
            "Server URL must not include a query string or fragment",
        ));
    }

    let cleaned_path = parsed.path().trim_end_matches('/').to_string();
    parsed.set_path(&cleaned_path);

    Ok(parsed.as_str().trim_end_matches('/').to_string())
}

pub fn generate_salt() -> Result<String, ServerError> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes)
        .map_err(|_| ServerError::new("Failed to generate authentication salt"))?;
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    Ok(out)
}

pub fn compute_token(password: &str, salt: &str) -> String {
    let digest = md5::compute(format!("{password}{salt}"));
    format!("{digest:x}")
}

pub fn build_auth_params(username: &str, password: &str, salt: &str) -> AuthParams {
    AuthParams {
        username: username.to_string(),
        token: compute_token(password, salt),
        salt: salt.to_string(),
    }
}

pub fn build_endpoint_url(
    base_url: &str,
    endpoint: &str,
    username: &str,
    password: &str,
    salt: &str,
) -> Result<String, ServerError> {
    build_endpoint_url_with_params(base_url, endpoint, username, password, salt, &[], true)
}

pub fn build_endpoint_url_with_params(
    base_url: &str,
    endpoint: &str,
    username: &str,
    password: &str,
    salt: &str,
    extra_params: &[(&str, &str)],
    json_format: bool,
) -> Result<String, ServerError> {
    let normalized = normalize_server_url(base_url)?;
    let endpoint_trimmed = endpoint.trim_start_matches('/');
    let mut url = Url::parse(&format!("{normalized}/rest/{endpoint_trimmed}"))
        .map_err(|_| ServerError::new("Invalid Server URL"))?;

    let auth = build_auth_params(username, password, salt);
    {
        let mut pairs = url.query_pairs_mut();
        pairs
            .append_pair("u", &auth.username)
            .append_pair("t", &auth.token)
            .append_pair("s", &auth.salt)
            .append_pair("v", API_VERSION)
            .append_pair("c", CLIENT_NAME);
        if json_format {
            pairs.append_pair("f", "json");
        }
        for (key, value) in extra_params {
            pairs.append_pair(key, value);
        }
    }

    Ok(url.into())
}

pub fn build_cover_art_url(
    base_url: &str,
    username: &str,
    password: &str,
    salt: &str,
    cover_art_id: &str,
    size: Option<u32>,
) -> Result<String, ServerError> {
    let size_string = size.map(|s| s.to_string());
    let mut params = vec![("id", cover_art_id)];
    if let Some(ref s) = size_string {
        params.push(("size", s.as_str()));
    }
    build_endpoint_url_with_params(
        base_url,
        "getCoverArt",
        username,
        password,
        salt,
        &params,
        false,
    )
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StreamQuality {
    #[default]
    Original,
    Transcoded,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RepeatMode {
    #[default]
    Off,
    All,
    One,
}

pub fn build_stream_url(
    base_url: &str,
    username: &str,
    password: &str,
    salt: &str,
    track_id: &str,
    quality: StreamQuality,
) -> Result<String, ServerError> {
    let trimmed_id = track_id.trim();
    if trimmed_id.is_empty() {
        return Err(ServerError::new("Track ID is required"));
    }
    let params: Vec<(&str, &str)> = match quality {
        StreamQuality::Original => vec![("id", trimmed_id), ("format", "raw")],
        StreamQuality::Transcoded => vec![
            ("id", trimmed_id),
            ("maxBitRate", "192"),
            ("format", "opus"),
        ],
    };
    build_endpoint_url_with_params(
        base_url,
        "stream",
        username,
        password,
        salt,
        &params,
        false,
    )
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Album {
    pub id: String,
    pub name: String,
    pub artist: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artist_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genre: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Artist {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub comment: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub album_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artist_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub track_number: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub disc_number: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub suffix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bit_rate: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bit_depth: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sampling_rate: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumDetail {
    pub album: Album,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistDetail {
    pub artist: Artist,
    pub albums: Vec<Album>,
    pub top_tracks: Vec<Track>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistDetail {
    pub playlist: Playlist,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FavoriteKind {
    Track,
    Album,
    Artist,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FavoritesData {
    pub albums: Vec<Album>,
    pub artists: Vec<Artist>,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeData {
    pub recently_played: Vec<Album>,
    pub recently_added: Vec<Album>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synced_at: Option<u64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryData {
    pub albums: Vec<Album>,
    pub artists: Vec<Artist>,
    pub playlists: Vec<Playlist>,
    pub favorites: FavoritesData,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub synced_at: Option<u64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResults {
    pub tracks: Vec<Track>,
    pub albums: Vec<Album>,
    pub artists: Vec<Artist>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedPlaybackState {
    #[serde(default)]
    pub queue: Vec<Track>,
    #[serde(default)]
    pub current_index: Option<usize>,
    #[serde(default)]
    pub position_seconds: f64,
    #[serde(default)]
    pub quality: StreamQuality,
    #[serde(default)]
    pub shuffle: bool,
    #[serde(default)]
    pub repeat: RepeatMode,
    #[serde(default = "default_volume")]
    pub volume: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<u64>,
}

fn default_volume() -> f64 {
    1.0
}

impl Default for PersistedPlaybackState {
    fn default() -> Self {
        Self {
            queue: Vec::new(),
            current_index: None,
            position_seconds: 0.0,
            quality: StreamQuality::Original,
            shuffle: false,
            repeat: RepeatMode::Off,
            volume: 1.0,
            updated_at: None,
        }
    }
}

pub fn strip_playback_state_urls(mut state: PersistedPlaybackState) -> PersistedPlaybackState {
    for track in &mut state.queue {
        track.cover_art_url = None;
    }
    if !state.position_seconds.is_finite() || state.position_seconds < 0.0 {
        state.position_seconds = 0.0;
    }
    if !state.volume.is_finite() {
        state.volume = 1.0;
    } else {
        state.volume = state.volume.clamp(0.0, 1.0);
    }
    if state.queue.is_empty() {
        state.current_index = None;
        state.position_seconds = 0.0;
    } else if let Some(idx) = state.current_index {
        if idx >= state.queue.len() {
            state.current_index = Some(0);
            state.position_seconds = 0.0;
        }
    }
    state
}

pub fn sign_playback_state_urls(
    mut state: PersistedPlaybackState,
    config: &ServerConfig,
    salt: &str,
) -> PersistedPlaybackState {
    for track in &mut state.queue {
        track.cover_art_url = sign_opt_cover(config, salt, track.cover_art_id.as_deref());
    }
    state
}

const COVER_ART_SIZE: u32 = 300;
const ALBUM_PAGE_SIZE: usize = 500;
const MAX_ALBUM_PAGES: usize = 50;

fn sign_opt_cover(
    config: &ServerConfig,
    salt: &str,
    cover_art_id: Option<&str>,
) -> Option<String> {
    let id = cover_art_id?;
    if id.is_empty() {
        return None;
    }
    build_cover_art_url(
        &config.url,
        &config.username,
        &config.password,
        salt,
        id,
        Some(COVER_ART_SIZE),
    )
    .ok()
}

pub fn strip_home_urls(mut data: HomeData) -> HomeData {
    for album in &mut data.recently_played {
        album.cover_art_url = None;
    }
    for album in &mut data.recently_added {
        album.cover_art_url = None;
    }
    data
}

pub fn sign_home_urls(mut data: HomeData, config: &ServerConfig, salt: &str) -> HomeData {
    for album in &mut data.recently_played {
        album.cover_art_url = sign_opt_cover(config, salt, album.cover_art_id.as_deref());
    }
    for album in &mut data.recently_added {
        album.cover_art_url = sign_opt_cover(config, salt, album.cover_art_id.as_deref());
    }
    data
}

pub fn strip_library_urls(mut data: LibraryData) -> LibraryData {
    for album in &mut data.albums {
        album.cover_art_url = None;
    }
    for artist in &mut data.artists {
        artist.cover_art_url = None;
    }
    for playlist in &mut data.playlists {
        playlist.cover_art_url = None;
    }
    for album in &mut data.favorites.albums {
        album.cover_art_url = None;
    }
    for artist in &mut data.favorites.artists {
        artist.cover_art_url = None;
    }
    for track in &mut data.favorites.tracks {
        track.cover_art_url = None;
    }
    data
}

pub fn sign_library_urls(mut data: LibraryData, config: &ServerConfig, salt: &str) -> LibraryData {
    for album in &mut data.albums {
        album.cover_art_url = sign_opt_cover(config, salt, album.cover_art_id.as_deref());
    }
    for artist in &mut data.artists {
        artist.cover_art_url = sign_opt_cover(config, salt, artist.cover_art_id.as_deref());
    }
    for playlist in &mut data.playlists {
        playlist.cover_art_url = sign_opt_cover(config, salt, playlist.cover_art_id.as_deref());
    }
    for album in &mut data.favorites.albums {
        album.cover_art_url = sign_opt_cover(config, salt, album.cover_art_id.as_deref());
    }
    for artist in &mut data.favorites.artists {
        artist.cover_art_url = sign_opt_cover(config, salt, artist.cover_art_id.as_deref());
    }
    for track in &mut data.favorites.tracks {
        track.cover_art_url = sign_opt_cover(config, salt, track.cover_art_id.as_deref());
    }
    data
}

pub fn sign_search_results_urls(
    mut data: SearchResults,
    config: &ServerConfig,
    salt: &str,
) -> SearchResults {
    for track in &mut data.tracks {
        track.cover_art_url = sign_opt_cover(config, salt, track.cover_art_id.as_deref());
    }
    for album in &mut data.albums {
        album.cover_art_url = sign_opt_cover(config, salt, album.cover_art_id.as_deref());
    }
    for artist in &mut data.artists {
        artist.cover_art_url = sign_opt_cover(config, salt, artist.cover_art_id.as_deref());
    }
    data
}

pub fn sign_album_detail_urls(
    mut detail: AlbumDetail,
    config: &ServerConfig,
    salt: &str,
) -> AlbumDetail {
    detail.album.cover_art_url =
        sign_opt_cover(config, salt, detail.album.cover_art_id.as_deref());
    for track in &mut detail.tracks {
        track.cover_art_url = sign_opt_cover(config, salt, track.cover_art_id.as_deref());
    }
    detail
}

pub fn sign_artist_detail_urls(
    mut detail: ArtistDetail,
    config: &ServerConfig,
    salt: &str,
) -> ArtistDetail {
    detail.artist.cover_art_url =
        sign_opt_cover(config, salt, detail.artist.cover_art_id.as_deref());
    for album in &mut detail.albums {
        album.cover_art_url = sign_opt_cover(config, salt, album.cover_art_id.as_deref());
    }
    for track in &mut detail.top_tracks {
        track.cover_art_url = sign_opt_cover(config, salt, track.cover_art_id.as_deref());
    }
    detail
}

pub fn sign_favorites_urls(
    mut favorites: FavoritesData,
    config: &ServerConfig,
    salt: &str,
) -> FavoritesData {
    for album in &mut favorites.albums {
        album.cover_art_url = sign_opt_cover(config, salt, album.cover_art_id.as_deref());
    }
    for artist in &mut favorites.artists {
        artist.cover_art_url = sign_opt_cover(config, salt, artist.cover_art_id.as_deref());
    }
    for track in &mut favorites.tracks {
        track.cover_art_url = sign_opt_cover(config, salt, track.cover_art_id.as_deref());
    }
    favorites
}

pub fn sign_playlists_urls(
    mut playlists: Vec<Playlist>,
    config: &ServerConfig,
    salt: &str,
) -> Vec<Playlist> {
    for playlist in &mut playlists {
        playlist.cover_art_url = sign_opt_cover(config, salt, playlist.cover_art_id.as_deref());
    }
    playlists
}

pub fn sign_playlist_detail_urls(
    mut detail: PlaylistDetail,
    config: &ServerConfig,
    salt: &str,
) -> PlaylistDetail {
    detail.playlist.cover_art_url =
        sign_opt_cover(config, salt, detail.playlist.cover_art_id.as_deref());
    for track in &mut detail.tracks {
        track.cover_art_url = sign_opt_cover(config, salt, track.cover_art_id.as_deref());
    }
    detail
}

#[derive(Deserialize)]
struct SubsonicEnvelope {
    #[serde(rename = "subsonic-response")]
    response: SubsonicResponse,
}

#[derive(Deserialize)]
struct SubsonicResponse {
    status: String,
    error: Option<SubsonicError>,
    #[serde(rename = "albumList2")]
    album_list2: Option<WireAlbumList2>,
    album: Option<WireAlbumDetail>,
    artist: Option<WireArtistDetail>,
    #[serde(rename = "topSongs")]
    top_songs: Option<WireTopSongs>,
    playlist: Option<WirePlaylistDetail>,
    artists: Option<WireArtists>,
    playlists: Option<WirePlaylists>,
    starred2: Option<WireStarred2>,
    #[serde(rename = "searchResult3")]
    search_result3: Option<WireSearchResult3>,
    #[serde(rename = "lyricsList")]
    lyrics_list: Option<WireLyricsList>,
}

#[derive(Deserialize)]
struct WireSearchResult3 {
    #[serde(default)]
    artist: Vec<WireArtist>,
    #[serde(default)]
    album: Vec<WireAlbum>,
    #[serde(default)]
    song: Vec<WireTrack>,
}

#[derive(Deserialize)]
struct WireAlbumList2 {
    #[serde(default)]
    album: Vec<WireAlbum>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WireAlbum {
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    artist: String,
    artist_id: Option<String>,
    cover_art: Option<String>,
    year: Option<u32>,
    genre: Option<String>,
    song_count: Option<u32>,
    duration: Option<u32>,
}

impl From<WireAlbum> for Album {
    fn from(wire: WireAlbum) -> Self {
        Album {
            id: wire.id,
            name: if wire.name.is_empty() {
                "Untitled Album".to_string()
            } else {
                wire.name
            },
            artist: if wire.artist.is_empty() {
                "Unknown Artist".to_string()
            } else {
                wire.artist
            },
            artist_id: wire.artist_id,
            cover_art_id: wire.cover_art,
            cover_art_url: None,
            year: wire.year,
            genre: wire.genre.filter(|g| !g.trim().is_empty()),
            track_count: wire.song_count,
            duration: wire.duration,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WireAlbumDetail {
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    artist: String,
    artist_id: Option<String>,
    cover_art: Option<String>,
    year: Option<u32>,
    genre: Option<String>,
    song_count: Option<u32>,
    duration: Option<u32>,
    #[serde(default)]
    song: Vec<WireTrack>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WireArtistDetail {
    id: String,
    #[serde(default)]
    name: String,
    album_count: Option<u32>,
    cover_art: Option<String>,
    #[serde(default)]
    album: Vec<WireAlbum>,
}

#[derive(Deserialize)]
struct WireTopSongs {
    #[serde(default)]
    song: Vec<WireTrack>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WirePlaylistDetail {
    id: String,
    #[serde(default)]
    name: String,
    comment: Option<String>,
    song_count: Option<u32>,
    duration: Option<u32>,
    cover_art: Option<String>,
    #[serde(default)]
    entry: Vec<WireTrack>,
}

#[derive(Deserialize)]
struct WireArtists {
    #[serde(default)]
    index: Vec<WireArtistIndex>,
}

#[derive(Deserialize)]
struct WireArtistIndex {
    #[serde(default)]
    artist: Vec<WireArtist>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WireArtist {
    id: String,
    #[serde(default)]
    name: String,
    album_count: Option<u32>,
    cover_art: Option<String>,
}

impl From<WireArtist> for Artist {
    fn from(wire: WireArtist) -> Self {
        Artist {
            id: wire.id,
            name: if wire.name.is_empty() {
                "Unknown Artist".to_string()
            } else {
                wire.name
            },
            album_count: wire.album_count,
            cover_art_id: wire.cover_art,
            cover_art_url: None,
        }
    }
}

#[derive(Deserialize)]
struct WirePlaylists {
    #[serde(default)]
    playlist: Vec<WirePlaylist>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WirePlaylist {
    id: String,
    #[serde(default)]
    name: String,
    comment: Option<String>,
    song_count: Option<u32>,
    duration: Option<u32>,
    cover_art: Option<String>,
}

impl From<WirePlaylist> for Playlist {
    fn from(wire: WirePlaylist) -> Self {
        Playlist {
            id: wire.id,
            name: if wire.name.is_empty() {
                "Untitled Playlist".to_string()
            } else {
                wire.name
            },
            comment: wire.comment.filter(|c| !c.trim().is_empty()),
            track_count: wire.song_count,
            duration: wire.duration,
            cover_art_id: wire.cover_art,
            cover_art_url: None,
        }
    }
}

#[derive(Deserialize)]
struct WireStarred2 {
    #[serde(default)]
    album: Vec<WireAlbum>,
    #[serde(default)]
    artist: Vec<WireArtist>,
    #[serde(default)]
    song: Vec<WireTrack>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WireTrack {
    id: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    artist: String,
    #[serde(default)]
    album: String,
    album_id: Option<String>,
    artist_id: Option<String>,
    duration: Option<u32>,
    track: Option<u32>,
    disc_number: Option<u32>,
    suffix: Option<String>,
    bit_rate: Option<u32>,
    bit_depth: Option<u32>,
    sampling_rate: Option<u32>,
    cover_art: Option<String>,
}

impl From<WireTrack> for Track {
    fn from(wire: WireTrack) -> Self {
        Track {
            id: wire.id,
            title: if wire.title.is_empty() {
                "Untitled Track".to_string()
            } else {
                wire.title
            },
            artist: if wire.artist.is_empty() {
                "Unknown Artist".to_string()
            } else {
                wire.artist
            },
            album: if wire.album.is_empty() {
                "Unknown Album".to_string()
            } else {
                wire.album
            },
            album_id: wire.album_id,
            artist_id: wire.artist_id,
            duration: wire.duration,
            track_number: wire.track,
            disc_number: wire.disc_number,
            suffix: wire.suffix.filter(|s| !s.trim().is_empty()),
            bit_rate: wire.bit_rate,
            bit_depth: wire.bit_depth,
            sampling_rate: wire.sampling_rate,
            cover_art_id: wire.cover_art,
            cover_art_url: None,
        }
    }
}

#[derive(Deserialize)]
struct SubsonicError {
    code: i32,
    message: Option<String>,
}

fn parse_envelope(body: &str) -> Result<SubsonicResponse, ServerError> {
    let envelope: SubsonicEnvelope = serde_json::from_str(body)
        .map_err(|_| ServerError::new("Invalid response from Server — verify the Navidrome URL"))?;

    match envelope.response.status.as_str() {
        "ok" => Ok(envelope.response),
        "failed" => {
            let err = envelope.response.error;
            let message = match err {
                Some(SubsonicError { code: 40..=44, .. }) => {
                    "Invalid username or password".to_string()
                }
                Some(SubsonicError {
                    message: Some(msg), ..
                }) if !msg.trim().is_empty() => msg,
                _ => "Server rejected the connection".to_string(),
            };
            Err(ServerError::new(message))
        }
        _ => Err(ServerError::new(
            "Invalid response from Server — verify the Navidrome URL",
        )),
    }
}

pub fn parse_ping_response(body: &str) -> Result<(), ServerError> {
    parse_envelope(body).map(|_| ())
}

pub fn parse_album_list2_response(body: &str) -> Result<Vec<Album>, ServerError> {
    let response = parse_envelope(body)?;
    Ok(response
        .album_list2
        .map(|list| list.album.into_iter().map(Album::from).collect())
        .unwrap_or_default())
}

pub fn parse_artists_response(body: &str) -> Result<Vec<Artist>, ServerError> {
    let response = parse_envelope(body)?;
    Ok(response
        .artists
        .map(|artists| {
            artists
                .index
                .into_iter()
                .flat_map(|group| group.artist.into_iter().map(Artist::from))
                .collect()
        })
        .unwrap_or_default())
}

pub fn parse_playlists_response(body: &str) -> Result<Vec<Playlist>, ServerError> {
    let response = parse_envelope(body)?;
    Ok(response
        .playlists
        .map(|playlists| playlists.playlist.into_iter().map(Playlist::from).collect())
        .unwrap_or_default())
}

pub fn parse_starred2_response(body: &str) -> Result<FavoritesData, ServerError> {
    let response = parse_envelope(body)?;
    Ok(response
        .starred2
        .map(|starred| FavoritesData {
            albums: starred.album.into_iter().map(Album::from).collect(),
            artists: starred.artist.into_iter().map(Artist::from).collect(),
            tracks: starred.song.into_iter().map(Track::from).collect(),
        })
        .unwrap_or_default())
}

pub fn parse_search3_response(body: &str) -> Result<SearchResults, ServerError> {
    let response = parse_envelope(body)?;
    Ok(response
        .search_result3
        .map(|result| SearchResults {
            tracks: result.song.into_iter().map(Track::from).collect(),
            albums: result.album.into_iter().map(Album::from).collect(),
            artists: result.artist.into_iter().map(Artist::from).collect(),
        })
        .unwrap_or_default())
}

pub fn parse_album_response(body: &str) -> Result<AlbumDetail, ServerError> {
    let response = parse_envelope(body)?;
    let wire = response
        .album
        .ok_or_else(|| ServerError::new("Album not found"))?;
    let mut tracks: Vec<Track> = wire.song.into_iter().map(Track::from).collect();
    tracks.sort_by_key(|track| {
        (
            track.disc_number.unwrap_or(1),
            track.track_number.unwrap_or(u32::MAX),
        )
    });
    let album = Album {
        id: wire.id,
        name: if wire.name.is_empty() {
            "Untitled Album".to_string()
        } else {
            wire.name
        },
        artist: if wire.artist.is_empty() {
            "Unknown Artist".to_string()
        } else {
            wire.artist
        },
        artist_id: wire.artist_id,
        cover_art_id: wire.cover_art,
        cover_art_url: None,
        year: wire.year,
        genre: wire.genre.filter(|g| !g.trim().is_empty()),
        track_count: wire.song_count,
        duration: wire.duration,
    };
    Ok(AlbumDetail { album, tracks })
}

pub fn parse_artist_response(body: &str) -> Result<(Artist, Vec<Album>), ServerError> {
    let response = parse_envelope(body)?;
    let wire = response
        .artist
        .ok_or_else(|| ServerError::new("Artist not found"))?;
    let artist = Artist {
        id: wire.id,
        name: if wire.name.is_empty() {
            "Unknown Artist".to_string()
        } else {
            wire.name
        },
        album_count: wire.album_count,
        cover_art_id: wire.cover_art,
        cover_art_url: None,
    };
    let albums = wire.album.into_iter().map(Album::from).collect();
    Ok((artist, albums))
}

pub fn parse_top_songs_response(body: &str) -> Result<Vec<Track>, ServerError> {
    let response = parse_envelope(body)?;
    Ok(response
        .top_songs
        .map(|top| top.song.into_iter().map(Track::from).collect())
        .unwrap_or_default())
}

pub fn parse_playlist_response(body: &str) -> Result<PlaylistDetail, ServerError> {
    let response = parse_envelope(body)?;
    let wire = response
        .playlist
        .ok_or_else(|| ServerError::new("Playlist not found"))?;
    let playlist = Playlist {
        id: wire.id,
        name: if wire.name.is_empty() {
            "Untitled Playlist".to_string()
        } else {
            wire.name
        },
        comment: wire.comment.filter(|c| !c.trim().is_empty()),
        track_count: wire.song_count,
        duration: wire.duration,
        cover_art_id: wire.cover_art,
        cover_art_url: None,
    };
    let tracks = wire.entry.into_iter().map(Track::from).collect();
    Ok(PlaylistDetail { playlist, tracks })
}
pub fn get_album_list2(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    list_type: &str,
    size: usize,
    offset: usize,
) -> Result<Vec<Album>, ServerError> {
    let size_s = size.to_string();
    let offset_s = offset.to_string();
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "getAlbumList2",
        &config.username,
        &config.password,
        salt,
        &[("type", list_type), ("size", &size_s), ("offset", &offset_s)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_album_list2_response(&body)
}

pub fn get_all_albums(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
) -> Result<Vec<Album>, ServerError> {
    let mut all = Vec::new();
    for page in 0..MAX_ALBUM_PAGES {
        let offset = page * ALBUM_PAGE_SIZE;
        let batch = get_album_list2(
            transport,
            config,
            salt,
            "alphabeticalByName",
            ALBUM_PAGE_SIZE,
            offset,
        )?;
        let count = batch.len();
        all.extend(batch);
        if count < ALBUM_PAGE_SIZE {
            break;
        }
    }
    Ok(all)
}

pub fn get_artists(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
) -> Result<Vec<Artist>, ServerError> {
    let endpoint_url = build_endpoint_url(
        &config.url,
        "getArtists",
        &config.username,
        &config.password,
        salt,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_artists_response(&body)
}

pub fn get_playlists(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
) -> Result<Vec<Playlist>, ServerError> {
    let endpoint_url = build_endpoint_url(
        &config.url,
        "getPlaylists",
        &config.username,
        &config.password,
        salt,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_playlists_response(&body)
}

pub fn get_starred2(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
) -> Result<FavoritesData, ServerError> {
    let endpoint_url = build_endpoint_url(
        &config.url,
        "getStarred2",
        &config.username,
        &config.password,
        salt,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_starred2_response(&body)
}

pub fn search3(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    query: &str,
) -> Result<SearchResults, ServerError> {
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "search3",
        &config.username,
        &config.password,
        salt,
        &[("query", query)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_search3_response(&body)
}

pub fn get_album(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    id: &str,
) -> Result<AlbumDetail, ServerError> {
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "getAlbum",
        &config.username,
        &config.password,
        salt,
        &[("id", id)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_album_response(&body)
}

pub fn get_artist(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    id: &str,
) -> Result<(Artist, Vec<Album>), ServerError> {
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "getArtist",
        &config.username,
        &config.password,
        salt,
        &[("id", id)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_artist_response(&body)
}

pub fn get_top_songs(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    artist_name: &str,
    count: usize,
) -> Result<Vec<Track>, ServerError> {
    let count_s = count.to_string();
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "getTopSongs",
        &config.username,
        &config.password,
        salt,
        &[("artist", artist_name), ("count", &count_s)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_top_songs_response(&body)
}

pub fn get_artist_detail(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    id: &str,
) -> Result<ArtistDetail, ServerError> {
    let (artist, albums) = get_artist(transport, config, salt, id)?;
    let top_tracks = get_top_songs(transport, config, salt, &artist.name, 10)?;
    Ok(ArtistDetail {
        artist,
        albums,
        top_tracks,
    })
}

pub fn get_playlist(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    id: &str,
) -> Result<PlaylistDetail, ServerError> {
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "getPlaylist",
        &config.username,
        &config.password,
        salt,
        &[("id", id)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_playlist_response(&body)
}

pub fn scrobble(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    track_id: &str,
    submission: bool,
) -> Result<(), ServerError> {
    let trimmed_id = track_id.trim();
    if trimmed_id.is_empty() {
        return Err(ServerError::new("Track ID is required"));
    }
    let submission_param = if submission { "true" } else { "false" };
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "scrobble",
        &config.username,
        &config.password,
        salt,
        &[("id", trimmed_id), ("submission", submission_param)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_envelope(&body).map(|_| ())
}

pub fn set_favorite(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    kind: FavoriteKind,
    id: &str,
    starred: bool,
) -> Result<(), ServerError> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Err(ServerError::new("Item ID is required"));
    }
    let endpoint = if starred { "star" } else { "unstar" };
    let param_key = match kind {
        FavoriteKind::Track => "id",
        FavoriteKind::Album => "albumId",
        FavoriteKind::Artist => "artistId",
    };
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        endpoint,
        &config.username,
        &config.password,
        salt,
        &[(param_key, trimmed)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_envelope(&body).map(|_| ())
}

pub fn create_playlist(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    name: &str,
    track_ids: &[String],
) -> Result<(), ServerError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(ServerError::new("Playlist name is required"));
    }
    let mut params: Vec<(&str, &str)> = Vec::with_capacity(1 + track_ids.len());
    params.push(("name", trimmed));
    for id in track_ids {
        params.push(("songId", id.as_str()));
    }
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "createPlaylist",
        &config.username,
        &config.password,
        salt,
        &params,
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_envelope(&body).map(|_| ())
}

pub fn update_playlist(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    playlist_id: &str,
    song_ids_to_add: &[String],
    song_indexes_to_remove: &[usize],
) -> Result<(), ServerError> {
    let trimmed = playlist_id.trim();
    if trimmed.is_empty() {
        return Err(ServerError::new("Playlist ID is required"));
    }
    let remove_strings: Vec<String> = song_indexes_to_remove
        .iter()
        .map(|i| i.to_string())
        .collect();
    let mut params: Vec<(&str, &str)> =
        Vec::with_capacity(1 + song_ids_to_add.len() + remove_strings.len());
    params.push(("playlistId", trimmed));
    for id in song_ids_to_add {
        params.push(("songIdToAdd", id.as_str()));
    }
    for idx in &remove_strings {
        params.push(("songIndexToRemove", idx.as_str()));
    }
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "updatePlaylist",
        &config.username,
        &config.password,
        salt,
        &params,
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_envelope(&body).map(|_| ())
}

pub fn delete_playlist(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    playlist_id: &str,
) -> Result<(), ServerError> {
    let trimmed = playlist_id.trim();
    if trimmed.is_empty() {
        return Err(ServerError::new("Playlist ID is required"));
    }
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "deletePlaylist",
        &config.username,
        &config.password,
        salt,
        &[("id", trimmed)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_envelope(&body).map(|_| ())
}

pub fn validate_credentials(config: &ServerConfig) -> Result<ServerConfig, ServerError> {
    let url = normalize_server_url(&config.url)?;
    let mut fallback_urls = Vec::with_capacity(config.fallback_urls.len());
    for raw in &config.fallback_urls {
        if raw.trim().is_empty() {
            continue;
        }
        let normalized = normalize_server_url(raw)?;
        if normalized != url && !fallback_urls.contains(&normalized) {
            fallback_urls.push(normalized);
        }
    }
    let username = config.username.trim().to_string();
    if username.is_empty() {
        return Err(ServerError::new("Username is required"));
    }
    if config.password.is_empty() {
        return Err(ServerError::new("Password is required"));
    }
    Ok(ServerConfig {
        url,
        fallback_urls,
        username,
        password: config.password.clone(),
    })
}

pub fn ping_server(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
) -> Result<ServerConfig, ServerError> {
    let validated = validate_credentials(config)?;
    let endpoint_url = build_endpoint_url(
        &validated.url,
        "ping",
        &validated.username,
        &validated.password,
        salt,
    )?;

    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;

    parse_ping_response(&body)?;
    Ok(validated)
}

/// Probes all configured URLs in parallel (using fast timeouts) and picks the
/// highest-priority URL that succeeds without waiting for slower lower-priority
/// candidates. Returns `(normalized_config, winning_url)`.
pub fn resolve_best_server_config(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
) -> Result<(ServerConfig, String), ServerError> {
    let validated = validate_credentials(config)?;
    let urls = validated.all_urls();
    if urls.len() <= 1 {
        let pinged = ping_server(transport, &validated, salt)?;
        let winner = pinged.url.clone();
        return Ok((pinged, winner));
    }

    let (tx, rx) = std::sync::mpsc::channel::<(usize, Result<String, ServerError>)>();
    let count = urls.len();

    std::thread::scope(|scope| {
        for (idx, candidate_url) in urls.iter().enumerate() {
            let tx = tx.clone();
            let username = &validated.username;
            let password = &validated.password;
            scope.spawn(move || {
                let res = build_endpoint_url(candidate_url, "ping", username, password, salt)
                    .and_then(|endpoint| {
                        transport
                            .get_fast(&endpoint)
                            .map_err(|err| ServerError::new(err.message))
                    })
                    .and_then(|body| parse_ping_response(&body))
                    .map(|_| candidate_url.clone());
                let _ = tx.send((idx, res));
            });
        }
        drop(tx);

        #[derive(Clone)]
        enum Outcome {
            Pending,
            Ok(String),
            Err(String),
        }

        let mut outcomes = vec![Outcome::Pending; count];
        let mut received = 0usize;

        while received < count {
            let Ok((idx, res)) = rx.recv() else {
                break;
            };
            received += 1;
            outcomes[idx] = match res {
                Ok(winner) => Outcome::Ok(winner),
                Err(err) => Outcome::Err(err.message),
            };

            // Pick the highest-priority URL that succeeded once every higher-priority
            // URL has definitively failed.
            for outcome in &outcomes {
                match outcome {
                    Outcome::Ok(winner) => {
                        return Ok((validated.clone(), winner.clone()));
                    }
                    Outcome::Err(_) => continue,
                    Outcome::Pending => break,
                }
            }
        }

        // All URLs failed — prefer surfacing an authentication error if any returned one.
        let mut first_error: Option<String> = None;
        for outcome in outcomes {
            if let Outcome::Err(msg) = outcome {
                if msg.to_lowercase().contains("invalid username or password") {
                    return Err(ServerError::new(msg));
                }
                if first_error.is_none() {
                    first_error = Some(msg);
                }
            }
        }
        Err(ServerError::new(
            first_error.unwrap_or_else(|| "Could not reach Server".to_string()),
        ))
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_ms: Option<u64>,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackLyrics {
    pub synced: bool,
    pub lines: Vec<LyricLine>,
}

#[derive(Debug, Deserialize)]
struct WireLyricsList {
    #[serde(rename = "structuredLyrics", default)]
    structured_lyrics: Vec<WireStructuredLyrics>,
}

#[derive(Debug, Deserialize)]
struct WireStructuredLyrics {
    #[serde(default)]
    synced: bool,
    #[serde(default)]
    line: Vec<WireLyricLine>,
}

#[derive(Debug, Deserialize)]
struct WireLyricLine {
    start: Option<u64>,
    #[serde(default)]
    value: String,
}

pub fn parse_lyrics_response(body: &str) -> Result<Option<TrackLyrics>, ServerError> {
    let response = parse_envelope(body)?;
    let list = response
        .lyrics_list
        .map(|l| l.structured_lyrics)
        .unwrap_or_default();

    let to_lyrics = |entry: &WireStructuredLyrics| TrackLyrics {
        synced: entry.synced,
        lines: entry
            .line
            .iter()
            .map(|l| LyricLine {
                start_ms: l.start,
                value: l.value.clone(),
            })
            .collect(),
    };

    if let Some(synced) = list.iter().find(|entry| entry.synced && !entry.line.is_empty()) {
        return Ok(Some(to_lyrics(synced)));
    }
    if let Some(plain) = list.iter().find(|entry| !entry.line.is_empty()) {
        return Ok(Some(to_lyrics(plain)));
    }
    Ok(None)
}

pub fn get_lyrics_by_song_id(
    transport: &dyn HttpTransport,
    config: &ServerConfig,
    salt: &str,
    track_id: &str,
) -> Result<Option<TrackLyrics>, ServerError> {
    let trimmed = track_id.trim();
    if trimmed.is_empty() {
        return Err(ServerError::new("Track ID is required"));
    }
    let endpoint_url = build_endpoint_url_with_params(
        &config.url,
        "getLyricsBySongId",
        &config.username,
        &config.password,
        salt,
        &[("id", trimmed)],
        true,
    )?;
    let body = transport
        .get(&endpoint_url)
        .map_err(|err| ServerError::new(err.message))?;
    parse_lyrics_response(&body)
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;

    struct StubTransport {
        response: Result<String, TransportError>,
        captured_urls: Mutex<Vec<String>>,
    }

    impl StubTransport {
        fn ok(body: &str) -> Self {
            Self {
                response: Ok(body.to_string()),
                captured_urls: Mutex::new(Vec::new()),
            }
        }

        fn err(message: &str) -> Self {
            Self {
                response: Err(TransportError::new(message)),
                captured_urls: Mutex::new(Vec::new()),
            }
        }

        fn last_url(&self) -> Option<String> {
            self.captured_urls.lock().expect("lock urls").last().cloned()
        }
    }

    impl HttpTransport for StubTransport {
        fn get(&self, url: &str) -> Result<String, TransportError> {
            self.captured_urls
                .lock()
                .expect("lock urls")
                .push(url.to_string());
            self.response.clone()
        }
    }

    #[test]
    fn compute_token_matches_opensubsonic_md5_password_plus_salt() {
        // OpenSubsonic spec example: md5("sesame" + "c19b2d") = 26719a1196d2a940705a59634eb18eab
        assert_eq!(
            compute_token("sesame", "c19b2d"),
            "26719a1196d2a940705a59634eb18eab"
        );
    }

    #[test]
    fn build_endpoint_url_includes_all_required_opensubsonic_params() {
        let url = build_endpoint_url(
            "https://music.example.com/navidrome/",
            "ping",
            "alice",
            "sesame",
            "c19b2d",
        )
        .expect("build url");

        let parsed = Url::parse(&url).expect("parse url");
        assert_eq!(parsed.scheme(), "https");
        assert_eq!(parsed.host_str(), Some("music.example.com"));
        assert_eq!(parsed.path(), "/navidrome/rest/ping");

        let params: std::collections::HashMap<_, _> = parsed.query_pairs().into_owned().collect();
        assert_eq!(params.get("u").map(String::as_str), Some("alice"));
        assert_eq!(
            params.get("t").map(String::as_str),
            Some("26719a1196d2a940705a59634eb18eab")
        );
        assert_eq!(params.get("s").map(String::as_str), Some("c19b2d"));
        assert_eq!(params.get("v").map(String::as_str), Some("1.16.1"));
        assert_eq!(params.get("c").map(String::as_str), Some("pingu-music"));
        assert_eq!(params.get("f").map(String::as_str), Some("json"));
    }

    #[test]
    fn generate_salt_returns_non_empty_hex_string() {
        let first = generate_salt().expect("salt 1");
        let second = generate_salt().expect("salt 2");
        assert_eq!(first.len(), 32);
        assert!(first.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(first, second);
    }

    #[test]
    fn normalize_server_url_validates_scheme_and_trims_slashes() {
        assert_eq!(
            normalize_server_url("  https://music.tailnet.ts.net:4533/// ").expect("normalize"),
            "https://music.tailnet.ts.net:4533"
        );
        assert_eq!(
            normalize_server_url("http://192.168.1.20:4533/navidrome/").expect("normalize"),
            "http://192.168.1.20:4533/navidrome"
        );
        assert!(normalize_server_url("").is_err());
        assert!(normalize_server_url("ftp://music.example.com").is_err());
        assert!(normalize_server_url("not a url").is_err());
        assert!(normalize_server_url("https://music.example.com?foo=bar").is_err());
    }

    #[test]
    fn ping_server_succeeds_with_ok_response_and_normalizes_config() {
        let transport = StubTransport::ok(
            r#"{"subsonic-response":{"status":"ok","version":"1.16.1","openSubsonic":true}}"#,
        );
        let config = ServerConfig {
            url: "https://music.example.com/".to_string(),
            fallback_urls: Vec::new(),
            username: "  alice  ".to_string(),
            password: "sesame".to_string(),
        };

        let validated = ping_server(&transport, &config, "c19b2d").expect("ping should succeed");
        assert_eq!(validated.url, "https://music.example.com");
        assert_eq!(validated.username, "alice");

        let called = transport.last_url().expect("url should be called");
        assert!(called.contains("/rest/ping?"));
        assert!(called.contains("t=26719a1196d2a940705a59634eb18eab"));
    }

    #[test]
    fn ping_server_returns_clear_auth_error_on_code_40() {
        let transport = StubTransport::ok(
            r#"{"subsonic-response":{"status":"failed","version":"1.16.1","error":{"code":40,"message":"Wrong username or password"}}}"#,
        );
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "wrong".to_string(),
        };

        let err = ping_server(&transport, &config, "salt123").expect_err("should fail auth");
        assert_eq!(err.message, "Invalid username or password");
    }

    #[test]
    fn ping_server_returns_unreachable_error_from_transport() {
        let transport =
            StubTransport::err("Could not reach Server — check the URL and network connection");
        let config = ServerConfig {
            url: "https://unreachable.local".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };

        let err = ping_server(&transport, &config, "salt123").expect_err("should fail transport");
        assert!(err.message.contains("Could not reach Server"));
    }

    #[test]
    fn ping_server_rejects_malformed_json_response() {
        let transport = StubTransport::ok("<html>not json</html>");
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };

        let err = ping_server(&transport, &config, "salt123").expect_err("should reject html");
        assert!(err.message.contains("Invalid response from Server"));
    }

    #[test]
    fn server_config_debug_redacts_password() {
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "super-secret-password".to_string(),
        };

        let formatted = format!("{config:?}");
        assert!(!formatted.contains("super-secret-password"));
        assert!(formatted.contains("[REDACTED]"));
    }

    #[test]
    fn build_cover_art_url_omits_json_format_and_signs_with_salt_token() {
        let url = build_cover_art_url(
            "https://music.example.com/",
            "alice",
            "sesame",
            "c19b2d",
            "al-42",
            Some(300),
        )
        .expect("build cover art url");

        let parsed = Url::parse(&url).expect("parse url");
        assert_eq!(parsed.path(), "/rest/getCoverArt");
        let params: std::collections::HashMap<_, _> = parsed.query_pairs().into_owned().collect();
        assert_eq!(params.get("id").map(String::as_str), Some("al-42"));
        assert_eq!(params.get("size").map(String::as_str), Some("300"));
        assert_eq!(params.get("u").map(String::as_str), Some("alice"));
        assert_eq!(
            params.get("t").map(String::as_str),
            Some("26719a1196d2a940705a59634eb18eab")
        );
        assert_eq!(params.get("s").map(String::as_str), Some("c19b2d"));
        assert!(params.get("f").is_none());
        assert!(!url.contains("sesame"));
    }

    #[test]
    fn get_album_list2_requests_expected_params_and_parses_albums() {
        let transport = StubTransport::ok(
            r#"{"subsonic-response":{"status":"ok","version":"1.16.1","albumList2":{"album":[{"id":"al-1","name":"Midnight Echo","artist":"Synth Club","artistId":"ar-1","coverArt":"al-1","year":2024,"songCount":10,"duration":2400}]}}}"#,
        );
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "sesame".to_string(),
        };

        let albums = get_album_list2(&transport, &config, "c19b2d", "recent", 20, 0)
            .expect("should parse albumList2");
        assert_eq!(albums.len(), 1);
        assert_eq!(albums[0].id, "al-1");
        assert_eq!(albums[0].name, "Midnight Echo");
        assert_eq!(albums[0].artist, "Synth Club");
        assert_eq!(albums[0].track_count, Some(10));
        assert_eq!(albums[0].cover_art_id.as_deref(), Some("al-1"));
        assert_eq!(albums[0].cover_art_url, None);

        let called = Url::parse(&transport.last_url().expect("url")).expect("parse");
        assert_eq!(called.path(), "/rest/getAlbumList2");
        let params: std::collections::HashMap<_, _> = called.query_pairs().into_owned().collect();
        assert_eq!(params.get("type").map(String::as_str), Some("recent"));
        assert_eq!(params.get("size").map(String::as_str), Some("20"));
        assert_eq!(params.get("offset").map(String::as_str), Some("0"));
    }

    #[test]
    fn get_artists_flattens_index_groups_and_handles_empty() {
        let body = r#"{"subsonic-response":{"status":"ok","version":"1.16.1","artists":{"index":[{"name":"A","artist":[{"id":"ar-1","name":"Aphex Twin","albumCount":6,"coverArt":"ar-1"}]},{"name":"B","artist":[{"id":"ar-2","name":"Boards of Canada","albumCount":4}]}]}}}"#;
        let artists = parse_artists_response(body).expect("parse artists");
        assert_eq!(artists.len(), 2);
        assert_eq!(artists[0].name, "Aphex Twin");
        assert_eq!(artists[0].album_count, Some(6));
        assert_eq!(artists[1].name, "Boards of Canada");

        let empty = parse_artists_response(r#"{"subsonic-response":{"status":"ok","artists":{}}}"#)
            .expect("parse empty artists");
        assert!(empty.is_empty());
    }

    #[test]
    fn get_playlists_parses_list_and_uses_track_count() {
        let body = r#"{"subsonic-response":{"status":"ok","version":"1.16.1","playlists":{"playlist":[{"id":"pl-1","name":"Late Night","songCount":14,"duration":3200,"coverArt":"pl-1"}]}}}"#;
        let playlists = parse_playlists_response(body).expect("parse playlists");
        assert_eq!(playlists.len(), 1);
        assert_eq!(playlists[0].id, "pl-1");
        assert_eq!(playlists[0].name, "Late Night");
        assert_eq!(playlists[0].track_count, Some(14));
        let json = serde_json::to_value(&playlists[0]).expect("serialize playlist");
        assert_eq!(json["trackCount"], 14);
        assert!(json.get("songCount").is_none());
    }

    #[test]
    fn get_starred2_parses_albums_artists_and_tracks() {
        let body = r#"{"subsonic-response":{"status":"ok","version":"1.16.1","starred2":{"album":[{"id":"al-9","name":"Fav Album","artist":"Fav Artist"}],"artist":[{"id":"ar-9","name":"Fav Artist"}],"song":[{"id":"tr-9","title":"Fav Track","artist":"Fav Artist","album":"Fav Album","albumId":"al-9","duration":215,"track":3,"coverArt":"al-9"}]}}}"#;
        let favs = parse_starred2_response(body).expect("parse starred2");
        assert_eq!(favs.albums.len(), 1);
        assert_eq!(favs.artists.len(), 1);
        assert_eq!(favs.tracks.len(), 1);
        assert_eq!(favs.tracks[0].title, "Fav Track");
        assert_eq!(favs.tracks[0].track_number, Some(3));
        assert_eq!(favs.tracks[0].duration, Some(215));
    }

    #[test]
    fn get_all_albums_paginates_until_short_page() {
        struct PagedTransport {
            pages: Mutex<Vec<String>>,
            offsets: Mutex<Vec<String>>,
        }

        impl HttpTransport for PagedTransport {
            fn get(&self, url: &str) -> Result<String, TransportError> {
                let parsed = Url::parse(url).expect("parse");
                let offset = parsed
                    .query_pairs()
                    .find(|(k, _)| k == "offset")
                    .map(|(_, v)| v.into_owned())
                    .unwrap_or_default();
                self.offsets.lock().expect("lock").push(offset);
                let next = self.pages.lock().expect("lock").remove(0);
                Ok(next)
            }
        }

        let first_items: Vec<serde_json::Value> = (0..500)
            .map(|i| serde_json::json!({"id": format!("al-{i}"), "name": format!("Album {i}"), "artist": "A"}))
            .collect();
        let page1 = serde_json::json!({"subsonic-response":{"status":"ok","albumList2":{"album": first_items}}}).to_string();
        let page2 = r#"{"subsonic-response":{"status":"ok","albumList2":{"album":[{"id":"al-500","name":"Album 500","artist":"A"}]}}}"#.to_string();

        let transport = PagedTransport {
            pages: Mutex::new(vec![page1, page2]),
            offsets: Mutex::new(Vec::new()),
        };
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };

        let all = get_all_albums(&transport, &config, "salt").expect("paginate");
        assert_eq!(all.len(), 501);
        assert_eq!(
            *transport.offsets.lock().expect("lock"),
            vec!["0".to_string(), "500".to_string()]
        );
    }

    #[test]
    fn list_parsers_propagate_subsonic_failed_status() {
        let err_body = r#"{"subsonic-response":{"status":"failed","error":{"code":40,"message":"Wrong password"}}}"#;
        assert_eq!(
            parse_album_list2_response(err_body).expect_err("fail").message,
            "Invalid username or password"
        );
        assert_eq!(
            parse_artists_response(err_body).expect_err("fail").message,
            "Invalid username or password"
        );
        assert_eq!(
            parse_playlists_response(err_body).expect_err("fail").message,
            "Invalid username or password"
        );
        assert_eq!(
            parse_starred2_response(err_body).expect_err("fail").message,
            "Invalid username or password"
        );
    }

    #[test]
    fn search3_requests_expected_params_and_parses_grouped_results() {
        let transport = StubTransport::ok(
            r#"{"subsonic-response":{"status":"ok","version":"1.16.1","searchResult3":{"artist":[{"id":"ar-1","name":"Aphex Twin","albumCount":6,"coverArt":"ar-1"}],"album":[{"id":"al-1","name":"Selected Ambient Works","artist":"Aphex Twin","artistId":"ar-1","coverArt":"al-1","year":1992,"songCount":13}],"song":[{"id":"tr-1","title":"Xtal","artist":"Aphex Twin","album":"Selected Ambient Works","albumId":"al-1","artistId":"ar-1","duration":294,"track":1,"coverArt":"al-1"}]}}}"#,
        );
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "sesame".to_string(),
        };

        let results = search3(&transport, &config, "c19b2d", "aphex").expect("search3 ok");
        assert_eq!(results.artists.len(), 1);
        assert_eq!(results.artists[0].name, "Aphex Twin");
        assert_eq!(results.albums.len(), 1);
        assert_eq!(results.albums[0].name, "Selected Ambient Works");
        assert_eq!(results.tracks.len(), 1);
        assert_eq!(results.tracks[0].title, "Xtal");
        assert_eq!(results.tracks[0].duration, Some(294));
        assert_eq!(results.tracks[0].cover_art_url, None);

        let called = Url::parse(&transport.last_url().expect("url")).expect("parse");
        assert_eq!(called.path(), "/rest/search3");
        let params: std::collections::HashMap<_, _> = called.query_pairs().into_owned().collect();
        assert_eq!(params.get("query").map(String::as_str), Some("aphex"));
        assert_eq!(params.get("u").map(String::as_str), Some("alice"));
        assert_eq!(params.get("s").map(String::as_str), Some("c19b2d"));
        assert_eq!(params.get("f").map(String::as_str), Some("json"));
    }

    #[test]
    fn parse_search3_response_handles_empty_and_failed_status() {
        let empty = parse_search3_response(
            r#"{"subsonic-response":{"status":"ok","searchResult3":{}}}"#,
        )
        .expect("empty searchResult3");
        assert!(empty.tracks.is_empty());
        assert!(empty.albums.is_empty());
        assert!(empty.artists.is_empty());

        let err_body = r#"{"subsonic-response":{"status":"failed","error":{"code":40,"message":"Wrong password"}}}"#;
        assert_eq!(
            parse_search3_response(err_body).expect_err("fail").message,
            "Invalid username or password"
        );
    }

    #[test]
    fn get_album_requests_id_parses_audio_metadata_and_orders_tracks() {
        let body = r#"{"subsonic-response":{"status":"ok","album":{"id":"al-1","name":"Midnight Echo","artist":"Synth Club","artistId":"ar-1","coverArt":"al-1","year":2024,"genre":"Electronic","songCount":2,"duration":415,"song":[{"id":"tr-2","title":"Second Wave","artist":"Synth Club","album":"Midnight Echo","albumId":"al-1","artistId":"ar-1","duration":215,"track":2,"discNumber":1,"suffix":"flac","bitRate":980,"bitDepth":16,"samplingRate":44100,"coverArt":"al-1"},{"id":"tr-1","title":"First Light","artist":"Synth Club","album":"Midnight Echo","albumId":"al-1","artistId":"ar-1","duration":200,"track":1,"discNumber":1,"suffix":"flac","bitRate":940,"bitDepth":24,"samplingRate":96000,"coverArt":"al-1"}]}}}"#;
        let transport = StubTransport::ok(body);
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };

        let detail = get_album(&transport, &config, "salt", "al-1").expect("parse album detail");
        assert_eq!(detail.album.id, "al-1");
        assert_eq!(detail.album.name, "Midnight Echo");
        assert_eq!(detail.album.genre.as_deref(), Some("Electronic"));
        assert_eq!(detail.album.track_count, Some(2));
        assert_eq!(detail.tracks.len(), 2);
        assert_eq!(detail.tracks[0].id, "tr-1");
        assert_eq!(detail.tracks[0].track_number, Some(1));
        assert_eq!(detail.tracks[0].suffix.as_deref(), Some("flac"));
        assert_eq!(detail.tracks[0].bit_rate, Some(940));
        assert_eq!(detail.tracks[0].bit_depth, Some(24));
        assert_eq!(detail.tracks[0].sampling_rate, Some(96000));
        assert_eq!(detail.tracks[1].id, "tr-2");

        let json = serde_json::to_value(&detail.tracks[0]).expect("serialize track");
        assert_eq!(json["bitRate"], 940);
        assert_eq!(json["bitDepth"], 24);
        assert_eq!(json["samplingRate"], 96000);
        assert_eq!(json["discNumber"], 1);

        let called = Url::parse(&transport.last_url().expect("url")).expect("parse url");
        assert_eq!(called.path(), "/rest/getAlbum");
        let params: std::collections::HashMap<_, _> = called.query_pairs().into_owned().collect();
        assert_eq!(params.get("id").map(String::as_str), Some("al-1"));
    }

    #[test]
    fn get_album_orders_multi_disc_tracks_and_errors_when_missing() {
        let body = r#"{"subsonic-response":{"status":"ok","album":{"id":"al-2","name":"Double","artist":"A","song":[{"id":"d2t1","title":"D2T1","artist":"A","album":"Double","track":1,"discNumber":2},{"id":"d1t2","title":"D1T2","artist":"A","album":"Double","track":2,"discNumber":1},{"id":"d1t1","title":"D1T1","artist":"A","album":"Double","track":1,"discNumber":1}]}}}"#;
        let detail = parse_album_response(body).expect("parse multi-disc album");
        let ids: Vec<&str> = detail.tracks.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, vec!["d1t1", "d1t2", "d2t1"]);

        let missing = r#"{"subsonic-response":{"status":"ok"}}"#;
        assert_eq!(
            parse_album_response(missing).expect_err("missing album").message,
            "Album not found"
        );
    }

    #[test]
    fn get_artist_and_top_songs_parse_metadata_albums_and_tracks() {
        struct ArtistTransport {
            urls: Mutex<Vec<String>>,
        }
        impl HttpTransport for ArtistTransport {
            fn get(&self, url: &str) -> Result<String, TransportError> {
                self.urls.lock().expect("lock").push(url.to_string());
                if url.contains("/rest/getArtist?") {
                    return Ok(r#"{"subsonic-response":{"status":"ok","artist":{"id":"ar-1","name":"Synth Club","albumCount":1,"coverArt":"ar-1","album":[{"id":"al-1","name":"Midnight Echo","artist":"Synth Club","artistId":"ar-1","year":2024,"coverArt":"al-1"}]}}}"#.to_string());
                }
                if url.contains("/rest/getTopSongs?") {
                    return Ok(r#"{"subsonic-response":{"status":"ok","topSongs":{"song":[{"id":"tr-9","title":"Neon Pulse","artist":"Synth Club","album":"Midnight Echo","albumId":"al-1","duration":245,"suffix":"opus","bitRate":192,"coverArt":"al-1"}]}}}"#.to_string());
                }
                Err(TransportError::new(format!("Unexpected URL: {url}")))
            }
        }

        let transport = ArtistTransport {
            urls: Mutex::new(Vec::new()),
        };
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };

        let detail = get_artist_detail(&transport, &config, "salt", "ar-1")
            .expect("parse artist detail");
        assert_eq!(detail.artist.id, "ar-1");
        assert_eq!(detail.artist.name, "Synth Club");
        assert_eq!(detail.albums.len(), 1);
        assert_eq!(detail.albums[0].name, "Midnight Echo");
        assert_eq!(detail.top_tracks.len(), 1);
        assert_eq!(detail.top_tracks[0].title, "Neon Pulse");

        let urls = transport.urls.lock().expect("lock");
        assert_eq!(urls.len(), 2);
        let artist_url = Url::parse(&urls[0]).expect("parse artist url");
        assert_eq!(artist_url.path(), "/rest/getArtist");
        let top_url = Url::parse(&urls[1]).expect("parse top songs url");
        assert_eq!(top_url.path(), "/rest/getTopSongs");
        let params: std::collections::HashMap<_, _> = top_url.query_pairs().into_owned().collect();
        assert_eq!(params.get("artist").map(String::as_str), Some("Synth Club"));

        let empty_top = parse_top_songs_response(
            r#"{"subsonic-response":{"status":"ok","topSongs":{}}}"#,
        )
        .expect("empty top songs");
        assert!(empty_top.is_empty());
        assert_eq!(
            parse_artist_response(r#"{"subsonic-response":{"status":"ok"}}"#)
                .expect_err("missing artist")
                .message,
            "Artist not found"
        );
    }

    #[test]
    fn get_playlist_preserves_entry_order_and_handles_empty_playlist() {
        let body = r#"{"subsonic-response":{"status":"ok","playlist":{"id":"pl-1","name":"Road Trip","comment":"Windows down","songCount":2,"duration":430,"coverArt":"pl-1","entry":[{"id":"tr-b","title":"Track B","artist":"Artist 2","album":"Album 2","duration":230,"track":8,"coverArt":"al-2"},{"id":"tr-a","title":"Track A","artist":"Artist 1","album":"Album 1","duration":200,"track":1,"coverArt":"al-1"}]}}}"#;
        let transport = StubTransport::ok(body);
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };

        let detail = get_playlist(&transport, &config, "salt", "pl-1")
            .expect("parse playlist detail");
        assert_eq!(detail.playlist.id, "pl-1");
        assert_eq!(detail.playlist.name, "Road Trip");
        assert_eq!(detail.playlist.comment.as_deref(), Some("Windows down"));
        assert_eq!(detail.playlist.track_count, Some(2));
        // Exact playlist order must be preserved (do not sort by album track number).
        let ids: Vec<&str> = detail.tracks.iter().map(|t| t.id.as_str()).collect();
        assert_eq!(ids, vec!["tr-b", "tr-a"]);

        let called = Url::parse(&transport.last_url().expect("url")).expect("parse url");
        assert_eq!(called.path(), "/rest/getPlaylist");
        let params: std::collections::HashMap<_, _> = called.query_pairs().into_owned().collect();
        assert_eq!(params.get("id").map(String::as_str), Some("pl-1"));

        let empty = parse_playlist_response(
            r#"{"subsonic-response":{"status":"ok","playlist":{"id":"pl-2","name":"Empty","songCount":0}}}"#,
        )
        .expect("empty playlist");
        assert!(empty.tracks.is_empty());
        assert_eq!(
            parse_playlist_response(r#"{"subsonic-response":{"status":"ok"}}"#)
                .expect_err("missing playlist")
                .message,
            "Playlist not found"
        );
    }

    #[test]
    fn detail_parsers_propagate_subsonic_failed_status() {
        let err_body = r#"{"subsonic-response":{"status":"failed","error":{"code":70,"message":"The requested data was not found."}}}"#;
        assert_eq!(
            parse_album_response(err_body).expect_err("fail").message,
            "The requested data was not found."
        );
        assert_eq!(
            parse_artist_response(err_body).expect_err("fail").message,
            "The requested data was not found."
        );
        assert_eq!(
            parse_top_songs_response(err_body).expect_err("fail").message,
            "The requested data was not found."
        );
        assert_eq!(
            parse_playlist_response(err_body).expect_err("fail").message,
            "The requested data was not found."
        );
    }

    #[test]
    fn build_stream_url_supports_original_and_transcoded_without_leaking_password() {
        let original = build_stream_url(
            "https://music.example.com/navidrome/",
            "alice",
            "sesame",
            "c19b2d",
            "tr-42",
            StreamQuality::Original,
        )
        .expect("build original stream url");

        let parsed_orig = Url::parse(&original).expect("parse original");
        assert_eq!(parsed_orig.path(), "/navidrome/rest/stream");
        let orig_params: std::collections::HashMap<_, _> =
            parsed_orig.query_pairs().into_owned().collect();
        assert_eq!(orig_params.get("id").map(String::as_str), Some("tr-42"));
        assert_eq!(orig_params.get("format").map(String::as_str), Some("raw"));
        assert!(orig_params.get("maxBitRate").is_none());
        assert_eq!(orig_params.get("u").map(String::as_str), Some("alice"));
        assert_eq!(
            orig_params.get("t").map(String::as_str),
            Some("26719a1196d2a940705a59634eb18eab")
        );
        assert_eq!(orig_params.get("s").map(String::as_str), Some("c19b2d"));
        assert!(orig_params.get("f").is_none());
        assert!(!original.contains("sesame"));

        let transcoded = build_stream_url(
            "https://music.example.com/",
            "alice",
            "sesame",
            "c19b2d",
            "tr-42",
            StreamQuality::Transcoded,
        )
        .expect("build transcoded stream url");

        let parsed_trans = Url::parse(&transcoded).expect("parse transcoded");
        assert_eq!(parsed_trans.path(), "/rest/stream");
        let trans_params: std::collections::HashMap<_, _> =
            parsed_trans.query_pairs().into_owned().collect();
        assert_eq!(trans_params.get("id").map(String::as_str), Some("tr-42"));
        assert_eq!(
            trans_params.get("maxBitRate").map(String::as_str),
            Some("192")
        );
        assert_eq!(trans_params.get("format").map(String::as_str), Some("opus"));
        assert!(!transcoded.contains("sesame"));

        assert!(build_stream_url(
            "https://music.example.com",
            "alice",
            "sesame",
            "c19b2d",
            "   ",
            StreamQuality::Original,
        )
        .is_err());
    }

    #[test]
    fn scrobble_sends_submission_flag_and_propagates_errors() {
        let transport =
            StubTransport::ok(r#"{"subsonic-response":{"status":"ok","version":"1.16.1"}}"#);
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "sesame".to_string(),
        };

        scrobble(&transport, &config, "c19b2d", "tr-9", false).expect("now playing scrobble");
        let now_playing = Url::parse(&transport.last_url().expect("url")).expect("parse");
        assert_eq!(now_playing.path(), "/rest/scrobble");
        let np_params: std::collections::HashMap<_, _> =
            now_playing.query_pairs().into_owned().collect();
        assert_eq!(np_params.get("id").map(String::as_str), Some("tr-9"));
        assert_eq!(
            np_params.get("submission").map(String::as_str),
            Some("false")
        );
        assert_eq!(np_params.get("f").map(String::as_str), Some("json"));
        assert!(!now_playing.as_str().contains("sesame"));

        scrobble(&transport, &config, "c19b2d", "tr-9", true).expect("submission scrobble");
        let submit = Url::parse(&transport.last_url().expect("url")).expect("parse");
        let sub_params: std::collections::HashMap<_, _> =
            submit.query_pairs().into_owned().collect();
        assert_eq!(sub_params.get("id").map(String::as_str), Some("tr-9"));
        assert_eq!(
            sub_params.get("submission").map(String::as_str),
            Some("true")
        );

        let failing = StubTransport::ok(
            r#"{"subsonic-response":{"status":"failed","error":{"code":40,"message":"Wrong password"}}}"#,
        );
        assert_eq!(
            scrobble(&failing, &config, "salt", "tr-9", true)
                .expect_err("should fail")
                .message,
            "Invalid username or password"
        );
    }

    #[test]
    fn star_and_unstar_send_expected_query_param_by_kind() {
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };
        let ok = r#"{"subsonic-response":{"status":"ok","version":"1.16.1"}}"#;

        for (kind, id, expected_key) in [
            (FavoriteKind::Track, "tr-1", "id"),
            (FavoriteKind::Album, "al-1", "albumId"),
            (FavoriteKind::Artist, "ar-1", "artistId"),
        ] {
            let transport = StubTransport::ok(ok);
            set_favorite(&transport, &config, "salt", kind, id, true).expect("star ok");
            let called = Url::parse(&transport.last_url().expect("url")).expect("parse");
            assert_eq!(called.path(), "/rest/star");
            let params: std::collections::HashMap<_, _> =
                called.query_pairs().into_owned().collect();
            assert_eq!(params.get(expected_key).map(String::as_str), Some(id));
            assert_eq!(params.get("f").map(String::as_str), Some("json"));

            let transport_un = StubTransport::ok(ok);
            set_favorite(&transport_un, &config, "salt", kind, id, false).expect("unstar ok");
            let called_un = Url::parse(&transport_un.last_url().expect("url")).expect("parse");
            assert_eq!(called_un.path(), "/rest/unstar");
            let params_un: std::collections::HashMap<_, _> =
                called_un.query_pairs().into_owned().collect();
            assert_eq!(params_un.get(expected_key).map(String::as_str), Some(id));
        }

        let transport_err = StubTransport::ok(
            r#"{"subsonic-response":{"status":"failed","error":{"code":70,"message":"Item not found"}}}"#,
        );
        assert_eq!(
            set_favorite(&transport_err, &config, "salt", FavoriteKind::Track, "missing", true)
                .expect_err("should fail")
                .message,
            "Item not found"
        );
        assert!(
            set_favorite(&transport_err, &config, "salt", FavoriteKind::Track, "   ", true).is_err()
        );
    }

    #[test]
    fn create_update_and_delete_playlist_send_expected_params_and_handle_errors() {
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };
        let ok = r#"{"subsonic-response":{"status":"ok","version":"1.16.1"}}"#;

        // createPlaylist
        let create_transport = StubTransport::ok(ok);
        create_playlist(
            &create_transport,
            &config,
            "salt",
            "  Chill Mix  ",
            &["tr-1".to_string(), "tr-2".to_string()],
        )
        .expect("create playlist ok");
        let create_url = Url::parse(&create_transport.last_url().expect("url")).expect("parse");
        assert_eq!(create_url.path(), "/rest/createPlaylist");
        let create_pairs: Vec<(String, String)> = create_url.query_pairs().into_owned().collect();
        assert!(create_pairs.contains(&("name".to_string(), "Chill Mix".to_string())));
        assert!(create_pairs.contains(&("songId".to_string(), "tr-1".to_string())));
        assert!(create_pairs.contains(&("songId".to_string(), "tr-2".to_string())));

        assert!(create_playlist(&create_transport, &config, "salt", "   ", &[]).is_err());

        // updatePlaylist
        let update_transport = StubTransport::ok(ok);
        update_playlist(
            &update_transport,
            &config,
            "salt",
            "pl-1",
            &["tr-3".to_string(), "tr-4".to_string()],
            &[0, 2],
        )
        .expect("update playlist ok");
        let update_url = Url::parse(&update_transport.last_url().expect("url")).expect("parse");
        assert_eq!(update_url.path(), "/rest/updatePlaylist");
        let update_pairs: Vec<(String, String)> = update_url.query_pairs().into_owned().collect();
        assert!(update_pairs.contains(&("playlistId".to_string(), "pl-1".to_string())));
        assert!(update_pairs.contains(&("songIdToAdd".to_string(), "tr-3".to_string())));
        assert!(update_pairs.contains(&("songIdToAdd".to_string(), "tr-4".to_string())));
        assert!(update_pairs.contains(&("songIndexToRemove".to_string(), "0".to_string())));
        assert!(update_pairs.contains(&("songIndexToRemove".to_string(), "2".to_string())));

        assert!(update_playlist(&update_transport, &config, "salt", "  ", &[], &[]).is_err());

        // deletePlaylist
        let delete_transport = StubTransport::ok(ok);
        delete_playlist(&delete_transport, &config, "salt", "pl-1").expect("delete ok");
        let delete_url = Url::parse(&delete_transport.last_url().expect("url")).expect("parse");
        assert_eq!(delete_url.path(), "/rest/deletePlaylist");
        let delete_params: std::collections::HashMap<_, _> =
            delete_url.query_pairs().into_owned().collect();
        assert_eq!(delete_params.get("id").map(String::as_str), Some("pl-1"));

        assert!(delete_playlist(&delete_transport, &config, "salt", "").is_err());

        // Error propagation
        let err_transport = StubTransport::ok(
            r#"{"subsonic-response":{"status":"failed","error":{"code":50,"message":"Not authorized"}}}"#,
        );
        assert_eq!(
            create_playlist(&err_transport, &config, "salt", "X", &[])
                .expect_err("create fail")
                .message,
            "Not authorized"
        );
        assert_eq!(
            update_playlist(&err_transport, &config, "salt", "pl-1", &["tr-1".to_string()], &[])
                .expect_err("update fail")
                .message,
            "Not authorized"
        );
        assert_eq!(
            delete_playlist(&err_transport, &config, "salt", "pl-1")
                .expect_err("delete fail")
                .message,
            "Not authorized"
        );
    }

    #[test]
    fn get_lyrics_by_song_id_prefers_synced_falls_back_to_plain_and_handles_empty() {
        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            fallback_urls: Vec::new(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };

        let synced_transport = StubTransport::ok(
            r#"{"subsonic-response":{"status":"ok","lyricsList":{"structuredLyrics":[{"synced":false,"line":[{"value":"Plain line"}]},{"synced":true,"line":[{"start":0,"value":"First"},{"start":15000,"value":"Second"}]}]}}}"#,
        );
        let synced = get_lyrics_by_song_id(&synced_transport, &config, "salt", "tr-1")
            .expect("lyrics ok")
            .expect("some lyrics");
        assert!(synced_transport
            .last_url()
            .expect("url")
            .contains("/rest/getLyricsBySongId?"));
        assert!(synced.synced);
        assert_eq!(synced.lines.len(), 2);
        assert_eq!(synced.lines[1].start_ms, Some(15000));
        assert_eq!(synced.lines[1].value, "Second");

        let plain_transport = StubTransport::ok(
            r#"{"subsonic-response":{"status":"ok","lyricsList":{"structuredLyrics":[{"synced":false,"line":[{"value":"Line A"}]}]}}}"#,
        );
        let plain = get_lyrics_by_song_id(&plain_transport, &config, "salt", "tr-1")
            .expect("plain ok")
            .expect("some plain");
        assert!(!plain.synced);
        assert_eq!(plain.lines[0].value, "Line A");

        let empty_transport = StubTransport::ok(
            r#"{"subsonic-response":{"status":"ok","lyricsList":{"structuredLyrics":[]}}}"#,
        );
        assert_eq!(
            get_lyrics_by_song_id(&empty_transport, &config, "salt", "tr-1").expect("empty ok"),
            None
        );
    }

    #[test]
    fn resolve_best_server_config_prefers_highest_priority_reachable_url() {
        use std::sync::Arc;
        use std::time::Duration;

        struct ProbeTransport {
            rules: Vec<(&'static str, u64, Result<&'static str, &'static str>)>,
        }

        impl HttpTransport for ProbeTransport {
            fn get(&self, url: &str) -> Result<String, TransportError> {
                self.get_fast(url)
            }

            fn get_fast(&self, url: &str) -> Result<String, TransportError> {
                for (prefix, delay_ms, res) in &self.rules {
                    if url.starts_with(prefix) {
                        if *delay_ms > 0 {
                            std::thread::sleep(Duration::from_millis(*delay_ms));
                        }
                        return res
                            .map(|s| s.to_string())
                            .map_err(TransportError::new);
                    }
                }
                Err(TransportError::new("Unmatched URL"))
            }
        }

        let ok = r#"{"subsonic-response":{"status":"ok","version":"1.16.1","openSubsonic":true}}"#;
        let auth_fail = r#"{"subsonic-response":{"status":"failed","version":"1.16.1","error":{"code":40,"message":"Wrong username or password"}}}"#;

        // Priority 0 (local) succeeds -> wins over faster fallback.
        let t1 = Arc::new(ProbeTransport {
            rules: vec![
                ("http://192.168.1.10:4533", 40, Ok(ok)),
                ("https://tailscale.example.ts.net", 5, Ok(ok)),
            ],
        });
        let cfg = ServerConfig {
            url: "http://192.168.1.10:4533/".to_string(),
            fallback_urls: vec![
                "https://tailscale.example.ts.net/".to_string(),
                "https://backup.example.com".to_string(),
            ],
            username: "alice".to_string(),
            password: "secret".to_string(),
        };
        let (norm, winner) = resolve_best_server_config(t1.as_ref(), &cfg, "salt").expect("local wins");
        assert_eq!(winner, "http://192.168.1.10:4533");
        assert_eq!(norm.fallback_urls.len(), 2);

        // Priority 0 fails, Priority 1 succeeds -> picks Priority 1.
        let t2 = Arc::new(ProbeTransport {
            rules: vec![
                ("http://192.168.1.10:4533", 20, Err("Could not reach Server")),
                ("https://tailscale.example.ts.net", 10, Ok(ok)),
                ("https://backup.example.com", 5, Ok(ok)),
            ],
        });
        let (_, winner) = resolve_best_server_config(t2.as_ref(), &cfg, "salt").expect("tailscale wins");
        assert_eq!(winner, "https://tailscale.example.ts.net");

        // Priority 0 & 1 fail, Priority 2 succeeds -> picks Priority 2.
        let t3 = Arc::new(ProbeTransport {
            rules: vec![
                ("http://192.168.1.10:4533", 10, Err("Timeout")),
                ("https://tailscale.example.ts.net", 10, Err("Timeout")),
                ("https://backup.example.com", 10, Ok(ok)),
            ],
        });
        let (_, winner) = resolve_best_server_config(t3.as_ref(), &cfg, "salt").expect("backup wins");
        assert_eq!(winner, "https://backup.example.com");

        // All fail, one returns auth error -> surfaces auth error.
        let t4 = Arc::new(ProbeTransport {
            rules: vec![
                ("http://192.168.1.10:4533", 5, Err("Could not reach Server")),
                ("https://tailscale.example.ts.net", 5, Ok(auth_fail)),
                ("https://backup.example.com", 5, Err("Timeout")),
            ],
        });
        let err = resolve_best_server_config(t4.as_ref(), &cfg, "salt").expect_err("all fail");
        assert_eq!(err.message, "Invalid username or password");

        // Backwards compatibility: JSON without fallback_urls deserializes cleanly.
        let legacy: ServerConfig =
            serde_json::from_str(r#"{"url":"http://192.168.1.10:4533","username":"alice","password":"secret"}"#)
                .expect("legacy deserialize");
        assert!(legacy.fallback_urls.is_empty());
    }
}
