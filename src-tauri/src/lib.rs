use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ServerStatus {
    pub connected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub fn default_server_status() -> ServerStatus {
    ServerStatus {
        connected: false,
        url: None,
        error: Some("Server not configured".to_string()),
    }
}

#[tauri::command]
fn ping_server() -> ServerStatus {
    default_server_status()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![ping_server])
        .run(tauri::generate_context!())
        .expect("error while running Pingu Music");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_server_status_reports_unconfigured_server() {
        let status = default_server_status();
        assert!(!status.connected);
        assert_eq!(status.url, None);
        assert_eq!(status.error.as_deref(), Some("Server not configured"));

        let json = serde_json::to_value(&status).expect("serialize ServerStatus");
        assert_eq!(json["connected"], false);
        assert_eq!(json["error"], "Server not configured");
        assert!(json.get("url").is_none());
    }
}
