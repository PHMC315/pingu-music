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
import { formatTime } from './lib/format';
import {
  createFakeAudioPort,
  createFakeBackendBridge,
} from './lib/adapters/fakes';
import type { HomeData, LibraryData, SearchResults } from './lib/ports';
import { AppProviders } from './providers/AppProviders';
import { useAudioPort } from './providers/usePorts';
import { INITIAL_APP_STATE, useAppStore } from './store/useAppStore';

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

    expect(await screen.findByLabelText('Server URL')).toHaveValue('');
    expect(backend.getCallCounts().clearConfig).toBe(1);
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

  it('supports desktop history Back/Forward, Ctrl+K Search, detail placeholders, and mobile 3-tab nav', async () => {
    const backend = createFakeBackendBridge(CONNECTED_STATUS);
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

    const mobileNav = screen.getByRole('navigation', {
      name: 'Mobile navigation',
    });
    expect(
      within(mobileNav)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Home', 'Search', 'Library']);

    // Open Album placeholder
    fireEvent.click(screen.getByRole('button', { name: /Midnight Echo/ }));
    expect(
      await screen.findByText('Album detail view is coming soon.'),
    ).toBeInTheDocument();

    // Back & Forward history
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Recently Played')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Forward' }));
    expect(
      await screen.findByText('Album detail view is coming soon.'),
    ).toBeInTheDocument();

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

    // Clicking an Album navigates to its detail route
    fireEvent.click(
      within(albumsSection).getByRole('button', {
        name: /Music Has the Right to Children/,
      }),
    );
    expect(
      await screen.findByText('Album detail view is coming soon.'),
    ).toBeInTheDocument();

    // Go back preserves Search and clicking an Artist navigates to its detail route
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
      await screen.findByText('Artist detail view is coming soon.'),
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
