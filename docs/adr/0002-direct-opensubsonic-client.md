# Connect directly to Navidrome via OpenSubsonic with Server as single source of truth

Pingu Music connects directly to a single user-configured Navidrome Server via the OpenSubsonic/Subsonic API (salt + MD5 token authentication over HTTPS, Tailscale, or LAN) with no intermediate backend. All Playlists and Favorites are read from and mutated directly on the Server (create, add, remove, star/unstar) so changes immediately appear in Navidrome.

## Considered Options

- **Custom sync backend**: Would enable cross-device queue sync and algorithmic mixes, but adds hosting overhead and contradicts a self-hosted personal client.
- **Local-only playlists**: Simpler offline writes, but causes divergence from Navidrome and breaks multi-client usage.

## Consequences

- v1 is streaming-only (explicit offline downloads are deferred to v2); local storage holds only OS-secured Server credentials, a lightweight metadata/artwork cache for instant startup, and the last Queue/playback position.
- Algorithmic feeds not native to Navidrome (such as Quick Mixes / Discover Weekly) are excluded from v1.
