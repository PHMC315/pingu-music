import { Disc3, Pencil, RefreshCw } from 'lucide-react';
import { motion } from 'motion/react';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { ServerSetupForm } from './components/ServerSetupForm';
import { Button } from './components/ui/button';
import { formatTime } from './lib/format';
import { cn } from './lib/utils';
import { useAudioPort, useBackendBridge } from './providers/usePorts';
import { useAppStore } from './store/useAppStore';

export function App() {
  const backend = useBackendBridge();
  const audio = useAudioPort();
  const serverStatus = useAppStore((s) => s.serverStatus);
  const checkingServer = useAppStore((s) => s.checkingServer);
  const editingServer = useAppStore((s) => s.editingServer);
  const setServerStatus = useAppStore((s) => s.setServerStatus);
  const setCheckingServer = useAppStore((s) => s.setCheckingServer);
  const setEditingServer = useAppStore((s) => s.setEditingServer);

  const audioSnapshot = useSyncExternalStore(
    audio.subscribe,
    audio.getSnapshot,
    audio.getSnapshot,
  );

  const checkServer = useCallback(
    async (notify = false) => {
      setCheckingServer(true);
      try {
        const status = await backend.getServerStatus();
        setServerStatus(status);
        if (notify) {
          if (status.connected) {
            toast.success('Connected to Server');
          } else {
            toast.error(status.error ?? 'Server unavailable');
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach Server';
        setServerStatus({ connected: false, configured: true, error: message });
        if (notify) {
          toast.error(message);
        }
      } finally {
        setCheckingServer(false);
      }
    },
    [backend, setCheckingServer, setServerStatus],
  );

  useEffect(() => {
    void checkServer(false);
  }, [checkServer]);

  const showSetup =
    serverStatus !== null && (!serverStatus.configured || editingServer);

  const statusLabel = serverStatus
    ? serverStatus.connected
      ? 'Connected'
      : serverStatus.error ?? 'Disconnected'
    : 'Checking Server…';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10 text-primary sm:px-6 sm:py-12">
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-lg rounded-2xl border border-subtle bg-surface p-6 sm:p-8"
      >
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Disc3 className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-primary sm:text-[28px]">
              Pingu Music
            </h1>
            <p className="text-sm text-secondary">
              {showSetup
                ? 'Connect to your Navidrome Server'
                : 'Personal Navidrome streaming client'}
            </p>
          </div>
        </div>

        {serverStatus === null ? (
          <div className="flex items-center gap-3 rounded-xl border border-subtle bg-elevated p-4 text-sm text-secondary">
            <span className="h-2 w-2 rounded-full bg-muted" aria-hidden="true" />
            Checking Server…
          </div>
        ) : showSetup ? (
          <ServerSetupForm
            initialUrl={serverStatus.url ?? ''}
            initialUsername={serverStatus.username ?? ''}
            isEditing={serverStatus.configured}
            onSaved={(status) => {
              setServerStatus(status);
              setEditingServer(false);
            }}
            onCleared={(status) => {
              setServerStatus(status);
              setEditingServer(false);
            }}
            onCancel={
              serverStatus.configured ? () => setEditingServer(false) : undefined
            }
          />
        ) : (
          <>
            <div className="space-y-4 rounded-xl border border-subtle bg-elevated p-4">
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm text-secondary">Server</span>
                <span className="inline-flex items-center gap-2 text-right text-sm font-medium text-primary">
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
                  {statusLabel}
                </span>
              </div>

              {serverStatus.url && (
                <div className="flex items-center justify-between gap-4 border-t border-subtle pt-4">
                  <span className="text-sm text-secondary">URL</span>
                  <span className="truncate text-sm font-medium text-primary">
                    {serverStatus.url}
                  </span>
                </div>
              )}

              {serverStatus.username && (
                <div className="flex items-center justify-between gap-4 border-t border-subtle pt-4">
                  <span className="text-sm text-secondary">Account</span>
                  <span className="truncate text-sm font-medium text-primary">
                    {serverStatus.username}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-4 border-t border-subtle pt-4">
                <span className="text-sm text-secondary">Stream position</span>
                <span className="text-sm font-medium text-primary tabular-nums">
                  {formatTime(audioSnapshot.positionSeconds)} /{' '}
                  {formatTime(audioSnapshot.durationSeconds)}
                </span>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
              <Button
                variant="surface"
                onClick={() => setEditingServer(true)}
                className="min-h-12 sm:min-h-10"
              >
                <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                Edit credentials
              </Button>
              <Button
                variant="primary"
                disabled={checkingServer}
                onClick={() => void checkServer(true)}
                className="min-h-12 sm:min-h-10"
              >
                <RefreshCw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                Check Server
              </Button>
            </div>
          </>
        )}
      </motion.section>
    </main>
  );
}
