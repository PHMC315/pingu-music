import { create } from 'zustand';
import type {
  DownloadedTrack,
  HomeData,
  LibraryData,
  LibraryFilter,
  ServerStatus,
} from '../lib/ports';

export type AppRoute =
  | { view: 'home' }
  | { view: 'search' }
  | { view: 'library' }
  | { view: 'recap' }
  | { view: 'settings' }
  | { view: 'album'; id: string; title: string }
  | { view: 'artist'; id: string; name: string }
  | { view: 'playlist'; id: string; name: string };

interface AppState {
  serverStatus: ServerStatus | null;
  checkingServer: boolean;
  editingServer: boolean;
  history: AppRoute[];
  historyIndex: number;
  libraryFilter: LibraryFilter;
  homeData: HomeData | null;
  homeSyncing: boolean;
  homeError: string | null;
  libraryData: LibraryData | null;
  librarySyncing: boolean;
  libraryError: string | null;
  downloads: DownloadedTrack[];
  searchQuery: string;
  searchFocusNonce: number;
  setServerStatus: (status: ServerStatus) => void;
  setCheckingServer: (checking: boolean) => void;
  setEditingServer: (editing: boolean) => void;
  navigate: (route: AppRoute) => void;
  goBack: () => void;
  goForward: () => void;
  setLibraryFilter: (filter: LibraryFilter) => void;
  setHomeData: (data: HomeData | null) => void;
  setHomeSyncing: (syncing: boolean) => void;
  setHomeError: (error: string | null) => void;
  setLibraryData: (data: LibraryData | null) => void;
  setLibrarySyncing: (syncing: boolean) => void;
  setLibraryError: (error: string | null) => void;
  setDownloads: (downloads: DownloadedTrack[]) => void;
  setSearchQuery: (query: string) => void;
  requestSearchFocus: () => void;
  resetBrowseState: () => void;
}

const INITIAL_ROUTE: AppRoute = { view: 'home' };

function routesEqual(a: AppRoute, b: AppRoute): boolean {
  if (a.view !== b.view) {
    return false;
  }
  if (a.view === 'album' && b.view === 'album') {
    return a.id === b.id;
  }
  if (a.view === 'artist' && b.view === 'artist') {
    return a.id === b.id;
  }
  if (a.view === 'playlist' && b.view === 'playlist') {
    return a.id === b.id;
  }
  return true;
}

export const INITIAL_APP_STATE = {
  serverStatus: null as ServerStatus | null,
  checkingServer: false,
  editingServer: false,
  history: [INITIAL_ROUTE] as AppRoute[],
  historyIndex: 0,
  libraryFilter: 'albums' as LibraryFilter,
  homeData: null as HomeData | null,
  homeSyncing: false,
  homeError: null as string | null,
  libraryData: null as LibraryData | null,
  librarySyncing: false,
  libraryError: null as string | null,
  downloads: [] as DownloadedTrack[],
  searchQuery: '',
  searchFocusNonce: 0,
};

export const useAppStore = create<AppState>((set) => ({
  ...INITIAL_APP_STATE,
  setServerStatus: (serverStatus) => set({ serverStatus }),
  setCheckingServer: (checkingServer) => set({ checkingServer }),
  setEditingServer: (editingServer) => set({ editingServer }),
  navigate: (route) =>
    set((state) => {
      const current = state.history[state.historyIndex];
      if (current && routesEqual(current, route)) {
        return state;
      }
      const nextHistory = state.history.slice(0, state.historyIndex + 1);
      nextHistory.push(route);
      return {
        history: nextHistory,
        historyIndex: nextHistory.length - 1,
      };
    }),
  goBack: () =>
    set((state) =>
      state.historyIndex > 0 ? { historyIndex: state.historyIndex - 1 } : state,
    ),
  goForward: () =>
    set((state) =>
      state.historyIndex < state.history.length - 1
        ? { historyIndex: state.historyIndex + 1 }
        : state,
    ),
  setLibraryFilter: (libraryFilter) => set({ libraryFilter }),
  setHomeData: (homeData) => set({ homeData }),
  setHomeSyncing: (homeSyncing) => set({ homeSyncing }),
  setHomeError: (homeError) => set({ homeError }),
  setLibraryData: (libraryData) => set({ libraryData }),
  setLibrarySyncing: (librarySyncing) => set({ librarySyncing }),
  setLibraryError: (libraryError) => set({ libraryError }),
  setDownloads: (downloads) => set({ downloads }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  requestSearchFocus: () =>
    set((state) => ({ searchFocusNonce: state.searchFocusNonce + 1 })),
  resetBrowseState: () =>
    set({
      history: [INITIAL_ROUTE],
      historyIndex: 0,
      libraryFilter: 'albums',
      homeData: null,
      homeSyncing: false,
      homeError: null,
      libraryData: null,
      librarySyncing: false,
      libraryError: null,
      downloads: [],
      searchQuery: '',
      searchFocusNonce: 0,
    }),
}));
