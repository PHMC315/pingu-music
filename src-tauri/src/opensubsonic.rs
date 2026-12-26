use std::fmt;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use url::Url;

pub const API_VERSION: &str = "1.16.1";
pub const CLIENT_NAME: &str = "pingu-music";
const HTTP_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServerConfig {
    pub url: String,
    pub username: String,
    pub password: String,
}

impl fmt::Debug for ServerConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ServerConfig")
            .field("url", &self.url)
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
}

pub struct ReqwestTransport {
    client: reqwest::blocking::Client,
}

impl ReqwestTransport {
    pub fn new() -> Result<Self, TransportError> {
        // Use ring to avoid cmake/nasm toolchain requirements from aws-lc-rs on Windows.
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = reqwest::blocking::Client::builder()
            .timeout(HTTP_TIMEOUT)
            .build()
            .map_err(|err| TransportError::new(format!("Failed to initialize HTTP client: {err}")))?;
        Ok(Self { client })
    }
}

impl HttpTransport for ReqwestTransport {
    fn get(&self, url: &str) -> Result<String, TransportError> {
        let response = self.client.get(url).send().map_err(|err| {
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
    pub cover_art_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_url: Option<String>,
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
    artists: Option<WireArtists>,
    playlists: Option<WirePlaylists>,
    starred2: Option<WireStarred2>,
    #[serde(rename = "searchResult3")]
    search_result3: Option<WireSearchResult3>,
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
            track_count: wire.song_count,
            duration: wire.duration,
        }
    }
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

pub fn validate_credentials(config: &ServerConfig) -> Result<ServerConfig, ServerError> {
    let url = normalize_server_url(&config.url)?;
    let username = config.username.trim().to_string();
    if username.is_empty() {
        return Err(ServerError::new("Username is required"));
    }
    if config.password.is_empty() {
        return Err(ServerError::new("Password is required"));
    }
    Ok(ServerConfig {
        url,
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
}
