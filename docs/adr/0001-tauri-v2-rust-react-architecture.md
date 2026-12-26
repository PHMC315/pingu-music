# Use Tauri v2 (Rust core + React/TypeScript/Tailwind UI) for Windows and Android

We will build Pingu Music as a single Tauri v2 application with a Rust core and a shared React + TypeScript + Tailwind UI targeting Windows and Android. This gives us native Rust performance and a small binary (~5–10 MB without bundled Chromium), avoids browser CORS issues when talking to self-hosted Navidrome servers, and lets us use the full React/Tailwind design-engineering ecosystem (Base UI, Motion, Virtuoso, Sonner, Zustand) with Vitest and `cargo test` for unit testing.

## Considered Options

- **Flutter (Dart AOT + native audio plugins)**: Strong 120 fps rendering and mature Android background audio (`audio_service`), but drops compatibility with the web/React UI libraries and motion tooling we want to use.
- **Flutter + Rust (`flutter_rust_bridge`)**: Adds dual-toolchain and Android NDK/FFI build complexity with negligible speed benefit over Dart AOT for an HTTP streaming client.
- **Pure Rust UI (`Slint`/`iced`/`Dioxus`) or C++ (`Qt/QML`)**: Minimal RAM, but significantly slower to achieve fluid mobile gestures, ambient artwork blur, and Android MediaSession integration.

## Consequences

- Android lock-screen playback and Bluetooth/notification controls require a small native Android Foreground Service + MediaSession plugin wired into Tauri v2 Mobile.
- CI runs fast unit checks (`vitest`, TypeScript typecheck, lint, `cargo test`) on push/PR, while Windows installer and Android APK builds run separately on release tags.
