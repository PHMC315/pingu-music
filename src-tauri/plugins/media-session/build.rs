const COMMANDS: &[&str] = &[
    "load",
    "play",
    "pause",
    "seek",
    "setVolume",
    "updateMetadata",
    "stop",
    "registerListener",
    "removeListener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
