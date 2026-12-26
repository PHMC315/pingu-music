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
            );",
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
}
