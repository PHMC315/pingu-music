const COMMANDS: &[&str] = &[
    "load",
    "play",
    "pause",
    "seek",
    "setVolume",
    "updateMetadata",
    "stop",
    "saveCredentials",
    "loadCredentials",
    "clearCredentials",
    "installApk",
    "registerListener",
    "removeListener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
