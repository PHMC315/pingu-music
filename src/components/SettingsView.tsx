import { Download, RefreshCw } from 'lucide-react';
import type { ServerStatus, StreamQuality, UpdateInfo } from '../lib/ports';
import { cn } from '../lib/utils';
import { ServerSetupForm } from './ServerSetupForm';
import { Button } from './ui/button';

export interface SettingsViewProps {
  serverStatus: ServerStatus;
  checkingServer: boolean;
  quality: StreamQuality;
  onReconnect: () => void;
  onToggleQuality: () => void;
  onSaved: (status: ServerStatus) => void;
  onCleared: (status: ServerStatus) => void;
  onCancel?: () => void;
  updateInfo?: UpdateInfo | null;
  checkingUpdate?: boolean;
  installingUpdate?: boolean;
  onCheckUpdate?: () => void;
  onInstallUpdate?: () => void;
}

export function SettingsView({
  serverStatus,
  checkingServer,
  quality,
  onReconnect,
  onToggleQuality,
  onSaved,
  onCleared,
  onCancel,
  updateInfo = null,
  checkingUpdate = false,
  installingUpdate = false,
  onCheckUpdate,
  onInstallUpdate,
}: SettingsViewProps) {
  const statusLabel = serverStatus.connected
    ? 'Connected'
    : serverStatus.error ?? 'Disconnected';
  const primaryUrl = serverStatus.primaryUrl ?? serverStatus.url ?? '';
  const fallbackUrls = serverStatus.fallbackUrls ?? [];
  const formKey = `${primaryUrl}|${fallbackUrls.join(',')}|${serverStatus.username ?? ''}`;

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary md:text-[28px]">
          Settings
        </h1>
        <p className="text-sm text-secondary">
          Manage your Server URLs, failover order, and playback preferences.
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-subtle bg-surface p-5">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'h-2.5 w-2.5 shrink-0 rounded-full',
                serverStatus.connected
                  ? 'bg-status-connected'
                  : 'bg-status-error',
              )}
              aria-hidden="true"
            />
            <span className="text-sm font-semibold text-primary">
              {statusLabel}
            </span>
          </div>
          {serverStatus.url && (
            <p className="truncate text-xs text-secondary">
              Active URL: <span className="text-primary">{serverStatus.url}</span>
            </p>
          )}
        </div>

        <Button
          type="button"
          variant="surface"
          disabled={checkingServer}
          onClick={onReconnect}
          className="min-h-12 md:min-h-10"
        >
          <RefreshCw
            className={cn('h-4 w-4', checkingServer && 'animate-spin')}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          {checkingServer ? 'Checking…' : 'Reconnect'}
        </Button>
      </div>

      <section className="space-y-4 rounded-2xl border border-subtle bg-surface p-5 sm:p-6">
        <div className="space-y-1">
          <h2 className="text-[18px] font-semibold text-primary">
            Server & Fallback URLs
          </h2>
          <p className="text-sm text-secondary">
            Leave Password blank to keep your saved password while updating URLs.
          </p>
        </div>
        <ServerSetupForm
          key={formKey}
          initialUrl={primaryUrl}
          initialFallbackUrls={fallbackUrls}
          initialUsername={serverStatus.username ?? ''}
          isEditing
          onSaved={onSaved}
          onCleared={onCleared}
          onCancel={onCancel}
        />
      </section>

      <section className="space-y-3 rounded-2xl border border-subtle bg-surface p-5 sm:p-6">
        <div className="space-y-1">
          <h2 className="text-[18px] font-semibold text-primary">Playback</h2>
          <p className="text-sm text-secondary">
            Choose Original for lossless streaming or Transcoded to save bandwidth.
          </p>
        </div>
        <div
          role="group"
          aria-label="Stream Quality"
          className="inline-flex rounded-full border border-subtle bg-elevated p-1"
        >
          {(['original', 'transcoded'] as const).map((option) => {
            const active = quality === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  if (!active) onToggleQuality();
                }}
                className={cn(
                  'min-h-11 cursor-pointer rounded-full px-4 text-sm font-medium transition-transform duration-[120ms] ease-out active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent md:min-h-9',
                  active
                    ? 'bg-accent text-canvas'
                    : 'text-secondary hover:text-primary',
                )}
              >
                {option === 'original' ? 'Original' : 'Transcoded'}
              </button>
            );
          })}
        </div>
      </section>

      {onCheckUpdate && (
        <section className="space-y-4 rounded-2xl border border-subtle bg-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-[18px] font-semibold text-primary">Updates</h2>
              <p className="text-sm text-secondary tabular-nums">
                Current version: v{updateInfo?.currentVersion ?? '0.1.0'}
              </p>
            </div>
            <Button
              type="button"
              variant="surface"
              disabled={checkingUpdate || installingUpdate}
              onClick={onCheckUpdate}
              className="min-h-12 md:min-h-10"
            >
              <RefreshCw
                className={cn('h-4 w-4', checkingUpdate && 'animate-spin')}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              {checkingUpdate ? 'Checking…' : 'Check for updates'}
            </Button>
          </div>

          {updateInfo && !updateInfo.updateAvailable && (
            <p className="text-sm text-status-connected">
              You are up to date (v{updateInfo.latestVersion}).
            </p>
          )}

          {updateInfo?.updateAvailable && (
            <div className="space-y-3 rounded-xl border border-accent/30 bg-accent-soft p-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-accent tabular-nums">
                  Version v{updateInfo.latestVersion} is available
                </p>
                {updateInfo.notes && (
                  <p className="text-xs whitespace-pre-line text-secondary">
                    {updateInfo.notes}
                  </p>
                )}
              </div>
              {onInstallUpdate && (
                <Button
                  type="button"
                  variant="primary"
                  disabled={installingUpdate}
                  onClick={onInstallUpdate}
                  className="min-h-12 md:min-h-10"
                >
                  <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  {installingUpdate ? 'Downloading…' : 'Download & Install'}
                </Button>
              )}
            </div>
          )}
        </section>
      )}
    </section>
  );
}
