# Coding Standards

Review-time standards for Pingu Music (complements `GLOSSARY.md`, `docs/adr/`, and `design-system/pingu-music/MASTER.md`).

## Android (Tauri v2)

- **Plugin events**: Receive Kotlin `Plugin.trigger(...)` events via `addPluginListener` from `@tauri-apps/api/core`, and declare `"registerListener"` / `"removeListener"` in the plugin's `build.rs` and `permissions/default.toml`.
- **Audio engine**: Stream HTTP/Opus/FLAC audio on Android with **Media3 ExoPlayer** (`androidx.media3:media3-exoplayer`) rather than legacy `android.media.MediaPlayer`, and promote the foreground service at the start of `load()`.
- **Generated Android project**: Keep `compileSdk = 37` on Android library plugins and run `npm.cmd run android:patch` after `tauri android init` to apply cleartext HTTP and dark `WindowInsets` bars.

## UI & Domain

- **Touch targets**: Keep interactive mobile controls at `>= 48×48px` (`min-h-12` / `min-w-12`).
- **Audio quality badges**: Display codec/bitrate badges only in Now Playing, Desktop Player Bar, and Album Header.
- **Glossary alignment**: Use `GLOSSARY.md` terms in UI labels and domain types (e.g., `Stream position`, `Track`, `Server`).
