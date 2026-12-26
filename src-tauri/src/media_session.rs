use serde::{Deserialize, Serialize};

pub const PLUGIN_NAME: &str = "media-session";

pub const CMD_LOAD: &str = "plugin:media-session|load";
pub const CMD_PLAY: &str = "plugin:media-session|play";
pub const CMD_PAUSE: &str = "plugin:media-session|pause";
pub const CMD_SEEK: &str = "plugin:media-session|seek";
pub const CMD_SET_VOLUME: &str = "plugin:media-session|setVolume";
pub const CMD_UPDATE_METADATA: &str = "plugin:media-session|updateMetadata";
pub const CMD_STOP: &str = "plugin:media-session|stop";

pub const EVENT_STATE: &str = "media-session://state";
pub const EVENT_REMOTE: &str = "media-session://remote";
pub const EVENT_ENDED: &str = "media-session://ended";
pub const EVENT_ERROR: &str = "media-session://error";
pub const EVENT_FOCUS: &str = "media-session://focus";

const DUCK_MULTIPLIER: f64 = 0.2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MediaPlaybackState {
    Idle,
    Playing,
    Paused,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaMetadata {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_seconds: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artwork_url: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaLoadPayload {
    pub stream_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_position_seconds: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metadata: Option<MediaMetadata>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSnapshot {
    pub state: MediaPlaybackState,
    pub stream_url: Option<String>,
    pub position_seconds: f64,
    pub duration_seconds: f64,
    pub volume: f64,
}

impl Default for MediaSnapshot {
    fn default() -> Self {
        Self {
            state: MediaPlaybackState::Idle,
            stream_url: None,
            position_seconds: 0.0,
            duration_seconds: 0.0,
            volume: 1.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum MediaRemoteCommand {
    Play,
    Pause,
    Toggle,
    Next,
    Previous,
    #[serde(rename_all = "camelCase")]
    Seek {
        position_seconds: f64,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum AudioFocusEvent {
    Gain {
        #[serde(skip_serializing_if = "Option::is_none")]
        resume: Option<bool>,
    },
    Loss,
    LossTransient,
    LossTransientCanDuck,
    BecomingNoisy,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "event", content = "payload", rename_all = "camelCase")]
pub enum MediaSessionEvent {
    State(MediaSnapshot),
    Remote(MediaRemoteCommand),
    Ended,
    Error { message: String },
    Focus(AudioFocusEvent),
}

pub fn clamp_volume(volume: f64) -> f64 {
    if !volume.is_finite() {
        return 1.0;
    }
    volume.clamp(0.0, 1.0)
}

pub fn clamp_seconds(seconds: f64) -> f64 {
    if !seconds.is_finite() {
        return 0.0;
    }
    seconds.max(0.0)
}

/// Tracks playback state and audio-focus transitions identically to Android's
/// `PinguMediaService` so behavior is verifiable without an Android SDK.
#[derive(Debug, Clone, Default)]
pub struct MediaSessionState {
    pub snapshot: MediaSnapshot,
    pub metadata: Option<MediaMetadata>,
    resume_on_focus_gain: bool,
    ducked: bool,
}

impl MediaSessionState {
    pub fn effective_volume(&self) -> f64 {
        if self.ducked {
            self.snapshot.volume * DUCK_MULTIPLIER
        } else {
            self.snapshot.volume
        }
    }

    pub fn apply_load(&mut self, payload: MediaLoadPayload) {
        let start = clamp_seconds(payload.start_position_seconds.unwrap_or(0.0));
        let duration = payload
            .metadata
            .as_ref()
            .and_then(|m| m.duration_seconds)
            .map(clamp_seconds)
            .unwrap_or(self.snapshot.duration_seconds);
        self.snapshot.stream_url = Some(payload.stream_url);
        self.snapshot.position_seconds = start;
        self.snapshot.duration_seconds = duration;
        self.snapshot.state = MediaPlaybackState::Paused;
        self.metadata = payload.metadata;
        self.resume_on_focus_gain = false;
    }

    pub fn apply_play(&mut self) {
        if self.snapshot.stream_url.is_some() {
            self.snapshot.state = MediaPlaybackState::Playing;
            self.resume_on_focus_gain = false;
        }
    }

    pub fn apply_pause(&mut self) {
        if self.snapshot.stream_url.is_some() {
            self.snapshot.state = MediaPlaybackState::Paused;
            self.resume_on_focus_gain = false;
        }
    }

    pub fn apply_seek(&mut self, position_seconds: f64) {
        let target = clamp_seconds(position_seconds);
        self.snapshot.position_seconds = if self.snapshot.duration_seconds > 0.0 {
            target.min(self.snapshot.duration_seconds)
        } else {
            target
        };
    }

    pub fn apply_volume(&mut self, volume: f64) {
        self.snapshot.volume = clamp_volume(volume);
    }

    pub fn apply_stop(&mut self) {
        self.snapshot.state = MediaPlaybackState::Idle;
        self.snapshot.stream_url = None;
        self.snapshot.position_seconds = 0.0;
        self.snapshot.duration_seconds = 0.0;
        self.metadata = None;
        self.resume_on_focus_gain = false;
        self.ducked = false;
    }

    pub fn apply_focus(&mut self, event: &AudioFocusEvent) -> Option<AudioFocusEvent> {
        match event {
            AudioFocusEvent::LossTransient => {
                self.resume_on_focus_gain = self.snapshot.state == MediaPlaybackState::Playing;
                if self.snapshot.state == MediaPlaybackState::Playing {
                    self.snapshot.state = MediaPlaybackState::Paused;
                }
                Some(AudioFocusEvent::LossTransient)
            }
            AudioFocusEvent::LossTransientCanDuck => {
                self.ducked = true;
                Some(AudioFocusEvent::LossTransientCanDuck)
            }
            AudioFocusEvent::Loss => {
                self.resume_on_focus_gain = false;
                self.ducked = false;
                if self.snapshot.state == MediaPlaybackState::Playing {
                    self.snapshot.state = MediaPlaybackState::Paused;
                }
                Some(AudioFocusEvent::Loss)
            }
            AudioFocusEvent::BecomingNoisy => {
                self.resume_on_focus_gain = false;
                if self.snapshot.state == MediaPlaybackState::Playing {
                    self.snapshot.state = MediaPlaybackState::Paused;
                }
                Some(AudioFocusEvent::BecomingNoisy)
            }
            AudioFocusEvent::Gain { .. } => {
                self.ducked = false;
                let should_resume = self.resume_on_focus_gain && self.snapshot.stream_url.is_some();
                self.resume_on_focus_gain = false;
                if should_resume {
                    self.snapshot.state = MediaPlaybackState::Playing;
                }
                Some(AudioFocusEvent::Gain {
                    resume: Some(should_resume),
                })
            }
        }
    }
}

/// Android plugin registration entry point. Actual JNI/plugin wiring lives in
/// `src-tauri/plugins/media-session/` and is linked during Android builds.
#[cfg(target_os = "android")]
pub const ANDROID_PLUGIN_PACKAGE: &str = "com.pingumusic.mediasession";

#[cfg(target_os = "android")]
pub const ANDROID_PLUGIN_CLASS: &str = "MediaSessionPlugin";

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_metadata() -> MediaMetadata {
        MediaMetadata {
            id: "tr-1".to_string(),
            title: "Night Drive".to_string(),
            artist: "Neon Penguin".to_string(),
            album: "Midnight Signals".to_string(),
            duration_seconds: Some(240.0),
            artwork_url: Some("https://music.example.local/rest/getCoverArt?id=al-1".to_string()),
        }
    }

    #[test]
    fn remote_commands_and_focus_events_match_frontend_camel_case_contract() {
        let seek_json = serde_json::to_value(MediaRemoteCommand::Seek {
            position_seconds: 42.5,
        })
        .expect("serialize seek command");
        assert_eq!(
            seek_json,
            serde_json::json!({ "type": "seek", "positionSeconds": 42.5 })
        );

        let toggle_json =
            serde_json::to_value(MediaRemoteCommand::Toggle).expect("serialize toggle command");
        assert_eq!(toggle_json, serde_json::json!({ "type": "toggle" }));

        let focus_json = serde_json::to_value(AudioFocusEvent::Gain { resume: Some(true) })
            .expect("serialize focus event");
        assert_eq!(
            focus_json,
            serde_json::json!({ "type": "gain", "resume": true })
        );

        let parsed: MediaRemoteCommand =
            serde_json::from_str(r#"{"type":"previous"}"#).expect("deserialize previous command");
        assert_eq!(parsed, MediaRemoteCommand::Previous);
    }

    #[test]
    fn media_load_payload_serializes_track_metadata_in_camel_case() {
        let payload = MediaLoadPayload {
            stream_url: "https://music.example.local/rest/stream?id=tr-1".to_string(),
            start_position_seconds: Some(15.0),
            metadata: Some(sample_metadata()),
        };

        let json = serde_json::to_value(&payload).expect("serialize MediaLoadPayload");
        assert_eq!(json["streamUrl"], "https://music.example.local/rest/stream?id=tr-1");
        assert_eq!(json["startPositionSeconds"], 15.0);
        assert_eq!(json["metadata"]["title"], "Night Drive");
        assert_eq!(json["metadata"]["artist"], "Neon Penguin");
        assert_eq!(json["metadata"]["album"], "Midnight Signals");
        assert_eq!(json["metadata"]["durationSeconds"], 240.0);
        assert_eq!(
            json["metadata"]["artworkUrl"],
            "https://music.example.local/rest/getCoverArt?id=al-1"
        );
    }

    #[test]
    fn audio_focus_transitions_preserve_volume_and_resume_only_after_transient_loss() {
        let mut session = MediaSessionState::default();
        session.apply_load(MediaLoadPayload {
            stream_url: "https://music.example.local/rest/stream?id=tr-1".to_string(),
            start_position_seconds: Some(10.0),
            metadata: Some(sample_metadata()),
        });
        session.apply_volume(0.8);
        session.apply_play();

        assert_eq!(session.snapshot.state, MediaPlaybackState::Playing);
        assert!((session.effective_volume() - 0.8).abs() < f64::EPSILON);

        session.apply_focus(&AudioFocusEvent::LossTransientCanDuck);
        assert_eq!(session.snapshot.state, MediaPlaybackState::Playing);
        assert!((session.snapshot.volume - 0.8).abs() < f64::EPSILON);
        assert!((session.effective_volume() - 0.16).abs() < 1e-6);

        session.apply_focus(&AudioFocusEvent::LossTransient);
        assert_eq!(session.snapshot.state, MediaPlaybackState::Paused);

        let gain = session.apply_focus(&AudioFocusEvent::Gain { resume: None });
        assert_eq!(gain, Some(AudioFocusEvent::Gain { resume: Some(true) }));
        assert_eq!(session.snapshot.state, MediaPlaybackState::Playing);
        assert!((session.effective_volume() - 0.8).abs() < f64::EPSILON);

        session.apply_focus(&AudioFocusEvent::BecomingNoisy);
        assert_eq!(session.snapshot.state, MediaPlaybackState::Paused);

        let gain_after_noisy = session.apply_focus(&AudioFocusEvent::Gain { resume: None });
        assert_eq!(
            gain_after_noisy,
            Some(AudioFocusEvent::Gain {
                resume: Some(false)
            })
        );
        assert_eq!(session.snapshot.state, MediaPlaybackState::Paused);

        session.apply_play();
        session.apply_focus(&AudioFocusEvent::Loss);
        assert_eq!(session.snapshot.state, MediaPlaybackState::Paused);
        let gain_after_loss = session.apply_focus(&AudioFocusEvent::Gain { resume: None });
        assert_eq!(
            gain_after_loss,
            Some(AudioFocusEvent::Gain {
                resume: Some(false)
            })
        );
    }

    #[test]
    fn seek_and_volume_clamp_bounds_and_stop_resets_state() {
        let mut session = MediaSessionState::default();
        session.apply_load(MediaLoadPayload {
            stream_url: "https://music.example.local/rest/stream?id=tr-1".to_string(),
            start_position_seconds: Some(0.0),
            metadata: Some(sample_metadata()),
        });

        session.apply_seek(999.0);
        assert_eq!(session.snapshot.position_seconds, 240.0);
        session.apply_seek(-10.0);
        assert_eq!(session.snapshot.position_seconds, 0.0);

        session.apply_volume(2.5);
        assert_eq!(session.snapshot.volume, 1.0);
        session.apply_volume(-1.0);
        assert_eq!(session.snapshot.volume, 0.0);

        session.apply_stop();
        assert_eq!(session.snapshot.state, MediaPlaybackState::Idle);
        assert_eq!(session.snapshot.stream_url, None);
        assert!(session.metadata.is_none());
    }
}
