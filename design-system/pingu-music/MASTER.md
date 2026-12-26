# Pingu Music — Design System (MASTER)

Visual direction: Spotify-grade desktop density and navigation clarity paired with Apple Music-grade calm, typography, and ambient artwork depth. Dark-first neutral charcoal surfaces with a single warm orange primary accent.

## Color Tokens (Dark-First)

| Token | Value | Usage |
| --- | --- | --- |
| `--bg-canvas` | `#0E0E10` | Main app canvas / mobile background |
| `--bg-surface` | `#16161A` | Desktop sidebar, bottom player bar, mobile bottom nav |
| `--bg-elevated` | `#1E1E24` | Cards, inputs, floating mini-player, popovers |
| `--bg-hover` | `#27272F` | Interactive row/card hover surface |
| `--border-subtle` | `rgba(255, 255, 255, 0.08)` | Hairline dividers, card edges, player bar top border |
| `--text-primary` | `#F4F4F6` | Titles, active labels (contrast > 14:1 on canvas) |
| `--text-secondary` | `#A1A1AA` | Artist names, metadata, inactive nav (contrast > 6.5:1 on canvas) |
| `--text-muted` | `#71717A` | Track numbers, subtle labels (use only for large/non-essential UI; keep >= 4.5:1 for readable text) |
| `--accent-primary` | `#F97316` | Primary Play/Pause button, active nav state, playback scrubber fill, active filter pill |
| `--accent-primary-hover` | `#FB923C` | Primary CTA hover |
| `--accent-soft` | `rgba(249, 115, 22, 0.14)` | Subtle audio-quality pill background (`FLAC`) |
| `--status-connected` | `#22C55E` | Navidrome Server connected indicator dot (never use orange for connected) |
| `--status-error` | `#EF4444` | Connection error / failed stream state |

## Typography & Numbers

- **Font family**: System UI sans (`Inter`, `-apple-system`, `Segoe UI`, `Roboto`, sans-serif) for zero font-load CLS and native crispness on Windows and Android.
- **Numeric alignment**: Always apply `font-variant-numeric: tabular-nums` (`tabular-nums`) to timestamps (`1:42 / 3:58`), track numbers, play counts, and durations so digits never jitter.
- **Scale**:
  - Page heading: `28px` / `700` (desktop), `24px` / `700` (mobile), tight tracking (`-0.02em`).
  - Album detail title: `36px` / `800` (desktop), `22px` / `700` (mobile).
  - Section heading: `18px` / `600`.
  - Body / Track title: `14px–15px` / `500` (`line-height: 1.4`).
  - Metadata / Subtitle: `12px–13px` / `400`.

## Layout & Platform Structure

- **Spacing rhythm**: Strict `4px / 8px` scale (`4, 8, 12, 16, 24, 32`).
- **Desktop (Windows)**:
  - Fixed left sidebar (`240px`): Brand, primary nav (`Home`, `Search`, `Library`), `Playlists` list + `+ New Playlist`, bottom `Server` status (`Connected` green dot).
  - Top bar inside main pane: Back/Forward history + Search input (`Ctrl+K` shortcut).
  - Persistent bottom player bar (`80px`): Left (artwork, Track, Artist, Favorite, audio badge), Center (Shuffle, Prev, Orange Play/Pause, Next, Repeat + scrubber), Right (Queue toggle, Volume, Quality toggle).
- **Mobile (Android)**:
  - 3-tab bottom navigation (`Home`, `Search`, `Library`), respecting Android safe-area insets (`env(safe-area-inset-bottom)` and status bar).
  - Floating mini-player docked directly above bottom nav; list content includes bottom padding so nothing is obscured.
  - Touch targets: minimum `48×48px` (`48dp` Android) hit area on all interactive controls (expand hit area with padding when icon is `20–24px`).
- **Ambient Artwork Depth**:
  - Used on **Now Playing** (mobile full-screen sheet) and **Album Detail** header: blurred cover artwork behind a dark legibility scrim (`rgba(14, 14, 16, 0.72)` minimum) so text contrast always exceeds `4.5:1`.
- **Audio Quality Badge Discipline**:
  - Show detailed codec/bitrate (`FLAC · 16-bit / 44.1 kHz` or `Opus · 192 kbps`) only in **Now Playing**, **Desktop Player Bar**, and **Album Header** — never repeat badges on every Home card or every Album track row.

## Icons, Primitives & Libraries (Emil + UI/UX Pro Max)

- **Icons**: Single SVG family (`lucide-react`), `1.75px` stroke, consistent tokens (`16px` inline, `20px` nav/controls, `24px` primary player). Never use emojis as UI icons.
- **UI primitives**: `base-ui` (dialogs, menus, popovers, sliders, tooltips), `Sonner` (toasts), `Virtuoso` (virtualized Track/Album lists), `motion` (springs, layout, exit, gestures), `zustand` (client state), `clsx` + `cva` (Tailwind styling).

## Motion & Interaction Rules

- **Composite-only animations**: Animate `transform` and `opacity` only; never animate `width`, `height`, `top`, or `left`.
- **Zero animation on keyboard shortcuts**: Play/Pause (`Space`), seek arrows, and `Ctrl+K` Search open instantly with no transition.
- **Press feedback**: `transform: scale(0.97)` on `:active` for buttons and cards (`120ms ease-out`); never shift layout bounds.
- **Interruptible gestures**: Mobile mini-player → Now Playing sheet tracks the finger 1:1 with spring physics and can be caught/reversed mid-flight.
- **Reduced motion**: Respect `prefers-reduced-motion: reduce` globally (crossfades only, disable springs/ambient transitions).
