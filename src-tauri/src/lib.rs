pub mod credentials;
pub mod opensubsonic;

use std::sync::Arc;

use credentials::{CredentialStore, OsCredentialStore};
use opensubsonic::{
    generate_salt, ping_server, HttpTransport, ReqwestTransport, ServerConfig,
};
use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ServerStatus {
    pub connected: bool,
    pub configured: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub username: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub fn default_server_status() -> ServerStatus {
    ServerStatus {
        connected: false,
        configured: false,
        url: None,
        username: None,
        error: Some("Server not configured".to_string()),
    }
}

pub struct AppCore {
    transport: Arc<dyn HttpTransport>,
    credentials: Arc<dyn CredentialStore>,
}

impl AppCore {
    pub fn new(
        transport: Arc<dyn HttpTransport>,
        credentials: Arc<dyn CredentialStore>,
    ) -> Self {
        Self {
            transport,
            credentials,
        }
    }

    pub fn test_connection(&self, config: ServerConfig) -> ServerStatus {
        let salt = match generate_salt() {
            Ok(salt) => salt,
            Err(err) => {
                return ServerStatus {
                    connected: false,
                    configured: false,
                    url: Some(config.url),
                    username: Some(config.username),
                    error: Some(err.message),
                };
            }
        };

        match ping_server(self.transport.as_ref(), &config, &salt) {
            Ok(validated) => ServerStatus {
                connected: true,
                configured: false,
                url: Some(validated.url),
                username: Some(validated.username),
                error: None,
            },
            Err(err) => ServerStatus {
                connected: false,
                configured: false,
                url: Some(config.url.trim().to_string()),
                username: Some(config.username.trim().to_string()),
                error: Some(err.message),
            },
        }
    }

    pub fn save_config(&self, config: ServerConfig) -> ServerStatus {
        let salt = match generate_salt() {
            Ok(salt) => salt,
            Err(err) => {
                return ServerStatus {
                    connected: false,
                    configured: false,
                    url: Some(config.url),
                    username: Some(config.username),
                    error: Some(err.message),
                };
            }
        };

        let validated = match ping_server(self.transport.as_ref(), &config, &salt) {
            Ok(validated) => validated,
            Err(err) => {
                return ServerStatus {
                    connected: false,
                    configured: false,
                    url: Some(config.url.trim().to_string()),
                    username: Some(config.username.trim().to_string()),
                    error: Some(err.message),
                };
            }
        };

        if let Err(err) = self.credentials.save(&validated) {
            return ServerStatus {
                connected: false,
                configured: false,
                url: Some(validated.url),
                username: Some(validated.username),
                error: Some(err),
            };
        }

        ServerStatus {
            connected: true,
            configured: true,
            url: Some(validated.url),
            username: Some(validated.username),
            error: None,
        }
    }

    pub fn get_status(&self) -> ServerStatus {
        let config = match self.credentials.load() {
            Ok(Some(config)) => config,
            Ok(None) => return default_server_status(),
            Err(err) => {
                return ServerStatus {
                    connected: false,
                    configured: false,
                    url: None,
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
                    url: Some(config.url),
                    username: Some(config.username),
                    error: Some(err.message),
                };
            }
        };

        match ping_server(self.transport.as_ref(), &config, &salt) {
            Ok(validated) => ServerStatus {
                connected: true,
                configured: true,
                url: Some(validated.url),
                username: Some(validated.username),
                error: None,
            },
            Err(err) => ServerStatus {
                connected: false,
                configured: true,
                url: Some(config.url),
                username: Some(config.username),
                error: Some(err.message),
            },
        }
    }

    pub fn clear_config(&self) -> ServerStatus {
        match self.credentials.clear() {
            Ok(()) => default_server_status(),
            Err(err) => ServerStatus {
                connected: false,
                configured: true,
                url: None,
                username: None,
                error: Some(err),
            },
        }
    }
}

#[tauri::command]
async fn test_server_connection(
    core: State<'_, Arc<AppCore>>,
    url: String,
    username: String,
    password: String,
) -> Result<ServerStatus, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || {
        core.test_connection(ServerConfig {
            url,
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
    username: String,
    password: String,
) -> Result<ServerStatus, String> {
    let core = Arc::clone(&core);
    tauri::async_runtime::spawn_blocking(move || {
        core.save_config(ServerConfig {
            url,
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let transport =
        ReqwestTransport::new().expect("failed to initialize HTTP transport for Pingu Music");
    let credentials = OsCredentialStore::new();
    let core = Arc::new(AppCore::new(Arc::new(transport), Arc::new(credentials)));

    tauri::Builder::default()
        .manage(core)
        .invoke_handler(tauri::generate_handler![
            test_server_connection,
            save_server_config,
            get_server_status,
            clear_server_config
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
            username: "alice".to_string(),
            password: "secret".to_string(),
        });
        assert!(result.connected);
        assert!(!result.configured);
        assert_eq!(credentials.load().expect("load"), None);
    }
}
