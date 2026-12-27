import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { VirtuosoMockContext } from 'react-virtuoso';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import {
  createFakeAudioPort,
  createFakeBackendBridge,
} from './lib/adapters/fakes';
import type {
  AlbumDetail,
  ArtistDetail,
  HomeData,
  LibraryData,
  PlaylistDetail,
  Track,
} from './lib/ports';
import { AppProviders } from './providers/AppProviders';
import { INITIAL_APP_STATE, useAppStore } from './store/useAppStore';
import {
  INITIAL_PLAYER_STATE,
  scrobbleThresholdSeconds,
  usePlayerStore,
} from './store/usePlayerStore';

const CONNECTED_STATUS = {
  connected: true,
  configured: true,
  url: 'https://music.example.local',
  username: 'alice',
};

const TRACK_1: Track = {
  id: 'tr-1',
  title: 'First Light',
  artist: 'Synth Club',
  album: 'Midnight Echo',
  albumId: 'al-1',
  artistId: 'ar-1',
  duration: 200,
  trackNumber: 1,
  suffix: 'flac',
  bitDepth: 24,
  samplingRate: 96000,
  coverArtId: 'al-1',
  coverArtUrl: 'https://music.example.local/rest/getCoverArt?id=al-1',
};

const TRACK_2: Track = {
  id: 'tr-2',
  title: 'Second Wave',
  artist: 'Synth Club',
  album: 'Midnight Echo',
  albumId: 'al-1',
  artistId: 'ar-1',
  duration: 600,
  trackNumber: 2,
  suffix: 'flac',
  bitDepth: 16,
  samplingRate: 44100,
  coverArtId: 'al-1',
  coverArtUrl: 'https://music.example.local/rest/getCoverArt?id=al-1',
};

const TRACK_3: Track = {
  id: 'tr-3',
  title: 'Night Harbor',
  artist: 'Polar Waves',
  album: 'Dawn Signals',
  albumId: 'al-2',
  artistId: 'ar-2',
  duration: 180,
  trackNumber: 1,
  suffix: 'opus',
  bitRate: 192,
  coverArtId: 'al-2',
};

const SAMPLE_HOME: HomeData = {
  recentlyPlayed: [
    {
      id: 'al-1',
      name: 'Midnight Echo',
      artist: 'Synth Club',
      artistId: 'ar-1',
      coverArtId: 'al-1',
      coverArtUrl: 'https://music.example.local/rest/getCoverArt?id=al-1',
    },
  ],
  recentlyAdded: [],
  syncedAt: 100,
};

const SAMPLE_LIBRARY: LibraryData = {
  albums: SAMPLE_HOME.recentlyPlayed,
  artists: [{ id: 'ar-1', name: 'Synth Club', albumCount: 1 }],
  playlists: [{ id: 'pl-1', name: 'Late Night', trackCount: 2 }],
  favorites: { albums: [], artists: [], tracks: [] },
  syncedAt: 100,
};

const SAMPLE_ALBUM_DETAIL: AlbumDetail = {
  album: {
    ...SAMPLE_HOME.recentlyPlayed[0],
    year: 2024,
    trackCount: 2,
    duration: 800,
  },
  tracks: [TRACK_1, TRACK_2],
};

const SAMPLE_ARTIST_DETAIL: ArtistDetail = {
  artist: { id: 'ar-1', name: 'Synth Club', albumCount: 1 },
  albums: SAMPLE_HOME.recentlyPlayed,
  topTracks: [TRACK_1, TRACK_3],
};

const SAMPLE_PLAYLIST_DETAIL: PlaylistDetail = {
  playlist: { id: 'pl-1', name: 'Late Night', trackCount: 2, duration: 380 },
  tracks: [TRACK_3, TRACK_1],
};

function renderApp(
  backend = createFakeBackendBridge(CONNECTED_STATUS),
  audio = createFakeAudioPort(),
  props: React.ComponentProps<typeof App> = {},
) {
  return {
    backend,
    audio,
    ...render(
      <VirtuosoMockContext.Provider
        value={{ viewportHeight: 800, itemHeight: 72 }}
      >
        <AppProviders backend={backend} audio={audio}>
          <App {...props} />
        </AppProviders>
      </VirtuosoMockContext.Provider>,
    ),
  };
}

describe('Player, Queue, Quality toggle, and Scrobbling', () => {
  beforeEach(() => {
    useAppStore.setState({ ...INITIAL_APP_STATE });
    usePlayerStore.setState({ ...INITIAL_PLAYER_STATE });
  });

  it('plays an Album, populates Queue, shows Desktop Player Bar with quality badge and tabular-nums timestamps, and scrobbles once per play', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setAlbumDetailResponse('al-1', SAMPLE_ALBUM_DETAIL);
    const audio = createFakeAudioPort();

    renderApp(backend, audio, {
      trackActionSlot: (track) => (
        <button type="button" aria-label={`Favorite ${track.title}`}>
          Fav
        </button>
      ),
    });

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));

    const bar = await screen.findByTestId('desktop-player-bar');
    expect(within(bar).getByText('First Light')).toBeInTheDocument();
    expect(within(bar).getByText('Synth Club')).toBeInTheDocument();
    expect(within(bar).getByTestId('player-quality-badge')).toHaveTextContent(
      'FLAC · 24-bit / 96 kHz',
    );
    expect(within(bar).getByTestId('player-position')).toHaveClass('tabular-nums');
    expect(within(bar).getByTestId('player-duration')).toHaveClass('tabular-nums');
    expect(within(bar).getByTestId('player-duration')).toHaveTextContent('3:20');
    expect(
      within(bar).getByRole('button', { name: 'Favorite First Light' }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(audio.getSnapshot().state).toBe('playing');
    });
    expect(backend.getLastStreamRequest()).toEqual({
      trackId: 'tr-1',
      quality: 'original',
    });
    expect(audio.getSnapshot().streamUrl).toContain('format=raw');

    // Now-playing scrobble fired on start
    await waitFor(() => {
      expect(backend.getScrobbles()).toEqual([
        { trackId: 'tr-1', submission: false },
      ]);
    });

    // Position before half duration (99s < 100s) does not submit scrobble
    act(() => {
      audio.emit({ positionSeconds: 99, durationSeconds: 200 });
    });
    expect(backend.getScrobbles()).toHaveLength(1);

    // Passing half duration (100s) submits scrobble ONCE
    act(() => {
      audio.emit({ positionSeconds: 100, durationSeconds: 200 });
      audio.emit({ positionSeconds: 150, durationSeconds: 200 });
    });
    expect(backend.getScrobbles()).toEqual([
      { trackId: 'tr-1', submission: false },
      { trackId: 'tr-1', submission: true },
    ]);

    // Long track (> 480s) caps scrobble threshold at 240s
    expect(scrobbleThresholdSeconds(600)).toBe(240);
    expect(scrobbleThresholdSeconds(200)).toBe(100);
    expect(scrobbleThresholdSeconds(0)).toBeNull();
  });

  it('starts Stream playback from Artist and Playlist detail views', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setArtistDetailResponse('ar-1', SAMPLE_ARTIST_DETAIL);
    backend.setPlaylistDetailResponse('pl-1', SAMPLE_PLAYLIST_DETAIL);
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    // Play Artist
    const primaryNav = await screen.findByRole('navigation', {
      name: 'Primary navigation',
    });
    fireEvent.click(within(primaryNav).getByRole('button', { name: 'Library' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Artists' }));
    fireEvent.click(await screen.findByRole('button', { name: /Synth Club/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Artist' }));
    await waitFor(() => {
      expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual([
        'tr-1',
        'tr-3',
      ]);
    });

    // Play Playlist
    fireEvent.click(await screen.findByRole('button', { name: 'Late Night' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Playlist' }));
    await waitFor(() => {
      expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual([
        'tr-3',
        'tr-1',
      ]);
    });
    expect(backend.getLastStreamRequest()?.trackId).toBe('tr-3');
  });

  it('controls Play/Pause, Next, Previous, Repeat, Shuffle, Quality toggle, and ended auto-advance', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setAlbumDetailResponse('al-1', SAMPLE_ALBUM_DETAIL);
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));
    const bar = await screen.findByTestId('desktop-player-bar');
    await waitFor(() => expect(audio.getSnapshot().state).toBe('playing'));

    // Toggle quality Original -> Transcoded preserves position & playing state
    act(() => {
      audio.emit({ positionSeconds: 45, durationSeconds: 200 });
    });
    fireEvent.click(
      within(bar).getByRole('button', { name: /Stream quality: Original/i }),
    );
    await waitFor(() => {
      expect(backend.getLastStreamRequest()).toEqual({
        trackId: 'tr-1',
        quality: 'transcoded',
      });
    });
    expect(audio.getLastLoadOptions()?.startPositionSeconds).toBe(45);
    expect(within(bar).getByTestId('player-quality-badge')).toHaveTextContent(
      'OPUS · 192 kbps',
    );
    expect(within(bar).getByText('Transcoded')).toBeInTheDocument();

    // Pause / Resume
    fireEvent.click(within(bar).getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(audio.getSnapshot().state).toBe('paused'));
    fireEvent.click(within(bar).getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(audio.getSnapshot().state).toBe('playing'));

    // Previous when > 3s restarts current track instead of skipping back
    act(() => {
      audio.emit({ positionSeconds: 25, durationSeconds: 200 });
    });
    fireEvent.click(within(bar).getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(audio.getSnapshot().positionSeconds).toBe(0));
    expect(within(bar).getByText('First Light')).toBeInTheDocument();

    // Next advances to second Track
    fireEvent.click(within(bar).getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(within(bar).getByText('Second Wave')).toBeInTheDocument();
    });

    // Previous when <= 3s goes back to First Light
    fireEvent.click(within(bar).getByRole('button', { name: 'Previous' }));
    await waitFor(() => {
      expect(within(bar).getByText('First Light')).toBeInTheDocument();
    });

    // Cycle Repeat off -> all -> one
    const repeatBtn = within(bar).getByRole('button', { name: 'Repeat off' });
    fireEvent.click(repeatBtn);
    expect(within(bar).getByRole('button', { name: 'Repeat all' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(within(bar).getByRole('button', { name: 'Repeat all' }));
    expect(within(bar).getByRole('button', { name: 'Repeat one' })).toBeInTheDocument();

    // Repeat one replays current track on ended event
    act(() => {
      audio.emitEvent({ type: 'ended' });
    });
    await waitFor(() => {
      expect(within(bar).getByText('First Light')).toBeInTheDocument();
      expect(audio.getSnapshot().state).toBe('playing');
    });

    // Shuffle toggle
    const shuffleBtn = within(bar).getByRole('button', { name: 'Shuffle' });
    expect(shuffleBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(shuffleBtn);
    expect(shuffleBtn).toHaveAttribute('aria-pressed', 'true');

    // Volume mute toggle
    fireEvent.click(within(bar).getByRole('button', { name: 'Mute' }));
    expect(audio.getSnapshot().volume).toBe(0);
    fireEvent.click(within(bar).getByRole('button', { name: 'Unmute' }));
    expect(audio.getSnapshot().volume).toBe(1);
  });

  it('allows inspecting, jumping to, reordering, and removing Tracks in the Queue drawer', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setAlbumDetailResponse('al-1', {
      ...SAMPLE_ALBUM_DETAIL,
      tracks: [TRACK_1, TRACK_2, TRACK_3],
    });
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));
    const bar = await screen.findByTestId('desktop-player-bar');

    fireEvent.click(within(bar).getByRole('button', { name: 'Toggle Queue' }));
    const dialog = await screen.findByRole('dialog', { name: 'Queue' });
    const list = within(dialog).getByRole('list', { name: 'Queue Tracks' });

    const getOrder = () =>
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent ?? '');

    expect(getOrder()[0]).toContain('First Light');
    expect(getOrder()[1]).toContain('Second Wave');
    expect(getOrder()[2]).toContain('Night Harbor');

    // Move Night Harbor up
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Move Night Harbor up' }),
    );
    expect(getOrder()[1]).toContain('Night Harbor');
    expect(getOrder()[2]).toContain('Second Wave');

    // Move Night Harbor down
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Move Night Harbor down' }),
    );
    expect(getOrder()[2]).toContain('Night Harbor');

    // Jump to Night Harbor
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Play Night Harbor from Queue' }),
    );
    await waitFor(() => {
      expect(within(bar).getByText('Night Harbor')).toBeInTheDocument();
    });

    // Remove Second Wave (non-active Track)
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Remove Second Wave from Queue' }),
    );
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(bar).getByText('Night Harbor')).toBeInTheDocument();
  });

  it('opens mobile Now Playing sheet from mini-player with ambient backdrop and Queue access', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setAlbumDetailResponse('al-1', SAMPLE_ALBUM_DETAIL);
    const audio = createFakeAudioPort();

    renderApp(backend, audio, {
      trackActionSlot: (track) => (
        <button type="button" aria-label={`Star ${track.title}`}>
          Star
        </button>
      ),
    });

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));

    const miniPlayer = await screen.findByTestId('mobile-mini-player');
    expect(within(miniPlayer).getByText('First Light')).toBeInTheDocument();

    fireEvent.click(
      within(miniPlayer).getByRole('button', {
        name: 'Open Now Playing: First Light',
      }),
    );

    const sheet = await screen.findByTestId('now-playing-sheet');
    expect(within(sheet).getByTestId('now-playing-ambient-backdrop')).toBeInTheDocument();
    expect(within(sheet).getByTestId('now-playing-scrim')).toBeInTheDocument();
    expect(within(sheet).getByText('FLAC · 24-bit / 96 kHz')).toBeInTheDocument();
    expect(
      within(sheet).getByRole('button', { name: 'Star First Light' }),
    ).toBeInTheDocument();

    // Close Now Playing sheet
    fireEvent.click(
      within(sheet).getByRole('button', { name: 'Close Now Playing' }),
    );
    await waitFor(() => {
      expect(screen.queryByTestId('now-playing-sheet')).not.toBeInTheDocument();
    });
  });

  it('handles desktop keyboard shortcuts instantaneously and ignores keystrokes inside inputs', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setAlbumDetailResponse('al-1', SAMPLE_ALBUM_DETAIL);
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));
    await waitFor(() => expect(audio.getSnapshot().state).toBe('playing'));

    act(() => {
      audio.emit({ positionSeconds: 20, durationSeconds: 200 });
    });

    // Space pauses immediately
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    await waitFor(() => expect(audio.getSnapshot().state).toBe('paused'));

    // Space resumes immediately
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    await waitFor(() => expect(audio.getSnapshot().state).toBe('playing'));

    // ArrowRight seeks +5s, ArrowLeft seeks -5s
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => expect(audio.getSnapshot().positionSeconds).toBe(25));
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    await waitFor(() => expect(audio.getSnapshot().positionSeconds).toBe(20));

    // Ignored when focused inside Search input
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const searchInput = await screen.findByRole('searchbox', {
      name: 'Search Tracks, Albums, and Artists',
    });
    fireEvent.keyDown(searchInput, { key: ' ', code: 'Space' });
    fireEvent.keyDown(searchInput, { key: 'ArrowRight' });
    expect(audio.getSnapshot().state).toBe('playing');
    expect(audio.getSnapshot().positionSeconds).toBe(20);
  });

  it('restores last Queue, active Track, and position on startup without auto-playing', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setSavedPlaybackState({
      queue: [TRACK_1, TRACK_2],
      currentIndex: 1,
      positionSeconds: 73,
      quality: 'transcoded',
      shuffle: true,
      repeat: 'all',
      volume: 0.6,
    });
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    const bar = await screen.findByTestId('desktop-player-bar');
    expect(within(bar).getByText('Second Wave')).toBeInTheDocument();
    expect(within(bar).getByTestId('player-position')).toHaveTextContent('1:13');
    expect(within(bar).getByText('Transcoded')).toBeInTheDocument();
    expect(
      within(bar).getByRole('button', { name: 'Shuffle' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(bar).getByRole('button', { name: 'Repeat all' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(audio.getSnapshot().volume).toBe(0.6);

    // Must NOT auto-blast audio or fetch stream URL on startup
    expect(audio.getSnapshot().state).toBe('idle');
    expect(backend.getCallCounts().getStreamUrl).toBe(0);

    // Clicking Play fetches fresh signed URL and resumes from restored position
    fireEvent.click(within(bar).getByRole('button', { name: 'Play' }));
    await waitFor(() => {
      expect(backend.getLastStreamRequest()).toEqual({
        trackId: 'tr-2',
        quality: 'transcoded',
      });
      expect(audio.getLastLoadOptions()?.startPositionSeconds).toBe(73);
      expect(audio.getSnapshot().state).toBe('playing');
    });
  });

  it('handles AudioPort remote MediaSession commands and stream load errors cleanly', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setAlbumDetailResponse('al-1', SAMPLE_ALBUM_DETAIL);
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));
    await waitFor(() => expect(audio.getSnapshot().state).toBe('playing'));

    act(() => {
      audio.emitEvent({ type: 'remote', command: { type: 'pause' } });
    });
    await waitFor(() => expect(audio.getSnapshot().state).toBe('paused'));

    act(() => {
      audio.emitEvent({ type: 'remote', command: { type: 'next' } });
    });
    await waitFor(() => {
      expect(usePlayerStore.getState().currentIndex).toBe(1);
    });

    // Stream URL failure shows error toast without crashing
    const spy = vi.spyOn(backend, 'getStreamUrl').mockRejectedValueOnce(new Error('Stream failed'));
    act(() => {
      audio.emitEvent({ type: 'remote', command: { type: 'previous' } });
    });
    expect(await screen.findByText('Stream failed')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('wires FavoriteButton into DesktopPlayerBar and NowPlayingSheet by default', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setAlbumDetailResponse('al-1', SAMPLE_ALBUM_DETAIL);
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));

    const bar = await screen.findByTestId('desktop-player-bar');
    fireEvent.click(
      within(bar).getByRole('button', { name: 'Add First Light to Favorites' }),
    );
    expect(
      await within(bar).findByRole('button', {
        name: 'Remove First Light from Favorites',
      }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Open mobile Now Playing sheet and verify it reflects the same starred state and can unstar
    const miniPlayer = await screen.findByTestId('mobile-mini-player');
    fireEvent.click(
      within(miniPlayer).getByRole('button', {
        name: 'Open Now Playing: First Light',
      }),
    );
    const sheet = await screen.findByTestId('now-playing-sheet');
    fireEvent.click(
      within(sheet).getByRole('button', {
        name: 'Remove First Light from Favorites',
      }),
    );
    expect(
      await within(bar).findByRole('button', {
        name: 'Add First Light to Favorites',
      }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(backend.getCallCounts().setFavorite).toBe(2);
  });

  it('displays synced lyrics, highlights active line, seeks on click, and shows empty state', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setAlbumDetailResponse('al-1', SAMPLE_ALBUM_DETAIL);
    backend.setTrackLyricsResponse('tr-1', {
      synced: true,
      lines: [
        { startMs: 0, value: 'Opening line' },
        { startMs: 12000, value: 'Second line' },
      ],
    });
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));

    const bar = await screen.findByTestId('desktop-player-bar');
    fireEvent.click(within(bar).getByRole('button', { name: 'Toggle Lyrics' }));

    const panel = await screen.findByTestId('lyrics-panel');
    expect(within(panel).getByRole('button', { name: 'Opening line' })).toHaveAttribute(
      'aria-current',
      'true',
    );

    fireEvent.click(within(panel).getByRole('button', { name: 'Second line' }));
    await waitFor(() => {
      expect(audio.getSnapshot().positionSeconds).toBe(12);
    });
    await waitFor(() => {
      expect(
        within(panel).getByRole('button', { name: 'Second line' }),
      ).toHaveAttribute('aria-current', 'true');
    });

    // Empty lyrics state on track 2
    fireEvent.click(screen.getByRole('button', { name: 'Close Lyrics' }));
    fireEvent.click(within(bar).getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(within(bar).getByText('Second Wave')).toBeInTheDocument();
    });
    fireEvent.click(within(bar).getByRole('button', { name: 'Toggle Lyrics' }));
    expect(await screen.findByText('No lyrics available')).toBeInTheDocument();
  });

  it('returns to the exact previously played Track when pressing Previous in Shuffle mode', async () => {
    const playlistDetail: PlaylistDetail = {
      playlist: { id: 'pl-shuf', name: 'Shuffle Mix', trackCount: 3, duration: 980 },
      tracks: [TRACK_1, TRACK_2, TRACK_3],
    };
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setCachedLibrary({
      ...SAMPLE_LIBRARY,
      playlists: [playlistDetail.playlist],
    });
    backend.setRefreshLibraryResponse({
      ...SAMPLE_LIBRARY,
      playlists: [playlistDetail.playlist],
    });
    backend.setPlaylistDetailResponse('pl-shuf', playlistDetail);
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    fireEvent.click(await screen.findByRole('button', { name: 'Shuffle Mix' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Playlist' }));

    const bar = await screen.findByTestId('desktop-player-bar');
    fireEvent.click(within(bar).getByRole('button', { name: 'Shuffle' }));

    const activeTitle = () => {
      const s = usePlayerStore.getState();
      return s.currentIndex !== null ? s.queue[s.currentIndex]?.title : null;
    };

    const first = activeTitle();
    expect(first).toBe('First Light');

    fireEvent.click(within(bar).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(activeTitle()).not.toBe(first));
    const second = activeTitle();

    fireEvent.click(within(bar).getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(activeTitle()).not.toBe(second));

    // Keep position <= 3s so Previous navigates back instead of restarting.
    act(() => {
      usePlayerStore.getState().syncFromAudio({ positionSeconds: 1 });
    });
    fireEvent.click(within(bar).getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(activeTitle()).toBe(second));

    act(() => {
      usePlayerStore.getState().syncFromAudio({ positionSeconds: 1 });
    });
    fireEvent.click(within(bar).getByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(activeTitle()).toBe(first));
  });

  it('exposes Shuffle and Repeat controls in the Playlist detail header', async () => {
    const playlistDetail: PlaylistDetail = {
      playlist: { id: 'pl-hdr', name: 'Chilling', trackCount: 3, duration: 980 },
      tracks: [TRACK_1, TRACK_2, TRACK_3],
    };
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setCachedLibrary({
      ...SAMPLE_LIBRARY,
      playlists: [playlistDetail.playlist],
    });
    backend.setRefreshLibraryResponse({
      ...SAMPLE_LIBRARY,
      playlists: [playlistDetail.playlist],
    });
    backend.setPlaylistDetailResponse('pl-hdr', playlistDetail);
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    fireEvent.click(await screen.findByRole('button', { name: 'Chilling' }));
    const shuffleBtn = await screen.findByRole('button', {
      name: 'Shuffle Playlist',
    });
    const repeatBtn = screen.getByRole('button', { name: 'Repeat off' });

    fireEvent.click(shuffleBtn);
    await waitFor(() => {
      expect(usePlayerStore.getState().shuffle).toBe(true);
      expect(audio.getSnapshot().state).toBe('playing');
    });

    fireEvent.click(repeatBtn);
    const main = screen.getByRole('main');
    expect(usePlayerStore.getState().repeat).toBe('all');
    expect(
      within(main).getByRole('button', { name: 'Repeat all' }),
    ).toBeInTheDocument();

    fireEvent.click(within(main).getByRole('button', { name: 'Repeat all' }));
    expect(usePlayerStore.getState().repeat).toBe('one');
    expect(
      within(main).getByRole('button', { name: 'Repeat one' }),
    ).toBeInTheDocument();
  });

  it('supports Play Next, Add to Queue, and End of Track Sleep Timer', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setAlbumDetailResponse('al-1', SAMPLE_ALBUM_DETAIL);
    backend.setPlaylistDetailResponse('pl-1', SAMPLE_PLAYLIST_DETAIL);
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    // Start playing Album (queue: [TRACK_1, TRACK_2], active: TRACK_1)
    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));
    await waitFor(() => {
      expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual([
        'tr-1',
        'tr-2',
      ]);
    });

    // Navigate to Playlist and enqueue TRACK_3 as Play Next
    fireEvent.click(await screen.findByRole('button', { name: 'Late Night' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Add Night Harbor to Playlist',
      }),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Play Next' }));
    await waitFor(() => {
      expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual([
        'tr-1',
        'tr-3',
        'tr-2',
      ]);
    });

    // Add TRACK_1 to end of Queue via overflow menu
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for First Light' }),
    );
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Add to Queue' }),
    );
    await waitFor(() => {
      expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual([
        'tr-1',
        'tr-3',
        'tr-2',
        'tr-1',
      ]);
    });

    // Activate End of Track Sleep Timer and emit ended -> pauses without advancing
    fireEvent.click(screen.getByRole('button', { name: 'Sleep timer' }));
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'End of Track' }),
    );
    expect(usePlayerStore.getState().sleepTimerMode).toBe('end-of-track');

    act(() => {
      audio.emitEvent({ type: 'ended' });
    });

    await waitFor(() => {
      expect(usePlayerStore.getState().sleepTimerMode).toBe('off');
      expect(usePlayerStore.getState().currentIndex).toBe(0);
      expect(audio.getSnapshot().state).toBe('paused');
    });
  });

  it('wires desktop navigator.mediaSession action handlers', async () => {
    const handlers = new Map<string, MediaSessionActionHandler | null>();
    const fakeMediaSession = {
      metadata: null as MediaMetadata | null,
      playbackState: 'none' as MediaSessionPlaybackState,
      setActionHandler: vi.fn(
        (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
          handlers.set(action, handler);
        },
      ),
      setPositionState: vi.fn(),
    };
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaSession',
    );
    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      value: fakeMediaSession,
    });

    try {
      const backend = createFakeBackendBridge(CONNECTED_STATUS);
      backend.setCachedHome(SAMPLE_HOME);
      backend.setRefreshHomeResponse(SAMPLE_HOME);
      backend.setAlbumDetailResponse('al-1', SAMPLE_ALBUM_DETAIL);
      const audio = createFakeAudioPort();

      renderApp(backend, audio);
      fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));

      await waitFor(() => {
        expect(audio.getSnapshot().state).toBe('playing');
        expect(fakeMediaSession.playbackState).toBe('playing');
      });

      act(() => {
        handlers.get('nexttrack')?.({ action: 'nexttrack' });
      });
      await waitFor(() => {
        expect(usePlayerStore.getState().currentIndex).toBe(1);
      });

      act(() => {
        handlers.get('pause')?.({ action: 'pause' });
      });
      await waitFor(() => {
        expect(audio.getSnapshot().state).toBe('paused');
      });
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(navigator, 'mediaSession', originalDescriptor);
      } else {
        delete (navigator as unknown as Record<string, unknown>).mediaSession;
      }
    }
  });

  it('shuffles the real Queue order, honors Play Next while shuffled, and restores original order when turning Shuffle off', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(SAMPLE_HOME);
    backend.setRefreshHomeResponse(SAMPLE_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setAlbumDetailResponse('al-1', {
      ...SAMPLE_ALBUM_DETAIL,
      tracks: [TRACK_1, TRACK_2, TRACK_3],
    });
    const audio = createFakeAudioPort();

    renderApp(backend, audio);

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Play Album' }));
    const bar = await screen.findByTestId('desktop-player-bar');
    await waitFor(() => {
      expect(usePlayerStore.getState().queue.map((t) => t.id)).toEqual([
        'tr-1',
        'tr-2',
        'tr-3',
      ]);
    });

    // Enable Shuffle -> active track moves to index 0 and all tracks remain in queue
    fireEvent.click(within(bar).getByRole('button', { name: 'Shuffle' }));
    await waitFor(() => {
      const state = usePlayerStore.getState();
      expect(state.shuffle).toBe(true);
      expect(state.currentIndex).toBe(0);
      expect(state.queue[0]?.id).toBe('tr-1');
      expect(state.queue.map((t) => t.id).sort()).toEqual(['tr-1', 'tr-2', 'tr-3']);
    });

    // Play Next while shuffled -> inserts right at index 1 and Next plays that exact track
    const extraTrack: Track = {
      id: 'tr-extra',
      title: 'Bonus Track',
      artist: 'Neon Pulse',
      album: 'Extras',
      duration: 180,
    };
    act(() => {
      usePlayerStore.getState().playNext([extraTrack]);
    });
    expect(usePlayerStore.getState().queue[1]?.id).toBe('tr-extra');

    fireEvent.click(within(bar).getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(within(bar).getByText('Bonus Track')).toBeInTheDocument();
      expect(usePlayerStore.getState().currentIndex).toBe(1);
    });

    // Turn Shuffle off -> restores unshuffled order with active track preserved
    fireEvent.click(within(bar).getByRole('button', { name: 'Shuffle' }));
    await waitFor(() => {
      const state = usePlayerStore.getState();
      expect(state.shuffle).toBe(false);
      expect(state.originalQueue).toBeNull();
      expect(state.queue.map((t) => t.id)).toEqual([
        'tr-1',
        'tr-extra',
        'tr-2',
        'tr-3',
      ]);
      expect(state.currentIndex).toBe(1);
    });
  });
});
