import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { VirtuosoMockContext } from 'react-virtuoso';
import { App } from './App';
import { formatAudioQuality, formatTime } from './lib/format';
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
  SearchResults,
  Track,
} from './lib/ports';
import { AppProviders } from './providers/AppProviders';
import { useAudioPort } from './providers/usePorts';
import { INITIAL_APP_STATE, useAppStore } from './store/useAppStore';
import { INITIAL_PLAYER_STATE, usePlayerStore } from './store/usePlayerStore';

const CONNECTED_STATUS = {
  connected: true,
  configured: true,
  url: 'https://music.example.local',
  username: 'alice',
};

const CACHED_HOME: HomeData = {
  recentlyPlayed: [
    {
      id: 'al-r1',
      name: 'Midnight Echo',
      artist: 'Synth Club',
      coverArtUrl: 'https://music.example.local/rest/getCoverArt?id=al-r1',
    },
  ],
  recentlyAdded: [
    {
      id: 'al-n1',
      name: 'Dawn Signals',
      artist: 'Polar Waves',
    },
  ],
  syncedAt: 100,
};

const FRESH_HOME: HomeData = {
  recentlyPlayed: [
    {
      id: 'al-r2',
      name: 'Neon Horizon',
      artist: 'Night Driver',
    },
  ],
  recentlyAdded: [
    {
      id: 'al-n2',
      name: 'Glass Harbor',
      artist: 'Tideworks',
    },
  ],
  syncedAt: 200,
};

const SAMPLE_LIBRARY: LibraryData = {
  albums: [
    {
      id: 'al-1',
      name: 'Alpha Album',
      artist: 'Artist One',
      year: 2024,
      trackCount: 10,
    },
  ],
  artists: [{ id: 'ar-1', name: 'Artist One', albumCount: 3 }],
  playlists: [{ id: 'pl-1', name: 'Late Night', trackCount: 12 }],
  favorites: {
    albums: [{ id: 'al-fav', name: 'Fav Album', artist: 'Star Artist' }],
    artists: [{ id: 'ar-fav', name: 'Star Artist' }],
    tracks: [
      {
        id: 'tr-fav',
        title: 'Star Track',
        artist: 'Star Artist',
        album: 'Fav Album',
        duration: 215,
      },
    ],
  },
  syncedAt: 100,
};

function renderWithVirtuoso(ui: React.ReactElement) {
  return render(
    <VirtuosoMockContext.Provider
      value={{ viewportHeight: 800, itemHeight: 72 }}
    >
      {ui}
    </VirtuosoMockContext.Provider>,
  );
}

describe('Server setup and connection status', () => {
  beforeEach(() => {
    useAppStore.setState({ ...INITIAL_APP_STATE });
  });

  it('auto-reconnects on startup and shows green Connected indicator in the shell', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText(/music\.example\.local/)).toBeInTheDocument();
    expect(screen.getByText(/alice/)).toBeInTheDocument();
    expect(backend.getCallCounts().getStatus).toBe(1);
    expect(screen.getByTestId('server-status-dot')).toHaveClass(
      'bg-status-connected',
    );
  });

  it('shows setup screen when unconfigured, surfaces test error, and saves on success', async () => {
    const backend = createFakeBackendBridge({
      connected: false,
      configured: false,
      error: 'Server not configured',
    });
    backend.setTestResponse({
      connected: false,
      configured: false,
      error: 'Invalid username or password',
    });

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    const urlInput = await screen.findByLabelText('Server URL');
    const usernameInput = screen.getByLabelText('Username');
    const passwordInput = screen.getByLabelText('Password');

    fireEvent.change(urlInput, {
      target: { value: 'https://music.example.com' },
    });
    fireEvent.change(usernameInput, { target: { value: 'alice' } });
    fireEvent.change(passwordInput, { target: { value: 'wrong-pass' } });

    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid username or password',
    );
    expect(backend.getCallCounts().testConnection).toBe(1);
    expect(backend.getCallCounts().saveConfig).toBe(0);

    fireEvent.change(passwordInput, { target: { value: 'correct-pass' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    backend.setTestResponse(null);
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Connection succeeded',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText(/music\.example\.com/)).toBeInTheDocument();
    expect(screen.getByTestId('server-status-dot')).toHaveClass(
      'bg-status-connected',
    );
    expect(backend.getCallCounts().saveConfig).toBe(1);
    expect(backend.getLastCredentials()).toEqual({
      url: 'https://music.example.com',
      username: 'alice',
      password: 'correct-pass',
    });
  });

  it('validates empty fields locally before calling backend', async () => {
    const backend = createFakeBackendBridge({
      connected: false,
      configured: false,
      error: 'Server not configured',
    });

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    const submitButton = await screen.findByRole('button', {
      name: 'Save & Connect',
    });
    fireEvent.click(submitButton);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Server URL is required',
    );
    expect(backend.getCallCounts().saveConfig).toBe(0);
  });

  it('shows error state with Retry and Edit credentials when saved Server is unreachable', async () => {
    const backend = createFakeBackendBridge({
      connected: false,
      configured: true,
      url: 'https://music.example.local',
      username: 'alice',
      error: 'Could not reach Server',
    });

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Could not reach Server')).toBeInTheDocument();
    expect(screen.getByTestId('server-status-dot')).toHaveClass(
      'bg-status-error',
    );

    backend.setServerStatus(CONNECTED_STATUS);
    fireEvent.click(screen.getByRole('button', { name: 'Check Server' }));

    await waitFor(() => {
      expect(screen.getByText('Connected')).toBeInTheDocument();
    });
    expect(backend.getCallCounts().getStatus).toBe(2);

    fireEvent.click(screen.getByRole('button', { name: 'Edit credentials' }));
    expect(screen.getByLabelText('Server URL')).toHaveValue(
      'https://music.example.local',
    );
    expect(screen.getByLabelText('Username')).toHaveValue('alice');
    expect(screen.getByLabelText('Password')).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Connected')).toBeInTheDocument();
  });

  it('clears saved credentials when disconnecting from Edit view', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit credentials' }));
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => {
      expect(backend.getCallCounts().clearConfig).toBe(1);
      expect(screen.getByLabelText('Server URL')).toHaveValue('');
    });
  });
});

describe('Home, Library, and responsive navigation shell', () => {
  beforeEach(() => {
    useAppStore.setState({ ...INITIAL_APP_STATE });
  });

  it('renders cached Home immediately while refreshing in the background and omits quality badges', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);

    let resolveRefresh!: (data: HomeData) => void;
    backend.refreshHome = () =>
      new Promise<HomeData>((resolve) => {
        resolveRefresh = resolve;
      });

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Recently Played')).toBeInTheDocument();
    expect(screen.getByText('Recently Added Albums')).toBeInTheDocument();
    expect(screen.getByText('Midnight Echo')).toBeInTheDocument();
    expect(screen.getByText('Dawn Signals')).toBeInTheDocument();
    expect(screen.getByText('Syncing…')).toBeInTheDocument();
    // Sidebar shows synced Playlists
    expect(screen.getByRole('button', { name: 'Late Night' })).toBeInTheDocument();
    // No FLAC / bitrate badge clutter on Home cards
    expect(screen.queryByText(/FLAC|kbps|kHz/i)).not.toBeInTheDocument();

    act(() => {
      resolveRefresh(FRESH_HOME);
    });

    expect(await screen.findByText('Neon Horizon')).toBeInTheDocument();
    expect(screen.getByText('Glass Harbor')).toBeInTheDocument();
  });

  it('keeps cached Home visible with inline error notice when background refresh fails', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(new Error('Server timed out'));

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Midnight Echo')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Server timed out',
    );
    expect(screen.getByText('Midnight Echo')).toBeInTheDocument();

    backend.setRefreshHomeResponse(FRESH_HOME);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Neon Horizon')).toBeInTheDocument();
  });

  it('renders clear empty and error states on Home when no cache exists', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setRefreshHomeResponse(new Error('Network down'));

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Unable to load Home')).toBeInTheDocument();
    expect(screen.getByText('Network down')).toBeInTheDocument();

    backend.setRefreshHomeResponse({ recentlyPlayed: [], recentlyAdded: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('No Albums yet')).toBeInTheDocument();
  });

  it('switches Library filter tabs across Albums, Artists, Playlists, and Favorites with Virtuoso', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    const desktopNav = await screen.findByRole('navigation', {
      name: 'Primary navigation',
    });
    fireEvent.click(within(desktopNav).getByRole('button', { name: 'Library' }));

    expect(await screen.findByText('Alpha Album')).toBeInTheDocument();
    expect(screen.getByText('10 Tracks')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Artists' }));
    expect(await screen.findByText('Artist One')).toBeInTheDocument();
    expect(screen.getByText('3 Albums')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Playlists' }));
    expect(await screen.findByText('12 Tracks')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Favorites' }));
    expect(await screen.findByText('Fav Album')).toBeInTheDocument();
    expect(screen.getByText('Star Track')).toBeInTheDocument();
    expect(screen.getByText('3:35')).toBeInTheDocument();
  });

  it('supports desktop history Back/Forward, Ctrl+K Search, Album detail navigation, and mobile 4-tab nav', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setAlbumDetailResponse('al-r1', SAMPLE_ALBUM_DETAIL);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Midnight Echo')).toBeInTheDocument();

    const mobileNav = screen.getByRole('navigation', {
      name: 'Mobile navigation',
    });
    expect(
      within(mobileNav)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Home', 'Search', 'Library', 'Recap']);

    // Open Album detail
    fireEvent.click(screen.getByRole('button', { name: /Midnight Echo/ }));
    expect(await screen.findByText('First Light')).toBeInTheDocument();

    // Back & Forward history
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Recently Played')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(await screen.findByText('First Light')).toBeInTheDocument();

    // Zero-latency Ctrl+K opens Search and focuses input immediately
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(
      await screen.findByRole('searchbox', {
        name: 'Search Tracks, Albums, and Artists',
      }),
    ).toHaveFocus();
  });
});

describe('Search (Ctrl+K)', () => {
  const SAMPLE_RESULTS: SearchResults = {
    tracks: [
      {
        id: 'tr-s1',
        title: 'Roygbiv',
        artist: 'Boards of Canada',
        album: 'Music Has the Right to Children',
        albumId: 'al-s1',
        artistId: 'ar-s1',
        duration: 151,
      },
    ],
    albums: [
      {
        id: 'al-s1',
        name: 'Music Has the Right to Children',
        artist: 'Boards of Canada',
        artistId: 'ar-s1',
        year: 1998,
      },
    ],
    artists: [
      {
        id: 'ar-s1',
        name: 'Boards of Canada',
        albumCount: 4,
      },
    ],
  };

  beforeEach(() => {
    useAppStore.setState({ ...INITIAL_APP_STATE });
    usePlayerStore.setState({ ...INITIAL_PLAYER_STATE });
  });

  it('activates Search instantaneously via Ctrl+K and Cmd+K and focuses the input even when already on Search', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByRole('searchbox', {
      name: 'Search Tracks, Albums, and Artists',
    });
    expect(input).toHaveFocus();

    // Blur and re-trigger with Cmd+K while already on Search
    input.blur();
    expect(input).not.toHaveFocus();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(input).toHaveFocus();
  });

  it('debounces queries, skips blank queries, renders grouped results without quality badges, and handles navigation and Track selection', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setSearchResponse(SAMPLE_RESULTS);
    backend.setAlbumDetailResponse('al-s1', {
      album: SAMPLE_RESULTS.albums[0],
      tracks: SAMPLE_RESULTS.tracks,
    });
    backend.setArtistDetailResponse('ar-s1', {
      artist: SAMPLE_RESULTS.artists[0],
      albums: SAMPLE_RESULTS.albums,
      topTracks: SAMPLE_RESULTS.tracks,
    });
    const onPlayTrack = vi.fn();

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App onPlayTrack={onPlayTrack} />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByRole('searchbox', {
      name: 'Search Tracks, Albums, and Artists',
    });

    // Blank/whitespace query never calls backend
    fireEvent.change(input, { target: { value: '   ' } });
    await new Promise((r) => setTimeout(r, 320));
    expect(backend.getCallCounts().searchLibrary).toBe(0);
    expect(screen.getByText('Search your library')).toBeInTheDocument();

    // Rapid typing triggers only one debounced call for the latest value
    fireEvent.change(input, { target: { value: 'bo' } });
    fireEvent.change(input, { target: { value: 'boards' } });
    expect(backend.getCallCounts().searchLibrary).toBe(0);

    expect(
      await screen.findByRole('heading', { name: 'Tracks' }),
    ).toBeInTheDocument();
    expect(backend.getCallCounts().searchLibrary).toBe(1);
    expect(backend.getLastSearchQuery()).toBe('boards');

    const tracksSection = screen.getByRole('region', { name: 'Tracks' });
    const albumsSection = screen.getByRole('region', { name: 'Albums' });
    const artistsSection = screen.getByRole('region', { name: 'Artists' });

    expect(within(tracksSection).getByText('Roygbiv')).toBeInTheDocument();
    expect(within(tracksSection).getByText('2:31')).toBeInTheDocument();
    expect(
      within(albumsSection).getByText('Music Has the Right to Children'),
    ).toBeInTheDocument();
    expect(
      within(artistsSection).getByText('Boards of Canada'),
    ).toBeInTheDocument();
    expect(within(artistsSection).getByText('4 Albums')).toBeInTheDocument();

    // No audio quality badges cluttering search results
    expect(screen.queryByText(/FLAC|kbps|kHz/i)).not.toBeInTheDocument();

    // Clicking a Track highlights it and calls onPlayTrack
    const trackBtn = within(tracksSection).getByRole('button', {
      name: /Roygbiv/,
    });
    fireEvent.click(trackBtn);
    expect(trackBtn).toHaveAttribute('aria-pressed', 'true');
    expect(onPlayTrack).toHaveBeenCalledWith(SAMPLE_RESULTS.tracks[0]);

    // Clicking an Album navigates to its detail view
    fireEvent.click(
      within(albumsSection).getByRole('button', {
        name: /Music Has the Right to Children/,
      }),
    );
    expect(
      await screen.findByRole('heading', {
        name: 'Music Has the Right to Children',
      }),
    ).toBeInTheDocument();

    // Go back preserves Search and clicking an Artist navigates to its detail view
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    const artistsAfterBack = await screen.findByRole('region', {
      name: 'Artists',
    });
    fireEvent.click(
      within(artistsAfterBack).getByRole('button', {
        name: /Boards of Canada/,
      }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Boards of Canada' }),
    ).toBeInTheDocument();
  });

  it('ignores stale out-of-order search responses', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    const resolvers = new Map<string, (data: SearchResults) => void>();
    backend.searchLibrary = (query: string) =>
      new Promise<SearchResults>((resolve) => {
        resolvers.set(query, resolve);
      });

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByRole('searchbox', {
      name: 'Search Tracks, Albums, and Artists',
    });

    fireEvent.change(input, { target: { value: 'first' } });
    await waitFor(() => expect(resolvers.has('first')).toBe(true));

    fireEvent.change(input, { target: { value: 'second' } });
    await waitFor(() => expect(resolvers.has('second')).toBe(true));

    // Resolve newer query first, then stale older query
    act(() => {
      resolvers.get('second')!({
        tracks: [
          {
            id: 'tr-new',
            title: 'Fresh Result',
            artist: 'New Artist',
            album: 'New Album',
          },
        ],
        albums: [],
        artists: [],
      });
    });
    expect(await screen.findByText('Fresh Result')).toBeInTheDocument();

    act(() => {
      resolvers.get('first')!({
        tracks: [
          {
            id: 'tr-old',
            title: 'Stale Result',
            artist: 'Old Artist',
            album: 'Old Album',
          },
        ],
        albums: [],
        artists: [],
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Fresh Result')).toBeInTheDocument();
      expect(screen.queryByText('Stale Result')).not.toBeInTheDocument();
    });
  });

  it('shows empty and error states with Retry on Search', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setSearchResponse({ tracks: [], albums: [], artists: [] });

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByRole('searchbox', {
      name: 'Search Tracks, Albums, and Artists',
    });

    fireEvent.change(input, { target: { value: 'nonexistent' } });
    expect(
      await screen.findByText(/No results for/i),
    ).toBeInTheDocument();

    backend.setSearchResponse(new Error('Server timed out'));
    fireEvent.change(input, { target: { value: 'retryme' } });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Server timed out',
    );

    backend.setSearchResponse(SAMPLE_RESULTS);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Roygbiv')).toBeInTheDocument();
  });
});

const SAMPLE_ALBUM_DETAIL: AlbumDetail = {
  album: {
    id: 'al-r1',
    name: 'Midnight Echo',
    artist: 'Synth Club',
    artistId: 'ar-1',
    coverArtUrl: 'https://music.example.local/rest/getCoverArt?id=al-r1',
    year: 2024,
    genre: 'Electronic',
    trackCount: 2,
    duration: 415,
  },
  tracks: [
    {
      id: 'tr-1',
      title: 'First Light',
      artist: 'Synth Club',
      album: 'Midnight Echo',
      albumId: 'al-r1',
      artistId: 'ar-1',
      trackNumber: 1,
      duration: 200,
      suffix: 'flac',
      bitRate: 940,
      bitDepth: 24,
      samplingRate: 96000,
    },
    {
      id: 'tr-2',
      title: 'Second Wave',
      artist: 'Synth Club',
      album: 'Midnight Echo',
      albumId: 'al-r1',
      artistId: 'ar-1',
      trackNumber: 2,
      duration: 215,
      suffix: 'flac',
      bitRate: 980,
      bitDepth: 24,
      samplingRate: 96000,
    },
  ],
};

const SAMPLE_ARTIST_DETAIL: ArtistDetail = {
  artist: {
    id: 'ar-1',
    name: 'Synth Club',
    albumCount: 1,
    coverArtUrl: 'https://music.example.local/rest/getCoverArt?id=ar-1',
  },
  albums: [
    {
      id: 'al-r1',
      name: 'Midnight Echo',
      artist: 'Synth Club',
      artistId: 'ar-1',
      year: 2024,
      coverArtUrl: 'https://music.example.local/rest/getCoverArt?id=al-r1',
    },
  ],
  topTracks: [
    {
      id: 'tr-1',
      title: 'First Light',
      artist: 'Synth Club',
      album: 'Midnight Echo',
      albumId: 'al-r1',
      duration: 200,
      suffix: 'flac',
      bitDepth: 24,
      samplingRate: 96000,
    },
  ],
};

const SAMPLE_PLAYLIST_DETAIL: PlaylistDetail = {
  playlist: {
    id: 'pl-1',
    name: 'Late Night',
    comment: 'Ambient drive',
    trackCount: 2,
    duration: 430,
  },
  tracks: [
    {
      id: 'tr-10',
      title: 'City Rain',
      artist: 'Synth Club',
      album: 'Midnight Echo',
      albumId: 'al-r1',
      duration: 230,
      suffix: 'opus',
      bitRate: 192,
    },
    {
      id: 'tr-11',
      title: 'Night Harbor',
      artist: 'Polar Waves',
      album: 'Dawn Signals',
      albumId: 'al-n1',
      duration: 200,
    },
  ],
};

describe('Detail views (Album, Artist, Playlist)', () => {
  beforeEach(() => {
    useAppStore.setState({ ...INITIAL_APP_STATE });
  });

  it('renders Album detail with ambient scrim, header-only audio badge, tabular durations, and Artist link', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.setAlbumDetailResponse('al-r1', SAMPLE_ALBUM_DETAIL);
    backend.setArtistDetailResponse('ar-1', SAMPLE_ARTIST_DETAIL);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));

    expect(
      await screen.findByRole('heading', { name: 'Midnight Echo' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('album-ambient-backdrop')).toBeInTheDocument();
    expect(screen.getByTestId('album-scrim')).toBeInTheDocument();

    // Release metadata
    expect(screen.getByText(/2024/)).toBeInTheDocument();
    expect(screen.getByText(/Electronic/)).toBeInTheDocument();
    expect(screen.getByText(/2 Tracks/)).toBeInTheDocument();

    // Audio quality badge appears ONLY in header, never repeated on track rows
    const header = screen.getByTestId('album-detail-header');
    expect(within(header).getByText('FLAC · 24-bit / 96 kHz')).toBeInTheDocument();
    expect(screen.getAllByText(/FLAC|kHz|kbps/i)).toHaveLength(1);

    // Ordered Tracks with tabular-nums durations
    const trackList = screen.getByRole('list', { name: 'Album Tracks' });
    const rows = within(trackList).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('First Light')).toBeInTheDocument();
    expect(within(rows[0]).getByText('3:20')).toHaveClass('tabular-nums');
    expect(within(rows[1]).getByText('Second Wave')).toBeInTheDocument();
    expect(within(rows[1]).getByText('3:35')).toHaveClass('tabular-nums');

    // Primary Play button present
    expect(
      screen.getByRole('button', { name: 'Play Album' }),
    ).toBeEnabled();

    // Navigate from Album header to Artist detail
    fireEvent.click(within(header).getByRole('button', { name: 'Synth Club' }));
    expect(
      await screen.findByRole('heading', { name: 'Synth Club' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Top Tracks')).toBeInTheDocument();
    expect(screen.getByText('Albums')).toBeInTheDocument();
    expect(screen.queryByText(/FLAC|kHz|kbps/i)).not.toBeInTheDocument();
    expect(backend.getCallCounts().getAlbumDetail).toBe(1);
    expect(backend.getCallCounts().getArtistDetail).toBe(1);

    // Mobile back button navigates back to Album detail
    fireEvent.click(screen.getByRole('button', { name: 'Back to previous view' }));
    expect(
      await screen.findByRole('heading', { name: 'Midnight Echo' }),
    ).toBeInTheDocument();
  });

  it('shows error with Retry and empty Track state on Album detail', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.setAlbumDetailResponse('al-r1', new Error('Album request failed'));

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Album request failed',
    );

    backend.setAlbumDetailResponse('al-r1', {
      album: { ...SAMPLE_ALBUM_DETAIL.album, trackCount: 0 },
      tracks: [],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(
      await screen.findByText('No Tracks in this Album.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Play Album' }),
    ).toBeDisabled();
  });

  it('renders Playlist detail ordered Tracks and empty state when Playlist has no Tracks', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setPlaylistDetailResponse('pl-1', SAMPLE_PLAYLIST_DETAIL);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Late Night' }));
    expect(
      await screen.findByRole('heading', { name: 'Late Night' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Ambient drive')).toBeInTheDocument();
    expect(screen.getByText(/2 Tracks/)).toBeInTheDocument();

    const list = screen.getByRole('list', { name: 'Playlist Tracks' });
    const rows = within(list).getAllByRole('listitem');
    expect(within(rows[0]).getByText('City Rain')).toBeInTheDocument();
    expect(within(rows[0]).getByText('3:50')).toHaveClass('tabular-nums');
    expect(within(rows[1]).getByText('Night Harbor')).toBeInTheDocument();
    expect(screen.queryByText(/OPUS|kbps|FLAC/i)).not.toBeInTheDocument();

    // Retry into empty Playlist state
    backend.setPlaylistDetailResponse('pl-1', {
      playlist: { ...SAMPLE_PLAYLIST_DETAIL.playlist, trackCount: 0 },
      tracks: [],
    });
    // Navigate away and back to re-fetch
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Late Night' }));
    expect(
      await screen.findByText('This Playlist is empty.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Play Playlist' }),
    ).toBeDisabled();
  });

  it('formats audio quality labels consistently', () => {
    expect(
      formatAudioQuality({
        id: '1',
        title: 'T',
        artist: 'A',
        album: 'B',
        suffix: 'flac',
        bitDepth: 16,
        samplingRate: 44100,
      }),
    ).toBe('FLAC · 16-bit / 44.1 kHz');
    expect(
      formatAudioQuality({
        id: '2',
        title: 'T',
        artist: 'A',
        album: 'B',
        suffix: 'opus',
        bitRate: 192,
      }),
    ).toBe('OPUS · 192 kbps');
    expect(
      formatAudioQuality({
        id: '3',
        title: 'T',
        artist: 'A',
        album: 'B',
        suffix: 'mp3',
      }),
    ).toBe('MP3');
    expect(formatAudioQuality(undefined)).toBeNull();
  });
});

describe('Favorites and Playlists sync', () => {
  beforeEach(() => {
    useAppStore.setState({ ...INITIAL_APP_STATE });
    usePlayerStore.setState({ ...INITIAL_PLAYER_STATE });
  });

  it('optimistically toggles Favorites on Album, Artist, and Track and reflects in Library → Favorites', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    const libraryForFavTest: LibraryData = {
      ...SAMPLE_LIBRARY,
      artists: [{ id: 'ar-other', name: 'Other Artist', albumCount: 1 }],
    };
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.setCachedLibrary(libraryForFavTest);
    backend.setRefreshLibraryResponse(libraryForFavTest);
    backend.setAlbumDetailResponse('al-r1', SAMPLE_ALBUM_DETAIL);
    backend.setArtistDetailResponse('ar-1', SAMPLE_ARTIST_DETAIL);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    // Open Album detail
    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    expect(
      await screen.findByRole('heading', { name: 'Midnight Echo' }),
    ).toBeInTheDocument();

    // Star Album
    const albumFav = screen.getByRole('button', {
      name: 'Add Midnight Echo to Favorites',
    });
    expect(albumFav).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(albumFav);
    const albumUnfav = await screen.findByRole('button', {
      name: 'Remove Midnight Echo from Favorites',
    });
    expect(albumUnfav).toHaveAttribute('aria-pressed', 'true');
    expect(albumUnfav).toHaveClass('text-accent');

    // Star Track inside Album TrackList
    const trackFav = screen.getByRole('button', {
      name: 'Add First Light to Favorites',
    });
    fireEvent.click(trackFav);
    expect(
      await screen.findByRole('button', {
        name: 'Remove First Light from Favorites',
      }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Navigate to Artist detail and star Artist
    const header = screen.getByTestId('album-detail-header');
    fireEvent.click(within(header).getByRole('button', { name: 'Synth Club' }));
    expect(
      await screen.findByRole('heading', { name: 'Synth Club' }),
    ).toBeInTheDocument();
    const artistFav = screen.getByRole('button', {
      name: 'Add Synth Club to Favorites',
    });
    fireEvent.click(artistFav);
    expect(
      await screen.findByRole('button', {
        name: 'Remove Synth Club from Favorites',
      }),
    ).toHaveAttribute('aria-pressed', 'true');

    expect(backend.getCallCounts().setFavorite).toBe(3);

    // Verify all 3 appear in Library → Favorites
    const desktopNav = screen.getByRole('navigation', {
      name: 'Primary navigation',
    });
    fireEvent.click(within(desktopNav).getByRole('button', { name: 'Library' }));
    fireEvent.click(await screen.findByRole('tab', { name: 'Favorites' }));

    expect(await screen.findByText('Midnight Echo')).toBeInTheDocument();
    expect(screen.getByText('First Light')).toBeInTheDocument();
    expect(screen.getByText('Synth Club')).toBeInTheDocument();

    // Clicking a favorited Track row plays it immediately as a Stream
    fireEvent.click(screen.getByRole('button', { name: 'Play First Light' }));
    await waitFor(() => {
      expect(backend.getLastStreamRequest()?.trackId).toBe('tr-1');
    });

    // Unstar Track does not trigger a second Stream play
    const main = screen.getByRole('main');
    const streamCallsBeforeUnstar = backend.getCallCounts().getStreamUrl;
    fireEvent.click(
      within(main).getByRole('button', {
        name: 'Remove First Light from Favorites',
      }),
    );
    await waitFor(() => {
      expect(within(main).queryByText('First Light')).not.toBeInTheDocument();
    });
    expect(backend.getCallCounts().getStreamUrl).toBe(streamCallsBeforeUnstar);

    // Unstar Album from Favorites list
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Remove Midnight Echo from Favorites',
      }),
    );
    await waitFor(() => {
      expect(screen.queryByText('Midnight Echo')).not.toBeInTheDocument();
    });
    expect(backend.getCallCounts().setFavorite).toBe(5);
  });

  it('rolls back Favorite toggle and shows Sonner toast when Server request fails', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setAlbumDetailResponse('al-r1', SAMPLE_ALBUM_DETAIL);

    let rejectFav!: (err: Error) => void;
    backend.setFavorite = () =>
      new Promise((_, reject) => {
        rejectFav = reject;
      });

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    const favBtn = await screen.findByRole('button', {
      name: 'Add Midnight Echo to Favorites',
    });
    fireEvent.click(favBtn);

    // Optimistic update shows starred immediately
    expect(
      screen.getByRole('button', {
        name: 'Remove Midnight Echo from Favorites',
      }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Reject Server call -> rolls back + shows error toast
    await act(async () => {
      rejectFav(new Error('Favorite sync failed'));
    });

    expect(
      await screen.findByRole('button', {
        name: 'Add Midnight Echo to Favorites',
      }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(await screen.findByText('Favorite sync failed')).toBeInTheDocument();
  });

  it('creates a Playlist from the sidebar dialog, adds a Track via Base UI Menu, removes a Track, and deletes with confirmation', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setAlbumDetailResponse('al-r1', SAMPLE_ALBUM_DETAIL);
    backend.setPlaylistDetailResponse('pl-1', SAMPLE_PLAYLIST_DETAIL);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    // Create Playlist from sidebar
    fireEvent.click(await screen.findByRole('button', { name: 'New Playlist' }));
    const dialog = await screen.findByRole('dialog');
    // Inline validation rejects blank name
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Create Playlist' }),
    );
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Playlist name is required',
    );
    expect(backend.getCallCounts().createPlaylist).toBe(0);

    fireEvent.change(within(dialog).getByLabelText('Playlist name'), {
      target: { value: 'Gym Energy' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Create Playlist' }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Gym Energy' }),
      ).toBeEnabled();
    });
    expect(backend.getCallCounts().createPlaylist).toBe(1);

    // Open Album and add Track to existing Playlist via Base UI Menu
    fireEvent.click(screen.getByRole('button', { name: /Midnight Echo/ }));
    expect(
      await screen.findByRole('heading', { name: 'Midnight Echo' }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Add First Light to Playlist' }),
    );
    const lateNightItem = await screen.findByRole('menuitem', {
      name: 'Late Night',
    });
    fireEvent.click(lateNightItem);
    await waitFor(() => {
      expect(backend.getCallCounts().addTracksToPlaylist).toBe(1);
    });

    // Quick create Playlist from Track menu
    fireEvent.click(
      screen.getByRole('button', { name: 'Add Second Wave to Playlist' }),
    );
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /New Playlist/i }),
    );
    const quickDialog = await screen.findByRole('dialog');
    fireEvent.change(within(quickDialog).getByLabelText('Playlist name'), {
      target: { value: 'From Track' },
    });
    fireEvent.click(
      within(quickDialog).getByRole('button', { name: 'Create Playlist' }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'From Track' }),
      ).toBeEnabled();
    });
    expect(backend.getCallCounts().createPlaylist).toBe(2);

    // Open Playlist detail, remove a Track
    fireEvent.click(screen.getByRole('button', { name: 'Late Night' }));
    expect(
      await screen.findByRole('heading', { name: 'Late Night' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove City Rain from Playlist' }),
    );
    await waitFor(() => {
      expect(screen.queryByText('City Rain')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Night Harbor')).toBeInTheDocument();
    expect(backend.getCallCounts().removeTrackFromPlaylist).toBe(1);

    // Delete Playlist with confirmation dialog
    fireEvent.click(screen.getByRole('button', { name: 'Delete Playlist' }));
    const confirmDialog = await screen.findByRole('dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(backend.getCallCounts().deletePlaylist).toBe(1);
    });
    // Navigates back to Library → Playlists without deleted Playlist
    expect(
      await screen.findByRole('heading', { name: 'Library' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Late Night' }),
    ).not.toBeInTheDocument();
  });

  it('rolls back Playlist create, Track remove, and Playlist delete on Server errors with Sonner toast', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setPlaylistDetailResponse('pl-1', SAMPLE_PLAYLIST_DETAIL);
    backend.setPlaylistMutationResponse(new Error('Playlist Server error'));

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    // Failed create rolls back
    fireEvent.click(await screen.findByRole('button', { name: 'New Playlist' }));
    const createDialog = await screen.findByRole('dialog');
    fireEvent.change(within(createDialog).getByLabelText('Playlist name'), {
      target: { value: 'Broken Mix' },
    });
    fireEvent.click(
      within(createDialog).getByRole('button', { name: 'Create Playlist' }),
    );
    expect(await screen.findByText('Playlist Server error')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Broken Mix' }),
    ).not.toBeInTheDocument();

    // Failed track removal restores Track
    fireEvent.click(screen.getByRole('button', { name: 'Late Night' }));
    expect(
      await screen.findByRole('heading', { name: 'Late Night' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove City Rain from Playlist' }),
    );
    await waitFor(() => {
      expect(screen.getByText('City Rain')).toBeInTheDocument();
    });

    // Failed delete restores Playlist in sidebar
    fireEvent.click(screen.getByRole('button', { name: 'Delete Playlist' }));
    const confirmDialog = await screen.findByRole('dialog');
    fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Late Night' }),
      ).toBeInTheDocument();
    });
  });

  it('exposes Favorite, Download, Add to Playlist, and Remove from Playlist in the mobile Track overflow menu', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setPlaylistDetailResponse('pl-1', SAMPLE_PLAYLIST_DETAIL);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Late Night' }));
    expect(
      await screen.findByRole('heading', { name: 'Late Night' }),
    ).toBeInTheDocument();

    // Open mobile overflow menu -> Add to Favorites
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for City Rain' }),
    );
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Add to Favorites' }),
    );
    await waitFor(() => {
      expect(backend.getCallCounts().setFavorite).toBe(1);
    });

    // Re-open -> Download
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for City Rain' }),
    );
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Download' }));
    await waitFor(() => {
      expect(backend.getCallCounts().downloadTrack).toBe(1);
    });

    // Re-open -> Add to existing Playlist
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for City Rain' }),
    );
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Late Night' }),
    );
    await waitFor(() => {
      expect(backend.getCallCounts().addTracksToPlaylist).toBe(1);
    });

    // Re-open -> Remove from Playlist
    fireEvent.click(
      screen.getByRole('button', { name: 'More actions for City Rain' }),
    );
    fireEvent.click(
      await screen.findByRole('menuitem', { name: 'Remove from Playlist' }),
    );
    await waitFor(() => {
      expect(backend.getCallCounts().removeTrackFromPlaylist).toBe(1);
      expect(screen.queryByText('City Rain')).not.toBeInTheDocument();
    });
  });
});

describe('AudioPort seam', () => {
  it('updates timer when AudioPort snapshot emits a new position', () => {
    const audio = createFakeAudioPort({ positionSeconds: 0, durationSeconds: 180 });

    function TimerConsumer() {
      const port = useAudioPort();
      const snapshot = useSyncExternalStore(
        port.subscribe,
        port.getSnapshot,
        port.getSnapshot,
      );
      return (
        <span>
          {formatTime(snapshot.positionSeconds)} /{' '}
          {formatTime(snapshot.durationSeconds)}
        </span>
      );
    }

    render(
      <AppProviders backend={createFakeBackendBridge()} audio={audio}>
        <TimerConsumer />
      </AppProviders>,
    );

    expect(screen.getByText('0:00 / 3:00')).toBeInTheDocument();
    act(() => {
      audio.emit({ positionSeconds: 122 });
    });
    expect(screen.getByText('2:02 / 3:00')).toBeInTheDocument();
  });
});

describe('Offline Downloads', () => {
  beforeEach(() => {
    useAppStore.setState(INITIAL_APP_STATE);
    usePlayerStore.setState(INITIAL_PLAYER_STATE);
  });

  it('downloads an Album, lists Tracks in Library -> Downloaded, plays, and removes a download', async () => {
    const albumDetail: AlbumDetail = {
      album: {
        id: 'al-r1',
        name: 'Midnight Echo',
        artist: 'Synth Club',
        year: 2024,
        trackCount: 2,
      },
      tracks: [
        {
          id: 'tr-1',
          title: 'First Light',
          artist: 'Synth Club',
          album: 'Midnight Echo',
          albumId: 'al-r1',
          duration: 180,
          trackNumber: 1,
        },
        {
          id: 'tr-2',
          title: 'Second Wave',
          artist: 'Synth Club',
          album: 'Midnight Echo',
          albumId: 'al-r1',
          duration: 210,
          trackNumber: 2,
        },
      ],
    };

    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);
    backend.setAlbumDetailResponse('al-r1', albumDetail);
    const audio = createFakeAudioPort();

    render(
      <VirtuosoMockContext.Provider value={{ viewportHeight: 800, itemHeight: 72 }}>
        <AppProviders backend={backend} audio={audio}>
          <App />
        </AppProviders>
      </VirtuosoMockContext.Provider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Midnight Echo/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Download Album' }));

    expect(
      await screen.findByRole('button', { name: 'Remove Album download' }),
    ).toBeInTheDocument();
    expect(backend.getCallCounts().downloadAlbum).toBe(1);

    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole(
        'button',
        { name: 'Library' },
      ),
    );
    fireEvent.click(await screen.findByRole('tab', { name: 'Downloaded' }));

    expect(await screen.findByText('First Light')).toBeInTheDocument();
    expect(screen.getByText('Second Wave')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Play First Light' }));
    await waitFor(() => {
      expect(audio.getSnapshot().state).toBe('playing');
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Remove First Light download' }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Play First Light' })).not.toBeInTheDocument();
    });
    expect(backend.getCallCounts().removeDownloadedTrack).toBe(1);
  });
});

describe('Server URL switching', () => {
  beforeEach(() => {
    useAppStore.setState(INITIAL_APP_STATE);
    usePlayerStore.setState(INITIAL_PLAYER_STATE);
  });

  it('resyncs Home and Library after switching from Tailscale URL to local Server URL', async () => {
    const backend = createFakeBackendBridge({
      connected: true,
      configured: true,
      url: 'https://tailscale.example.ts.net',
      username: 'alice',
    });
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.setCachedLibrary(SAMPLE_LIBRARY);
    backend.setRefreshLibraryResponse(SAMPLE_LIBRARY);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Midnight Echo')).toBeInTheDocument();
    const initialHomeCalls = backend.getCallCounts().refreshHome;
    const initialLibraryCalls = backend.getCallCounts().refreshLibrary;

    backend.setSaveResponse({
      connected: true,
      configured: true,
      url: 'http://192.168.1.165:4533',
      username: 'alice',
    });
    backend.setCachedHome(null);
    backend.setRefreshHomeResponse(FRESH_HOME);
    backend.setCachedLibrary(null);
    backend.setRefreshLibraryResponse({
      ...SAMPLE_LIBRARY,
      albums: [
        {
          id: 'al-local',
          name: 'Local Album',
          artist: 'Local Artist',
          year: 2025,
          trackCount: 8,
        },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit credentials' }));
    fireEvent.change(await screen.findByLabelText('Server URL'), {
      target: { value: 'http://192.168.1.165:4533' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));

    expect(await screen.findByText('Neon Horizon')).toBeInTheDocument();
    expect(backend.getCallCounts().refreshHome).toBeGreaterThan(initialHomeCalls);
    expect(backend.getCallCounts().refreshLibrary).toBeGreaterThan(initialLibraryCalls);

    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole(
        'button',
        { name: 'Library' },
      ),
    );
    expect(await screen.findByText('Local Album')).toBeInTheDocument();
  });
});

describe('Listening Recap (Monthly & Annual)', () => {
  beforeEach(() => {
    useAppStore.setState({ ...INITIAL_APP_STATE });
    usePlayerStore.setState({ ...INITIAL_PLAYER_STATE });
  });

  it('shows Monthly and Annual stats across simulated dates and plays Top Tracks', async () => {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const ts = (y: number, m: number, d: number) =>
      Math.floor(Date.UTC(y, m - 1, d, 12, 0) / 1000);

    const trackA: Track = {
      id: 'tr-a',
      title: 'Midnight Pulse',
      artist: 'Synth Club',
      artistId: 'ar-1',
      album: 'Midnight Echo',
      albumId: 'al-r1',
      duration: 180,
    };
    const trackB: Track = {
      id: 'tr-b',
      title: 'Horizon Line',
      artist: 'Polar Waves',
      artistId: 'ar-2',
      album: 'Dawn Signals',
      albumId: 'al-n1',
      duration: 240,
    };

    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.seedPlayHistory([
      { track: trackA, durationSeconds: 180, playedAt: ts(year, month, 1) },
      { track: trackA, durationSeconds: 180, playedAt: ts(year, month, 2) },
      { track: trackB, durationSeconds: 240, playedAt: ts(prevYear, prevMonth, 10) },
    ]);

    const audio = createFakeAudioPort();
    renderWithVirtuoso(
      <AppProviders backend={backend} audio={audio}>
        <App />
      </AppProviders>,
    );

    const desktopNav = await screen.findByRole('navigation', {
      name: 'Primary navigation',
    });
    fireEvent.click(within(desktopNav).getByRole('button', { name: 'Recap' }));

    expect(
      await screen.findByRole('heading', { name: 'Recap' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Midnight Pulse')).toBeInTheDocument();
    expect(screen.getByText('6 min')).toBeInTheDocument();
    expect(screen.getByText('2 days')).toBeInTheDocument();

    // Switch to Annual tab
    fireEvent.click(screen.getByRole('tab', { name: 'Annual' }));
    if (prevYear === year) {
      expect(await screen.findByText('Horizon Line')).toBeInTheDocument();
      expect(screen.getByText('10 min')).toBeInTheDocument();
    }

    // Play Top Tracks queues and plays the #1 Track
    fireEvent.click(screen.getByRole('button', { name: 'Play Top Tracks' }));
    await waitFor(() => {
      expect(audio.getSnapshot().state).toBe('playing');
      expect(backend.getLastStreamRequest()?.trackId).toBe('tr-a');
    });
  });
});

describe('Multi-URL Server failover setup', () => {
  beforeEach(() => {
    useAppStore.setState({ ...INITIAL_APP_STATE });
    usePlayerStore.setState({ ...INITIAL_PLAYER_STATE });
  });

  it('validates and submits primary plus multiple fallback URLs in priority order', async () => {
    const backend = createFakeBackendBridge();

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    fireEvent.change(await screen.findByLabelText('Server URL'), {
      target: { value: 'http://192.168.1.165:4533' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add fallback URL/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add fallback URL/i }));

    fireEvent.change(screen.getByLabelText('Fallback URL 1'), {
      target: { value: 'ftp://invalid.example.com' },
    });
    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: 'alice' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'secret' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Fallback URL 1 must start with http:// or https://',
    );
    expect(backend.getCallCounts().saveConfig).toBe(0);

    fireEvent.change(screen.getByLabelText('Fallback URL 1'), {
      target: { value: 'https://tailscale.example.ts.net' },
    });
    fireEvent.change(screen.getByLabelText('Fallback URL 2'), {
      target: { value: 'https://backup.example.com' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));
    await waitFor(() => {
      expect(backend.getCallCounts().saveConfig).toBe(1);
    });
    expect(backend.getLastCredentials()).toEqual({
      url: 'http://192.168.1.165:4533',
      fallbackUrls: [
        'https://tailscale.example.ts.net',
        'https://backup.example.com',
      ],
      username: 'alice',
      password: 'secret',
    });
  });

  it('opens in-app Settings, adds a fallback URL without re-entering password, and toggles Stream Quality', async () => {
    const backend = createFakeBackendBridge({
      connected: true,
      configured: true,
      url: 'http://192.168.1.165:4533',
      primaryUrl: 'http://192.168.1.165:4533',
      username: 'alice',
    });
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    expect(
      await screen.findByRole('heading', { name: 'Settings' }),
    ).toBeInTheDocument();
    // Primary navigation stays visible inside Settings
    expect(
      screen.getByRole('navigation', { name: 'Primary navigation' }),
    ).toBeInTheDocument();

    // Add fallback URL and save with blank password
    fireEvent.click(screen.getByRole('button', { name: /Add fallback URL/i }));
    fireEvent.change(screen.getByLabelText('Fallback URL 1'), {
      target: { value: 'https://tailscale.example.ts.net' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));

    await waitFor(() => {
      expect(backend.getCallCounts().saveConfig).toBe(1);
    });
    expect(backend.getLastCredentials()).toEqual({
      url: 'http://192.168.1.165:4533',
      fallbackUrls: ['https://tailscale.example.ts.net'],
      username: 'alice',
      password: '',
    });

    // Toggle Stream Quality
    const transcodedBtn = screen.getByRole('button', { name: 'Transcoded' });
    expect(transcodedBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(transcodedBtn);
    await waitFor(() => {
      expect(transcodedBtn).toHaveAttribute('aria-pressed', 'true');
    });
  });

  it('sorts and filters Albums instantaneously inside Library', async () => {
    const libraryWithYears: LibraryData = {
      ...SAMPLE_LIBRARY,
      albums: [
        { id: 'al-z', name: 'Zulu Echo', artist: 'Beta Band', year: 2020, trackCount: 5 },
        { id: 'al-a', name: 'Alpha Wave', artist: 'Gamma Duo', year: 2025, trackCount: 8 },
        { id: 'al-m', name: 'Middle Beat', artist: 'Alpha Solo', year: 2022, trackCount: 6 },
      ],
    };
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedLibrary(libraryWithYears);
    backend.setRefreshLibraryResponse(libraryWithYears);

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    const nav = await screen.findByRole('navigation', {
      name: 'Primary navigation',
    });
    fireEvent.click(within(nav).getByRole('button', { name: 'Library' }));
    expect(await screen.findByText('Zulu Echo')).toBeInTheDocument();

    const main = screen.getByRole('main');
    fireEvent.change(screen.getByLabelText('Sort Albums'), {
      target: { value: 'title' },
    });
    const byTitle = within(main)
      .getAllByText(/Alpha Wave|Middle Beat|Zulu Echo/)
      .map((el) => el.textContent);
    expect(byTitle).toEqual(['Alpha Wave', 'Middle Beat', 'Zulu Echo']);

    fireEvent.change(screen.getByLabelText('Sort Albums'), {
      target: { value: 'year' },
    });
    const byYear = within(main)
      .getAllByText(/Alpha Wave|Middle Beat|Zulu Echo/)
      .map((el) => el.textContent);
    expect(byYear).toEqual(['Alpha Wave', 'Middle Beat', 'Zulu Echo']);

    fireEvent.change(screen.getByLabelText('Filter Library'), {
      target: { value: 'zulu' },
    });
    expect(screen.getByText('Zulu Echo')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Wave')).not.toBeInTheDocument();
  });

  it('checks for updates inside Settings and surfaces Download & Install when available', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
    backend.setCachedHome(CACHED_HOME);
    backend.setRefreshHomeResponse(CACHED_HOME);
    backend.setUpdateInfoResponse({
      currentVersion: '0.1.0',
      latestVersion: '0.2.0',
      updateAvailable: true,
      notes: 'Self-updater release',
      androidApkUrl:
        'https://github.com/PHMC315/pingu-music-releases/releases/download/v0.2.0/pingu-music-android.apk',
    });

    renderWithVirtuoso(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(await screen.findByText('Updates')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Check for updates' }));
    expect(
      await screen.findByText('Version v0.2.0 is available'),
    ).toBeInTheDocument();
    expect(screen.getByText('Self-updater release')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Download & Install' }),
    ).toBeEnabled();
  });
});
