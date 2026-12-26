use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "com.pingumusic.mediasession";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredCredentials {
    pub url: String,
    #[serde(default, rename = "fallbackUrls")]
    pub fallback_urls: Vec<String>,
    pub username: String,
    pub password: String,
}

#[derive(Debug, Clone, Deserialize)]
struct LoadCredentialsResponse {
    configured: bool,
    #[serde(default)]
    url: Option<String>,
    #[serde(default, rename = "fallbackUrls")]
    fallback_urls: Vec<String>,
    #[serde(default)]
    username: Option<String>,
    #[serde(default)]
    password: Option<String>,
}

pub struct MediaSessionHandle<R: Runtime> {
    #[cfg(target_os = "android")]
    handle: tauri::plugin::PluginHandle<R>,
    #[cfg(not(target_os = "android"))]
    _marker: std::marker::PhantomData<R>,
}

impl<R: Runtime> Clone for MediaSessionHandle<R> {
    fn clone(&self) -> Self {
        Self {
            #[cfg(target_os = "android")]
            handle: self.handle.clone(),
            #[cfg(not(target_os = "android"))]
            _marker: std::marker::PhantomData,
        }
    }
}

impl<R: Runtime> MediaSessionHandle<R> {
    pub fn load_credentials(&self) -> Result<Option<StoredCredentials>, String> {
        #[cfg(target_os = "android")]
        {
            let response: LoadCredentialsResponse = self
                .handle
                .run_mobile_plugin("loadCredentials", ())
                .map_err(|err| format!("Failed to load credentials from Android Keystore: {err}"))?;
            if !response.configured {
                return Ok(None);
            }
            let (Some(url), Some(username), Some(password)) =
                (response.url, response.username, response.password)
            else {
                return Ok(None);
            };
            return Ok(Some(StoredCredentials {
                url,
                fallback_urls: response.fallback_urls,
                username,
                password,
            }));
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = LoadCredentialsResponse {
                configured: false,
                url: None,
                fallback_urls: Vec::new(),
                username: None,
                password: None,
            };
            Ok(None)
        }
    }

    pub fn save_credentials(&self, credentials: &StoredCredentials) -> Result<(), String> {
        #[cfg(target_os = "android")]
        {
            self.handle
                .run_mobile_plugin::<()>("saveCredentials", credentials)
                .map_err(|err| format!("Failed to save credentials to Android Keystore: {err}"))?;
        }
        let _ = credentials;
        Ok(())
    }

    pub fn clear_credentials(&self) -> Result<(), String> {
        #[cfg(target_os = "android")]
        {
            self.handle
                .run_mobile_plugin::<()>("clearCredentials", ())
                .map_err(|err| format!("Failed to clear credentials from Android Keystore: {err}"))?;
        }
        Ok(())
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("media-session")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            {
                let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "MediaSessionPlugin")?;
                app.manage(MediaSessionHandle { handle });
            }
            #[cfg(not(target_os = "android"))]
            {
                let _ = api;
                app.manage(MediaSessionHandle::<R> {
                    _marker: std::marker::PhantomData,
                });
            }
            Ok(())
        })
        .build()
}
