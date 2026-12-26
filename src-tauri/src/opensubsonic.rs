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
    let normalized = normalize_server_url(base_url)?;
    let endpoint_trimmed = endpoint.trim_start_matches('/');
    let mut url = Url::parse(&format!("{normalized}/rest/{endpoint_trimmed}"))
        .map_err(|_| ServerError::new("Invalid Server URL"))?;

    let auth = build_auth_params(username, password, salt);
    url.query_pairs_mut()
        .append_pair("u", &auth.username)
        .append_pair("t", &auth.token)
        .append_pair("s", &auth.salt)
        .append_pair("v", API_VERSION)
        .append_pair("c", CLIENT_NAME)
        .append_pair("f", "json");

    Ok(url.into())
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
}

#[derive(Deserialize)]
struct SubsonicError {
    code: i32,
    message: Option<String>,
}

pub fn parse_ping_response(body: &str) -> Result<(), ServerError> {
    let envelope: SubsonicEnvelope = serde_json::from_str(body)
        .map_err(|_| ServerError::new("Invalid response from Server — verify the Navidrome URL"))?;

    match envelope.response.status.as_str() {
        "ok" => Ok(()),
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
}
