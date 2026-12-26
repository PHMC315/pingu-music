# Pingu Music

A personal music streaming client for Windows and Android that connects directly to a self-hosted Navidrome library.

## Language

**Server**:
The user-configured Navidrome instance that stores the music library, **Playlists**, and **Favorites**.
_Avoid_: Host, backend, instance

**Track**:
An individual audio item served by the **Server**, belonging to an **Album** and one or more **Artists**.
_Avoid_: Song, audio, item

**Album**:
A release grouping an ordered list of **Tracks** under an **Artist** on the **Server**.
_Avoid_: Record, collection

**Artist**:
A creator associated with **Albums** and **Tracks** on the **Server**.
_Avoid_: Author, performer

**Playlist**:
An ordered, named list of **Tracks** stored and synced directly on the **Server** (never local-only in v1).
_Avoid_: Mix, queue

**Favorite**:
A **Track**, **Album**, or **Artist** starred on the **Server**.
_Avoid_: Like, bookmark, heart

**Queue**:
The ordered list of **Tracks** scheduled for the current listening session, including the active **Track** and upcoming **Tracks**.
_Avoid_: Up next, active playlist

**Stream**:
Live audio delivery of a **Track** from the **Server** in either **Original** quality or **Transcoded** quality.
_Avoid_: Playback, download

**Scrobble**:
A listening event reported back to the **Server** to update play history and play counts for a **Track**.
_Avoid_: Play log, telemetry
