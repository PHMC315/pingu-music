use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};

use crate::opensubsonic::{
    strip_home_urls, strip_library_urls, strip_playback_state_urls, HomeData, LibraryData,
    PersistedPlaybackState, ServerConfig, Track,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadedTrack {
    pub track: Track,
    pub size_bytes: u64,
    pub downloaded_at: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecapTrackItem {
    pub track: Track,
    pub play_count: u64,
    pub total_seconds: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecapArtistItem {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_url: Option<String>,
    pub play_count: u64,
    pub total_seconds: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecapAlbumItem {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub name: String,
    pub artist: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_art_url: Option<String>,
    pub play_count: u64,
    pub total_seconds: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecapPeriodOption {
    pub year: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub month: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListeningRecap {
    pub year: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub month: Option<u32>,
    pub total_plays: u64,
    pub total_seconds: u64,
    pub unique_tracks: u64,
    pub unique_artists: u64,
    pub active_days: u64,
    pub longest_streak_days: u64,
    pub top_tracks: Vec<RecapTrackItem>,
    pub top_artists: Vec<RecapArtistItem>,
    pub top_albums: Vec<RecapAlbumItem>,
    pub available_months: Vec<RecapPeriodOption>,
    pub available_years: Vec<i32>,
}

impl ListeningRecap {
    pub fn empty(year: i32, month: Option<u32>) -> Self {
        Self {
            year,
            month,
            total_plays: 0,
            total_seconds: 0,
            unique_tracks: 0,
            unique_artists: 0,
            active_days: 0,
            longest_streak_days: 0,
            top_tracks: Vec::new(),
            top_artists: Vec::new(),
            top_albums: Vec::new(),
            available_months: Vec::new(),
            available_years: Vec::new(),
        }
    }
}

/// Howard Hinnant's civil_to_days algorithm (days since 1970-01-01, UTC).
fn days_from_civil(year: i32, month: u32, day: u32) -> i64 {
    let y = i64::from(year) - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let m = i64::from(month);
    let d = i64::from(day);
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Howard Hinnant's civil_from_days algorithm (UTC).
fn civil_from_days(days_since_epoch: i64) -> (i32, u32, u32) {
    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = (y + if m <= 2 { 1 } else { 0 }) as i32;
    (year, m as u32, d as u32)
}

/// Returns UTC `[start_unix, end_unix)` bounds for `(year, month)`.
fn period_bounds_unix(year: i32, month: Option<u32>) -> (i64, i64) {
    match month {
        Some(m) => {
            let clamped = m.clamp(1, 12);
            let (next_year, next_month) = if clamped == 12 {
                (year + 1, 1)
            } else {
                (year, clamped + 1)
            };
            (
                days_from_civil(year, clamped, 1) * 86_400,
                days_from_civil(next_year, next_month, 1) * 86_400,
            )
        }
        None => (
            days_from_civil(year, 1, 1) * 86_400,
            days_from_civil(year + 1, 1, 1) * 86_400,
        ),
    }
}

fn longest_streak_from_days(days: &BTreeSet<i64>) -> u64 {
    let mut best = 0u64;
    let mut current = 0u64;
    let mut prev: Option<i64> = None;
    for &day in days {
        if prev == Some(day - 1) {
            current += 1;
        } else {
            current = 1;
        }
        if current > best {
            best = current;
        }
        prev = Some(day);
    }
    best
}

const KIND_HOME: &str = "home";
const KIND_LIBRARY: &str = "library";
const ARTWORK_CACHE_LIMIT: i64 = 300;

pub fn server_cache_key(config: &ServerConfig) -> String {
    format!("{}|{}", config.url.trim_end_matches('/'), config.username.trim())
}

pub struct MetadataCache {
    conn: Mutex<Connection>,
}

impl MetadataCache {
    pub fn open(path: &Path) -> Result<Self, String> {
        let conn = Connection::open(path)
            .map_err(|err| format!("Failed to open local metadata cache: {err}"))?;
        Self::init(conn)
    }

    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|err| format!("Failed to open in-memory metadata cache: {err}"))?;
        Self::init(conn)
    }

    fn init(conn: Connection) -> Result<Self, String> {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS cache_entries (
                server_key TEXT NOT NULL,
                kind TEXT NOT NULL,
                payload TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (server_key, kind)
            );
            CREATE TABLE IF NOT EXISTS playback_state (
                server_key TEXT PRIMARY KEY,
                payload TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS artwork_cache (
                server_key TEXT NOT NULL,
                cover_art_id TEXT NOT NULL,
                content_type TEXT NOT NULL,
                data BLOB NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (server_key, cover_art_id)
            );
            CREATE TABLE IF NOT EXISTS downloads (
                server_key TEXT NOT NULL,
                track_id TEXT NOT NULL,
                album_id TEXT NOT NULL,
                file_path TEXT NOT NULL,
                content_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                track_json TEXT NOT NULL,
                downloaded_at INTEGER NOT NULL,
                PRIMARY KEY (server_key, track_id)
            );
            CREATE TABLE IF NOT EXISTS play_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                server_key TEXT NOT NULL,
                track_id TEXT NOT NULL,
                title TEXT NOT NULL,
                artist TEXT NOT NULL,
                artist_id TEXT,
                album TEXT NOT NULL,
                album_id TEXT,
                cover_art_id TEXT,
                duration_seconds INTEGER NOT NULL,
                played_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_play_history_server_time
                ON play_history (server_key, played_at);",
        )
        .map_err(|err| format!("Failed to initialize metadata cache schema: {err}"))?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn read_json<T: serde::de::DeserializeOwned>(
        &self,
        server_key: &str,
        kind: &str,
    ) -> Result<Option<T>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        let payload: Option<String> = conn
            .query_row(
                "SELECT payload FROM cache_entries WHERE server_key = ?1 AND kind = ?2",
                params![server_key, kind],
                |row| row.get(0),
            )
            .optional()
            .map_err(|err| format!("Failed to read metadata cache: {err}"))?;

        match payload {
            Some(raw) => serde_json::from_str(&raw)
                .map(Some)
                .map_err(|_| "Cached metadata could not be decoded".to_string()),
            None => Ok(None),
        }
    }

    fn write_json<T: serde::Serialize>(
        &self,
        server_key: &str,
        kind: &str,
        value: &T,
        updated_at: u64,
    ) -> Result<(), String> {
        let payload = serde_json::to_string(value)
            .map_err(|_| "Failed to encode metadata cache entry".to_string())?;
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO cache_entries (server_key, kind, payload, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(server_key, kind) DO UPDATE SET
               payload = excluded.payload,
               updated_at = excluded.updated_at",
            params![server_key, kind, payload, updated_at as i64],
        )
        .map_err(|err| format!("Failed to write metadata cache: {err}"))?;
        Ok(())
    }

    pub fn get_home(&self, server_key: &str) -> Result<Option<HomeData>, String> {
        self.read_json(server_key, KIND_HOME)
    }

    pub fn save_home(&self, server_key: &str, data: &HomeData) -> Result<(), String> {
        let sanitized = strip_home_urls(data.clone());
        let updated_at = sanitized.synced_at.unwrap_or(0);
        self.write_json(server_key, KIND_HOME, &sanitized, updated_at)
    }

    pub fn get_library(&self, server_key: &str) -> Result<Option<LibraryData>, String> {
        self.read_json(server_key, KIND_LIBRARY)
    }

    pub fn save_library(&self, server_key: &str, data: &LibraryData) -> Result<(), String> {
        let sanitized = strip_library_urls(data.clone());
        let updated_at = sanitized.synced_at.unwrap_or(0);
        self.write_json(server_key, KIND_LIBRARY, &sanitized, updated_at)
    }

    pub fn get_playback_state(
        &self,
        server_key: &str,
    ) -> Result<Option<PersistedPlaybackState>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        let payload: Option<String> = conn
            .query_row(
                "SELECT payload FROM playback_state WHERE server_key = ?1",
                params![server_key],
                |row| row.get(0),
            )
            .optional()
            .map_err(|err| format!("Failed to read playback state: {err}"))?;

        match payload {
            Some(raw) => serde_json::from_str(&raw)
                .map(Some)
                .map_err(|_| "Cached playback state could not be decoded".to_string()),
            None => Ok(None),
        }
    }

    pub fn save_playback_state(
        &self,
        server_key: &str,
        state: &PersistedPlaybackState,
    ) -> Result<(), String> {
        let sanitized = strip_playback_state_urls(state.clone());
        let updated_at = sanitized.updated_at.unwrap_or(0);
        let payload = serde_json::to_string(&sanitized)
            .map_err(|_| "Failed to encode playback state".to_string())?;
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO playback_state (server_key, payload, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(server_key) DO UPDATE SET
               payload = excluded.payload,
               updated_at = excluded.updated_at",
            params![server_key, payload, updated_at as i64],
        )
        .map_err(|err| format!("Failed to write playback state: {err}"))?;
        Ok(())
    }

    pub fn get_artwork(
        &self,
        server_key: &str,
        cover_art_id: &str,
    ) -> Result<Option<(Vec<u8>, String)>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        conn.query_row(
            "SELECT data, content_type FROM artwork_cache WHERE server_key = ?1 AND cover_art_id = ?2",
            params![server_key, cover_art_id],
            |row| Ok((row.get::<_, Vec<u8>>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(|err| format!("Failed to read artwork cache: {err}"))
    }

    pub fn save_artwork(
        &self,
        server_key: &str,
        cover_art_id: &str,
        content_type: &str,
        data: &[u8],
        updated_at: u64,
    ) -> Result<(), String> {
        self.save_artwork_with_limit(
            server_key,
            cover_art_id,
            content_type,
            data,
            updated_at,
            ARTWORK_CACHE_LIMIT,
        )
    }

    fn save_artwork_with_limit(
        &self,
        server_key: &str,
        cover_art_id: &str,
        content_type: &str,
        data: &[u8],
        updated_at: u64,
        limit: i64,
    ) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO artwork_cache (server_key, cover_art_id, content_type, data, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(server_key, cover_art_id) DO UPDATE SET
               content_type = excluded.content_type,
               data = excluded.data,
               updated_at = excluded.updated_at",
            params![server_key, cover_art_id, content_type, data, updated_at as i64],
        )
        .map_err(|err| format!("Failed to write artwork cache: {err}"))?;
        conn.execute(
            "DELETE FROM artwork_cache
             WHERE server_key = ?1 AND cover_art_id NOT IN (
               SELECT cover_art_id FROM artwork_cache
               WHERE server_key = ?1
               ORDER BY updated_at DESC, rowid DESC
               LIMIT ?2
             )",
            params![server_key, limit],
        )
        .map_err(|err| format!("Failed to prune artwork cache: {err}"))?;
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn save_download(
        &self,
        server_key: &str,
        track: &Track,
        file_path: &str,
        content_type: &str,
        size_bytes: u64,
        downloaded_at: u64,
    ) -> Result<(), String> {
        let mut sanitized = track.clone();
        sanitized.cover_art_url = None;
        let track_json = serde_json::to_string(&sanitized)
            .map_err(|_| "Failed to encode downloaded Track metadata".to_string())?;
        let album_id = sanitized.album_id.as_deref().unwrap_or("");
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO downloads (server_key, track_id, album_id, file_path, content_type, size_bytes, track_json, downloaded_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(server_key, track_id) DO UPDATE SET
               album_id = excluded.album_id,
               file_path = excluded.file_path,
               content_type = excluded.content_type,
               size_bytes = excluded.size_bytes,
               track_json = excluded.track_json,
               downloaded_at = excluded.downloaded_at",
            params![
                server_key,
                sanitized.id,
                album_id,
                file_path,
                content_type,
                size_bytes as i64,
                track_json,
                downloaded_at as i64
            ],
        )
        .map_err(|err| format!("Failed to save download entry: {err}"))?;
        Ok(())
    }

    pub fn get_download(
        &self,
        server_key: &str,
        track_id: &str,
    ) -> Result<Option<(String, String)>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        conn.query_row(
            "SELECT file_path, content_type FROM downloads WHERE server_key = ?1 AND track_id = ?2",
            params![server_key, track_id],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()
        .map_err(|err| format!("Failed to read download entry: {err}"))
    }

    pub fn list_downloads(&self, server_key: &str) -> Result<Vec<DownloadedTrack>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT track_json, size_bytes, downloaded_at FROM downloads
                 WHERE server_key = ?1
                 ORDER BY downloaded_at DESC, rowid DESC",
            )
            .map_err(|err| format!("Failed to prepare downloads query: {err}"))?;
        let rows = stmt
            .query_map(params![server_key], |row| {
                let raw: String = row.get(0)?;
                let size_bytes: i64 = row.get(1)?;
                let downloaded_at: i64 = row.get(2)?;
                Ok((raw, size_bytes, downloaded_at))
            })
            .map_err(|err| format!("Failed to query downloads: {err}"))?;

        let mut out = Vec::new();
        for row in rows {
            let (raw, size_bytes, downloaded_at) =
                row.map_err(|err| format!("Failed to read download row: {err}"))?;
            if let Ok(track) = serde_json::from_str::<Track>(&raw) {
                out.push(DownloadedTrack {
                    track,
                    size_bytes: size_bytes.max(0) as u64,
                    downloaded_at: downloaded_at.max(0) as u64,
                });
            }
        }
        Ok(out)
    }

    pub fn remove_download(
        &self,
        server_key: &str,
        track_id: &str,
    ) -> Result<Option<String>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        let existing: Option<String> = conn
            .query_row(
                "SELECT file_path FROM downloads WHERE server_key = ?1 AND track_id = ?2",
                params![server_key, track_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|err| format!("Failed to lookup download entry: {err}"))?;
        if existing.is_some() {
            conn.execute(
                "DELETE FROM downloads WHERE server_key = ?1 AND track_id = ?2",
                params![server_key, track_id],
            )
            .map_err(|err| format!("Failed to remove download entry: {err}"))?;
        }
        Ok(existing)
    }

    pub fn remove_album_downloads(
        &self,
        server_key: &str,
        album_id: &str,
    ) -> Result<Vec<String>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare("SELECT file_path FROM downloads WHERE server_key = ?1 AND album_id = ?2")
            .map_err(|err| format!("Failed to query album downloads: {err}"))?;
        let paths: Vec<String> = stmt
            .query_map(params![server_key, album_id], |row| row.get(0))
            .map_err(|err| format!("Failed to read album downloads: {err}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| format!("Failed to collect album download paths: {err}"))?;
        conn.execute(
            "DELETE FROM downloads WHERE server_key = ?1 AND album_id = ?2",
            params![server_key, album_id],
        )
        .map_err(|err| format!("Failed to delete album downloads: {err}"))?;
        Ok(paths)
    }

    pub fn record_play(
        &self,
        server_key: &str,
        track: &Track,
        duration_seconds: u64,
        played_at: u64,
    ) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO play_history
                (server_key, track_id, title, artist, artist_id, album, album_id, cover_art_id, duration_seconds, played_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                server_key,
                track.id,
                track.title,
                track.artist,
                track.artist_id,
                track.album,
                track.album_id,
                track.cover_art_id,
                duration_seconds as i64,
                played_at as i64,
            ],
        )
        .map_err(|err| format!("Failed to record play history: {err}"))?;
        Ok(())
    }

    pub fn get_listening_recap(
        &self,
        server_key: &str,
        year: i32,
        month: Option<u32>,
    ) -> Result<ListeningRecap, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;

        // Populate available months/years across all history for this server.
        let mut period_stmt = conn
            .prepare("SELECT played_at FROM play_history WHERE server_key = ?1 ORDER BY played_at DESC")
            .map_err(|err| format!("Failed to query play history periods: {err}"))?;
        let all_timestamps: Vec<i64> = period_stmt
            .query_map(params![server_key], |row| row.get(0))
            .map_err(|err| format!("Failed to read play history periods: {err}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| format!("Failed to collect play history periods: {err}"))?;

        let mut month_set = BTreeSet::new();
        let mut year_set = BTreeSet::new();
        for ts in all_timestamps {
            let day = ts.div_euclid(86_400);
            let (y, m, _) = civil_from_days(day);
            month_set.insert((y, m));
            year_set.insert(y);
        }
        let available_months: Vec<RecapPeriodOption> = month_set
            .into_iter()
            .rev()
            .map(|(y, m)| RecapPeriodOption {
                year: y,
                month: Some(m),
            })
            .collect();
        let available_years: Vec<i32> = year_set.into_iter().rev().collect();

        let (start_unix, end_unix) = period_bounds_unix(year, month);
        let mut stmt = conn
            .prepare(
                "SELECT track_id, title, artist, artist_id, album, album_id, cover_art_id, duration_seconds, played_at
                 FROM play_history
                 WHERE server_key = ?1 AND played_at >= ?2 AND played_at < ?3
                 ORDER BY played_at DESC",
            )
            .map_err(|err| format!("Failed to query play history: {err}"))?;

        struct PlayRow {
            track_id: String,
            title: String,
            artist: String,
            artist_id: Option<String>,
            album: String,
            album_id: Option<String>,
            cover_art_id: Option<String>,
            duration_seconds: u64,
            played_at: i64,
        }

        let rows: Vec<PlayRow> = stmt
            .query_map(params![server_key, start_unix, end_unix], |row| {
                let dur: i64 = row.get(7)?;
                Ok(PlayRow {
                    track_id: row.get(0)?,
                    title: row.get(1)?,
                    artist: row.get(2)?,
                    artist_id: row.get(3)?,
                    album: row.get(4)?,
                    album_id: row.get(5)?,
                    cover_art_id: row.get(6)?,
                    duration_seconds: dur.max(0) as u64,
                    played_at: row.get(8)?,
                })
            })
            .map_err(|err| format!("Failed to read play history rows: {err}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| format!("Failed to collect play history rows: {err}"))?;

        let mut total_plays = 0u64;
        let mut total_seconds = 0u64;
        let mut active_days = BTreeSet::new();
        let mut track_map: HashMap<String, RecapTrackItem> = HashMap::new();
        let mut artist_map: HashMap<String, RecapArtistItem> = HashMap::new();
        let mut album_map: HashMap<String, RecapAlbumItem> = HashMap::new();

        for row in rows {
            total_plays += 1;
            total_seconds += row.duration_seconds;
            active_days.insert(row.played_at.div_euclid(86_400));

            let track_entry = track_map
                .entry(row.track_id.clone())
                .or_insert_with(|| RecapTrackItem {
                    track: Track {
                        id: row.track_id.clone(),
                        title: row.title.clone(),
                        artist: row.artist.clone(),
                        album: row.album.clone(),
                        album_id: row.album_id.clone(),
                        artist_id: row.artist_id.clone(),
                        duration: Some(row.duration_seconds.min(u64::from(u32::MAX)) as u32),
                        track_number: None,
                        disc_number: None,
                        suffix: None,
                        bit_rate: None,
                        bit_depth: None,
                        sampling_rate: None,
                        cover_art_id: row.cover_art_id.clone(),
                        cover_art_url: None,
                    },
                    play_count: 0,
                    total_seconds: 0,
                });
            track_entry.play_count += 1;
            track_entry.total_seconds += row.duration_seconds;

            let artist_key = row
                .artist_id
                .clone()
                .unwrap_or_else(|| row.artist.to_lowercase());
            let artist_entry = artist_map
                .entry(artist_key)
                .or_insert_with(|| RecapArtistItem {
                    id: row.artist_id.clone(),
                    name: row.artist.clone(),
                    cover_art_id: row.cover_art_id.clone(),
                    cover_art_url: None,
                    play_count: 0,
                    total_seconds: 0,
                });
            artist_entry.play_count += 1;
            artist_entry.total_seconds += row.duration_seconds;
            if artist_entry.cover_art_id.is_none() && row.cover_art_id.is_some() {
                artist_entry.cover_art_id = row.cover_art_id.clone();
            }

            let album_key = row
                .album_id
                .clone()
                .unwrap_or_else(|| format!("{}|{}", row.artist.to_lowercase(), row.album.to_lowercase()));
            let album_entry = album_map
                .entry(album_key)
                .or_insert_with(|| RecapAlbumItem {
                    id: row.album_id.clone(),
                    name: row.album.clone(),
                    artist: row.artist.clone(),
                    cover_art_id: row.cover_art_id.clone(),
                    cover_art_url: None,
                    play_count: 0,
                    total_seconds: 0,
                });
            album_entry.play_count += 1;
            album_entry.total_seconds += row.duration_seconds;
            if album_entry.cover_art_id.is_none() && row.cover_art_id.is_some() {
                album_entry.cover_art_id = row.cover_art_id.clone();
            }
        }

        let unique_tracks = track_map.len() as u64;
        let unique_artists = artist_map.len() as u64;
        let longest_streak_days = longest_streak_from_days(&active_days);

        let mut top_tracks: Vec<RecapTrackItem> = track_map.into_values().collect();
        top_tracks.sort_by(|a, b| {
            b.play_count
                .cmp(&a.play_count)
                .then_with(|| b.total_seconds.cmp(&a.total_seconds))
                .then_with(|| a.track.title.cmp(&b.track.title))
        });
        top_tracks.truncate(5);

        let mut top_artists: Vec<RecapArtistItem> = artist_map.into_values().collect();
        top_artists.sort_by(|a, b| {
            b.play_count
                .cmp(&a.play_count)
                .then_with(|| b.total_seconds.cmp(&a.total_seconds))
                .then_with(|| a.name.cmp(&b.name))
        });
        top_artists.truncate(5);

        let mut top_albums: Vec<RecapAlbumItem> = album_map.into_values().collect();
        top_albums.sort_by(|a, b| {
            b.play_count
                .cmp(&a.play_count)
                .then_with(|| b.total_seconds.cmp(&a.total_seconds))
                .then_with(|| a.name.cmp(&b.name))
        });
        top_albums.truncate(5);

        Ok(ListeningRecap {
            year,
            month,
            total_plays,
            total_seconds,
            unique_tracks,
            unique_artists,
            active_days: active_days.len() as u64,
            longest_streak_days,
            top_tracks,
            top_artists,
            top_albums,
            available_months,
            available_years,
        })
    }

    pub fn clear(&self) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Metadata cache lock poisoned".to_string())?;
        conn.execute("DELETE FROM cache_entries", [])
            .map_err(|err| format!("Failed to clear metadata cache: {err}"))?;
        conn.execute("DELETE FROM playback_state", [])
            .map_err(|err| format!("Failed to clear playback state: {err}"))?;
        conn.execute("DELETE FROM artwork_cache", [])
            .map_err(|err| format!("Failed to clear artwork cache: {err}"))?;
        conn.execute("DELETE FROM downloads", [])
            .map_err(|err| format!("Failed to clear downloads: {err}"))?;
        conn.execute("DELETE FROM play_history", [])
            .map_err(|err| format!("Failed to clear play history: {err}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::opensubsonic::{Album, Artist, FavoritesData, Playlist, Track};

    fn sample_album(id: &str, name: &str) -> Album {
        Album {
            id: id.to_string(),
            name: name.to_string(),
            artist: "Synth Club".to_string(),
            artist_id: Some("ar-1".to_string()),
            cover_art_id: Some(id.to_string()),
            cover_art_url: Some("https://music.example.com/rest/getCoverArt?t=secret-token&s=salt".to_string()),
            year: Some(2024),
            genre: None,
            track_count: Some(10),
            duration: Some(2400),
        }
    }

    #[test]
    fn cache_saves_reads_and_strips_signed_cover_art_urls() {
        let cache = MetadataCache::open_in_memory().expect("open memory cache");
        let key = "https://music.example.com|alice";

        assert_eq!(cache.get_home(key).expect("initial home"), None);
        assert_eq!(cache.get_library(key).expect("initial library"), None);

        let home = HomeData {
            recently_played: vec![sample_album("al-1", "Midnight Echo")],
            recently_added: vec![sample_album("al-2", "Dawn Signals")],
            synced_at: Some(1_700_000_000),
        };
        cache.save_home(key, &home).expect("save home");

        let loaded_home = cache.get_home(key).expect("load home").expect("some home");
        assert_eq!(loaded_home.recently_played.len(), 1);
        assert_eq!(loaded_home.recently_played[0].name, "Midnight Echo");
        assert_eq!(loaded_home.recently_played[0].cover_art_id.as_deref(), Some("al-1"));
        assert_eq!(loaded_home.recently_played[0].cover_art_url, None);
        assert_eq!(loaded_home.synced_at, Some(1_700_000_000));

        let library = LibraryData {
            albums: vec![sample_album("al-1", "Midnight Echo")],
            artists: vec![Artist {
                id: "ar-1".to_string(),
                name: "Synth Club".to_string(),
                album_count: Some(2),
                cover_art_id: Some("ar-1".to_string()),
                cover_art_url: Some("https://music.example.com/rest/getCoverArt?t=tok".to_string()),
            }],
            playlists: vec![Playlist {
                id: "pl-1".to_string(),
                name: "Focus".to_string(),
                comment: None,
                track_count: Some(5),
                duration: Some(1000),
                cover_art_id: None,
                cover_art_url: None,
            }],
            favorites: FavoritesData {
                albums: vec![sample_album("al-1", "Midnight Echo")],
                artists: vec![],
                tracks: vec![Track {
                    id: "tr-1".to_string(),
                    title: "Pulse".to_string(),
                    artist: "Synth Club".to_string(),
                    album: "Midnight Echo".to_string(),
                    album_id: Some("al-1".to_string()),
                    artist_id: Some("ar-1".to_string()),
                    duration: Some(210),
                    track_number: Some(1),
                    disc_number: None,
                    suffix: None,
                    bit_rate: None,
                    bit_depth: None,
                    sampling_rate: None,
                    cover_art_id: Some("al-1".to_string()),
                    cover_art_url: Some("https://music.example.com/rest/getCoverArt?t=tok".to_string()),
                }],
            },
            synced_at: Some(1_700_000_001),
        };
        cache.save_library(key, &library).expect("save library");

        let loaded_lib = cache.get_library(key).expect("load library").expect("some library");
        assert_eq!(loaded_lib.albums[0].cover_art_url, None);
        assert_eq!(loaded_lib.artists[0].cover_art_url, None);
        assert_eq!(loaded_lib.favorites.tracks[0].cover_art_url, None);
        assert_eq!(loaded_lib.playlists[0].name, "Focus");
    }

    #[test]
    fn cache_isolates_entries_by_server_key_and_clears_on_invalidation() {
        let cache = MetadataCache::open_in_memory().expect("open memory cache");
        let home = HomeData {
            recently_played: vec![sample_album("al-1", "Midnight Echo")],
            recently_added: vec![],
            synced_at: Some(100),
        };
        cache
            .save_home("https://a.example.com|alice", &home)
            .expect("save a");

        assert!(cache
            .get_home("https://b.example.com|alice")
            .expect("read b")
            .is_none());
        assert!(cache
            .get_home("https://a.example.com|bob")
            .expect("read bob")
            .is_none());

        cache.clear().expect("clear");
        assert!(cache
            .get_home("https://a.example.com|alice")
            .expect("read after clear")
            .is_none());
    }

    #[test]
    fn cache_overwrites_existing_snapshot_on_refresh() {
        let cache = MetadataCache::open_in_memory().expect("open memory cache");
        let key = "https://music.example.com|alice";

        cache
            .save_home(
                key,
                &HomeData {
                    recently_played: vec![sample_album("al-1", "Old Album")],
                    recently_added: vec![],
                    synced_at: Some(10),
                },
            )
            .expect("save old");

        cache
            .save_home(
                key,
                &HomeData {
                    recently_played: vec![sample_album("al-2", "New Album")],
                    recently_added: vec![],
                    synced_at: Some(20),
                },
            )
            .expect("save new");

        let loaded = cache.get_home(key).expect("load").expect("some");
        assert_eq!(loaded.recently_played.len(), 1);
        assert_eq!(loaded.recently_played[0].name, "New Album");
        assert_eq!(loaded.synced_at, Some(20));
    }

    #[test]
    fn playback_state_persists_queue_strips_signed_urls_and_isolates_by_server_key() {
        use crate::opensubsonic::{RepeatMode, StreamQuality};

        let cache = MetadataCache::open_in_memory().expect("open memory cache");
        let key_a = "https://music.example.com|alice";
        let key_b = "https://music.example.com|bob";

        assert_eq!(cache.get_playback_state(key_a).expect("empty"), None);

        let state = PersistedPlaybackState {
            queue: vec![Track {
                id: "tr-1".to_string(),
                title: "Pulse".to_string(),
                artist: "Synth Club".to_string(),
                album: "Midnight Echo".to_string(),
                album_id: Some("al-1".to_string()),
                artist_id: Some("ar-1".to_string()),
                duration: Some(210),
                track_number: Some(1),
                disc_number: None,
                suffix: Some("flac".to_string()),
                bit_rate: Some(960),
                bit_depth: Some(16),
                sampling_rate: Some(44100),
                cover_art_id: Some("al-1".to_string()),
                cover_art_url: Some(
                    "https://music.example.com/rest/getCoverArt?id=al-1&t=secret-token&s=salt"
                        .to_string(),
                ),
            }],
            current_index: Some(0),
            position_seconds: 42.5,
            quality: StreamQuality::Transcoded,
            shuffle: true,
            repeat: RepeatMode::All,
            volume: 1.5,
            updated_at: Some(1_700_000_050),
        };

        cache.save_playback_state(key_a, &state).expect("save state");
        let loaded = cache
            .get_playback_state(key_a)
            .expect("read state")
            .expect("some state");

        assert_eq!(loaded.queue.len(), 1);
        assert_eq!(loaded.queue[0].title, "Pulse");
        assert_eq!(loaded.queue[0].cover_art_id.as_deref(), Some("al-1"));
        assert_eq!(loaded.queue[0].cover_art_url, None);
        assert_eq!(loaded.current_index, Some(0));
        assert_eq!(loaded.position_seconds, 42.5);
        assert_eq!(loaded.quality, StreamQuality::Transcoded);
        assert!(loaded.shuffle);
        assert_eq!(loaded.repeat, RepeatMode::All);
        assert_eq!(loaded.volume, 1.0);

        assert_eq!(cache.get_playback_state(key_b).expect("isolated"), None);

        cache.clear().expect("clear");
        assert_eq!(cache.get_playback_state(key_a).expect("cleared"), None);
    }

    #[test]
    fn artwork_cache_saves_reads_evicts_oldest_and_clears() {
        let cache = MetadataCache::open_in_memory().expect("open memory cache");
        let key = "https://music.example.com|alice";

        assert_eq!(cache.get_artwork(key, "al-1").expect("initial"), None);

        cache
            .save_artwork_with_limit(key, "al-1", "image/jpeg", b"img1", 10, 2)
            .expect("save 1");
        cache
            .save_artwork_with_limit(key, "al-2", "image/png", b"img2", 20, 2)
            .expect("save 2");
        assert_eq!(
            cache.get_artwork(key, "al-1").expect("read 1"),
            Some((b"img1".to_vec(), "image/jpeg".to_string()))
        );

        // Adding a 3rd entry with limit 2 evicts oldest ("al-1").
        cache
            .save_artwork_with_limit(key, "al-3", "image/webp", b"img3", 30, 2)
            .expect("save 3");
        assert_eq!(cache.get_artwork(key, "al-1").expect("evicted"), None);
        assert_eq!(
            cache.get_artwork(key, "al-2").expect("read 2"),
            Some((b"img2".to_vec(), "image/png".to_string()))
        );
        assert_eq!(
            cache.get_artwork(key, "al-3").expect("read 3"),
            Some((b"img3".to_vec(), "image/webp".to_string()))
        );

        // Isolated by server_key.
        assert_eq!(
            cache
                .get_artwork("https://other.example.com|bob", "al-2")
                .expect("other server"),
            None
        );

        cache.clear().expect("clear");
        assert_eq!(cache.get_artwork(key, "al-2").expect("cleared"), None);
    }

    #[test]
    fn play_history_aggregates_monthly_and_annual_recaps_with_streaks() {
        let cache = MetadataCache::open_in_memory().expect("open memory cache");
        let key_a = "https://music.example.com|alice";
        let key_b = "https://other.example.com|bob";

        let make_track = |id: &str, title: &str, artist: &str, album: &str| Track {
            id: id.to_string(),
            title: title.to_string(),
            artist: artist.to_string(),
            album: album.to_string(),
            album_id: Some(format!("al-{album}")),
            artist_id: Some(format!("ar-{artist}")),
            duration: Some(180),
            track_number: Some(1),
            disc_number: None,
            suffix: None,
            bit_rate: None,
            bit_depth: None,
            sampling_rate: None,
            cover_art_id: Some(format!("cov-{album}")),
            cover_art_url: None,
        };

        let ts = |y: i32, m: u32, d: u32| (days_from_civil(y, m, d) * 86_400 + 3600) as u64;

        let t1 = make_track("t1", "Alpha", "Artist A", "Album 1");
        let t2 = make_track("t2", "Beta", "Artist B", "Album 2");

        // Nov 2026: 1 play
        cache.record_play(key_a, &t2, 200, ts(2026, 11, 20)).expect("nov");
        // Dec 2026: 3-day streak (Dec 1, 2, 3) + Dec 10
        cache.record_play(key_a, &t1, 180, ts(2026, 12, 1)).expect("dec 1");
        cache.record_play(key_a, &t1, 180, ts(2026, 12, 2)).expect("dec 2");
        cache.record_play(key_a, &t2, 240, ts(2026, 12, 3)).expect("dec 3");
        cache.record_play(key_a, &t1, 180, ts(2026, 12, 10)).expect("dec 10");
        // Jan 2027: 1 play (must not leak into 2026)
        cache.record_play(key_a, &t2, 300, ts(2027, 1, 5)).expect("jan 2027");
        // Other server (must stay isolated)
        cache.record_play(key_b, &t2, 500, ts(2026, 12, 1)).expect("other");

        let dec = cache
            .get_listening_recap(key_a, 2026, Some(12))
            .expect("dec recap");
        assert_eq!(dec.total_plays, 4);
        assert_eq!(dec.total_seconds, 780);
        assert_eq!(dec.unique_tracks, 2);
        assert_eq!(dec.unique_artists, 2);
        assert_eq!(dec.active_days, 4);
        assert_eq!(dec.longest_streak_days, 3);
        assert_eq!(dec.top_tracks[0].track.id, "t1");
        assert_eq!(dec.top_tracks[0].play_count, 3);
        assert_eq!(dec.top_artists[0].name, "Artist A");
        assert_eq!(dec.top_albums[0].name, "Album 1");
        assert_eq!(dec.available_years, vec![2027, 2026]);
        assert_eq!(dec.available_months.len(), 3);

        let year_2026 = cache
            .get_listening_recap(key_a, 2026, None)
            .expect("annual 2026 recap");
        assert_eq!(year_2026.total_plays, 5);
        assert_eq!(year_2026.total_seconds, 980);
        assert_eq!(year_2026.longest_streak_days, 3);

        let isolated = cache
            .get_listening_recap(key_b, 2026, Some(12))
            .expect("isolated recap");
        assert_eq!(isolated.total_plays, 1);
        assert_eq!(isolated.total_seconds, 500);

        cache.clear().expect("clear");
        assert_eq!(
            cache
                .get_listening_recap(key_a, 2026, Some(12))
                .expect("cleared recap")
                .total_plays,
            0
        );
    }
}
