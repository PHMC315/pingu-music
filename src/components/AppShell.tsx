import {
  ChevronLeft,
  ChevronRight,
  Home,
  Library,
  ListMusic,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Playlist, ServerStatus } from '../lib/ports';
import { cn } from '../lib/utils';
import type { AppRoute } from '../store/useAppStore';

export interface AppShellProps {
  route: AppRoute;
  canGoBack: boolean;
  canGoForward: boolean;
  serverStatus: ServerStatus;
  checkingServer: boolean;
  playlists: Playlist[];
  hasPlayer?: boolean;
  onNavigate: (route: AppRoute) => void;
  onBack: () => void;
  onForward: () => void;
  onEditServer: () => void;
  onReconnectServer: () => void;
  onNewPlaylist?: () => void;
  children: ReactNode;
}

const PRIMARY_NAV = [
  { view: 'home' as const, label: 'Home', icon: Home },
  { view: 'search' as const, label: 'Search', icon: Search },
  { view: 'library' as const, label: 'Library', icon: Library },
  { view: 'recap' as const, label: 'Recap', icon: Sparkles },
];

export function AppShell({
  route,
  canGoBack,
  canGoForward,
  serverStatus,
  checkingServer,
  playlists,
  hasPlayer = false,
  onNavigate,
  onBack,
  onForward,
  onEditServer,
  onReconnectServer,
  onNewPlaylist,
  children,
}: AppShellProps) {
  const statusLabel = serverStatus.connected
    ? 'Connected'
    : serverStatus.error ?? 'Disconnected';

  return (
    <div className="flex min-h-dvh w-full overflow-x-hidden bg-canvas text-primary">
      {/* Desktop fixed left sidebar */}
      <aside
        className={cn(
          'hidden md:fixed md:inset-y-0 md:left-0 md:flex md:w-[240px] md:flex-col md:border-r md:border-subtle md:bg-surface',
          hasPlayer && 'md:pb-[80px]',
        )}
      >
        <div className="flex items-center gap-2.5 px-4 pt-5 pb-4">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-accent-soft">
            <img
              src="/pingu-icon.png"
              alt=""
              className="h-full w-full object-cover"
            />
          </div>
          <span className="truncate text-[16px] font-bold tracking-[-0.02em] text-primary">
            Pingu Music
          </span>
        </div>

        <nav aria-label="Primary navigation" className="space-y-1 px-2">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = route.view === item.view;
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => onNavigate({ view: item.view })}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-sm font-medium transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                  active
                    ? 'bg-elevated text-accent'
                    : 'text-secondary hover:bg-hover hover:text-primary',
                )}
              >
                <Icon className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-6 flex min-h-0 flex-1 flex-col border-t border-subtle px-2 pt-4">
          <div className="mb-2 flex items-center gap-2 px-3">
            <ListMusic className="h-4 w-4 text-muted" strokeWidth={1.75} aria-hidden="true" />
            <span className="text-xs font-semibold tracking-wide text-secondary uppercase">
              Playlists
            </span>
          </div>

          {onNewPlaylist && (
            <button
              type="button"
              onClick={onNewPlaylist}
              className="mb-1 flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-left text-xs font-medium text-secondary transition-transform duration-[120ms] ease-out hover:bg-hover hover:text-primary active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>New Playlist</span>
            </button>
          )}

          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1">
            {playlists.length === 0 ? (
              <p className="px-2 py-2 text-xs text-muted">No Playlists yet</p>
            ) : (
              playlists.map((playlist) => {
                const active =
                  route.view === 'playlist' && route.id === playlist.id;
                const pending = playlist.id.startsWith('temp-');
                return (
                  <button
                    key={playlist.id}
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      onNavigate({
                        view: 'playlist',
                        id: playlist.id,
                        name: playlist.name,
                      })
                    }
                    className={cn(
                      'flex min-h-9 w-full cursor-pointer items-center rounded-lg px-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60',
                      active
                        ? 'bg-elevated font-medium text-accent'
                        : 'text-secondary hover:bg-hover hover:text-primary',
                    )}
                  >
                    <span className="truncate">{playlist.name}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="border-t border-subtle p-3">
          <div className="space-y-2 rounded-xl border border-subtle bg-elevated p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-secondary">Server</span>
              <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-primary">
                <span
                  data-testid="server-status-dot"
                  className={cn(
                    'h-2 w-2 shrink-0 rounded-full',
                    serverStatus.connected
                      ? 'bg-status-connected'
                      : 'bg-status-error',
                  )}
                  aria-hidden="true"
                />
                <span className="truncate">{statusLabel}</span>
              </span>
            </div>

            {(serverStatus.url || serverStatus.username) && (
              <p className="truncate text-xs text-muted">
                {serverStatus.username ? `${serverStatus.username} · ` : ''}
                {serverStatus.url}
              </p>
            )}

            <div className="flex items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={onEditServer}
                className="inline-flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-subtle bg-surface px-2 text-xs font-medium text-primary transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Edit credentials
              </button>
              <button
                type="button"
                onClick={onReconnectServer}
                disabled={checkingServer}
                aria-label="Check Server"
                className="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-md border border-subtle bg-surface text-secondary transition-colors hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', checkingServer && 'animate-spin')}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main content pane */}
      <div className="flex min-h-dvh min-w-0 flex-1 flex-col md:pl-[240px]">
        {/* Desktop top bar */}
        <header className="sticky top-0 z-20 hidden h-16 items-center gap-4 border-b border-subtle bg-canvas/90 px-6 backdrop-blur-md md:flex">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              disabled={!canGoBack}
              aria-label="Back"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-subtle bg-elevated text-primary transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onForward}
              disabled={!canGoForward}
              aria-label="Forward"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-subtle bg-elevated text-primary transition-transform duration-[120ms] ease-out hover:bg-hover active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigate({ view: 'search' })}
            className="flex h-10 w-full max-w-md cursor-pointer items-center justify-between gap-3 rounded-lg border border-subtle bg-elevated px-3.5 text-sm text-secondary transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="h-4 w-4 text-muted" strokeWidth={1.75} aria-hidden="true" />
              <span>Search Tracks, Albums, Artists…</span>
            </span>
            <kbd className="rounded border border-subtle bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted">
              Ctrl+K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ view: 'settings' })}
            aria-label="Settings"
            aria-current={route.view === 'settings' ? 'page' : undefined}
            className={cn(
              'ml-auto inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
              route.view === 'settings'
                ? 'border-accent/40 bg-accent-soft text-accent'
                : 'border-subtle bg-elevated text-secondary hover:bg-hover hover:text-primary',
            )}
          >
            <Settings className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Settings</span>
          </button>
        </header>

        {/* Mobile top header respecting safe-area top inset */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-subtle bg-surface/95 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-md md:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg bg-accent-soft">
              <img
                src="/pingu-icon.png"
                alt=""
                className="h-full w-full object-cover"
              />
            </div>
            <span className="truncate text-[16px] font-bold tracking-[-0.02em] text-primary">
              Pingu Music
            </span>
          </div>

          <button
            type="button"
            onClick={() => onNavigate({ view: 'settings' })}
            aria-label={`Server ${statusLabel}. Open Settings`}
            className="inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-2 rounded-lg px-2 text-xs font-medium text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent"
          >
            <span
              className={cn(
                'h-2.5 w-2.5 shrink-0 rounded-full',
                serverStatus.connected
                  ? 'bg-status-connected'
                  : 'bg-status-error',
              )}
              aria-hidden="true"
            />
            <Settings className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </header>

        <main
          className={cn(
            'w-full min-w-0 flex-1 px-4 pt-5 md:px-6 md:pt-6',
            hasPlayer
              ? 'pb-[calc(10rem+env(safe-area-inset-bottom))] md:pb-24'
              : 'pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-8',
          )}
        >
          {children}
        </main>
      </div>

      {/* Mobile 4-tab bottom navigation respecting safe-area bottom inset */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex min-h-16 items-stretch justify-around border-t border-subtle bg-surface/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          const active = route.view === item.view;
          return (
            <button
              key={item.view}
              type="button"
              onClick={() => onNavigate({ view: item.view })}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-12 min-w-12 flex-1 cursor-pointer flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent',
                active ? 'text-accent' : 'text-secondary',
              )}
            >
              <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
