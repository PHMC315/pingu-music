use std::sync::Mutex;

use crate::opensubsonic::ServerConfig;

pub const SERVICE_NAME: &str = "com.pingumusic.app";
pub const ACCOUNT_NAME: &str = "navidrome-server";

pub trait CredentialStore: Send + Sync {
    fn load(&self) -> Result<Option<ServerConfig>, String>;
    fn save(&self, config: &ServerConfig) -> Result<(), String>;
    fn clear(&self) -> Result<(), String>;
}

/// In-memory credential store used in tests and as a non-plaintext fallback
/// on platforms without an OS keychain adapter wired yet (pending Android
/// SDK/NDK Keystore bridge).
#[derive(Default)]
pub struct MemoryCredentialStore {
    inner: Mutex<Option<ServerConfig>>,
}

impl MemoryCredentialStore {
    pub fn new() -> Self {
        Self::default()
    }
}

impl CredentialStore for MemoryCredentialStore {
    fn load(&self) -> Result<Option<ServerConfig>, String> {
        let guard = self
            .inner
            .lock()
            .map_err(|_| "Credential store lock poisoned".to_string())?;
        Ok(guard.clone())
    }

    fn save(&self, config: &ServerConfig) -> Result<(), String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Credential store lock poisoned".to_string())?;
        *guard = Some(config.clone());
        Ok(())
    }

    fn clear(&self) -> Result<(), String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Credential store lock poisoned".to_string())?;
        *guard = None;
        Ok(())
    }
}

#[cfg(any(windows, target_os = "linux"))]
pub struct OsCredentialStore {
    service: String,
    account: String,
}

#[cfg(any(windows, target_os = "linux"))]
impl OsCredentialStore {
    pub fn new() -> Self {
        Self {
            service: SERVICE_NAME.to_string(),
            account: ACCOUNT_NAME.to_string(),
        }
    }

    fn entry(&self) -> Result<keyring::Entry, String> {
        keyring::Entry::new(&self.service, &self.account)
            .map_err(|err| format!("Failed to access OS credential store: {err}"))
    }
}

#[cfg(any(windows, target_os = "linux"))]
impl Default for OsCredentialStore {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(any(windows, target_os = "linux"))]
impl CredentialStore for OsCredentialStore {
    fn load(&self) -> Result<Option<ServerConfig>, String> {
        let entry = self.entry()?;
        match entry.get_password() {
            Ok(raw) => {
                let config: ServerConfig = serde_json::from_str(&raw)
                    .map_err(|_| "Saved Server credentials could not be read".to_string())?;
                Ok(Some(config))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(format!("Failed to load Server credentials: {err}")),
        }
    }

    fn save(&self, config: &ServerConfig) -> Result<(), String> {
        let entry = self.entry()?;
        let serialized = serde_json::to_string(config)
            .map_err(|_| "Failed to serialize Server credentials".to_string())?;
        entry
            .set_password(&serialized)
            .map_err(|err| format!("Failed to save Server credentials securely: {err}"))
    }

    fn clear(&self) -> Result<(), String> {
        let entry = self.entry()?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(format!("Failed to clear Server credentials: {err}")),
        }
    }
}

#[cfg(target_os = "android")]
pub struct AndroidCredentialStore {
    handle: tauri_plugin_media_session::MediaSessionHandle<tauri::Wry>,
}

#[cfg(target_os = "android")]
impl AndroidCredentialStore {
    pub fn new(handle: tauri_plugin_media_session::MediaSessionHandle<tauri::Wry>) -> Self {
        Self { handle }
    }
}

#[cfg(target_os = "android")]
impl CredentialStore for AndroidCredentialStore {
    fn load(&self) -> Result<Option<ServerConfig>, String> {
        Ok(self.handle.load_credentials()?.map(|c| ServerConfig {
            url: c.url,
            username: c.username,
            password: c.password,
        }))
    }

    fn save(&self, config: &ServerConfig) -> Result<(), String> {
        self.handle
            .save_credentials(&tauri_plugin_media_session::StoredCredentials {
                url: config.url.clone(),
                username: config.username.clone(),
                password: config.password.clone(),
            })
    }

    fn clear(&self) -> Result<(), String> {
        self.handle.clear_credentials()
    }
}

/// Fallback for platforms without a native OS keyring adapter wired yet
/// (Android uses `AndroidCredentialStore` via Keystore).
#[cfg(not(any(windows, target_os = "linux")))]
pub struct OsCredentialStore {
    fallback: MemoryCredentialStore,
}

#[cfg(not(any(windows, target_os = "linux")))]
impl OsCredentialStore {
    pub fn new() -> Self {
        Self {
            fallback: MemoryCredentialStore::new(),
        }
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
impl Default for OsCredentialStore {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
impl CredentialStore for OsCredentialStore {
    fn load(&self) -> Result<Option<ServerConfig>, String> {
        self.fallback.load()
    }

    fn save(&self, config: &ServerConfig) -> Result<(), String> {
        self.fallback.save(config)
    }

    fn clear(&self) -> Result<(), String> {
        self.fallback.clear()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_credential_store_saves_loads_and_clears() {
        let store = MemoryCredentialStore::new();
        assert_eq!(store.load().expect("initial load"), None);

        let config = ServerConfig {
            url: "https://music.example.com".to_string(),
            username: "alice".to_string(),
            password: "secret".to_string(),
        };
        store.save(&config).expect("save");
        assert_eq!(store.load().expect("load after save"), Some(config));

        store.clear().expect("clear");
        assert_eq!(store.load().expect("load after clear"), None);
    }

    #[test]
    fn server_config_json_round_trip_preserves_fields() {
        let config = ServerConfig {
            url: "http://192.168.1.50:4533".to_string(),
            username: "paulo".to_string(),
            password: "p@ss:word!".to_string(),
        };
        let encoded = serde_json::to_string(&config).expect("encode");
        let decoded: ServerConfig = serde_json::from_str(&encoded).expect("decode");
        assert_eq!(decoded, config);
    }
}
