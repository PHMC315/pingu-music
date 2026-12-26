import { MotionConfig } from 'motion/react';
import { useMemo, type ReactNode } from 'react';
import { Toaster } from 'sonner';
import { createHtmlAudioPort } from '../lib/adapters/htmlAudio';
import { createTauriBackendBridge } from '../lib/adapters/tauriBackend';
import type { AudioPort, BackendBridge } from '../lib/ports';
import { PortsContext } from './usePorts';

export interface AppProvidersProps {
  backend?: BackendBridge;
  audio?: AudioPort;
  children: ReactNode;
}

export function AppProviders({ backend, audio, children }: AppProvidersProps) {
  const value = useMemo(
    () => ({
      backend: backend ?? createTauriBackendBridge(),
      audio: audio ?? createHtmlAudioPort(),
    }),
    [backend, audio],
  );

  return (
    <PortsContext.Provider value={value}>
      <MotionConfig reducedMotion="user">
        {children}
        <Toaster
          theme="dark"
          position="bottom-right"
          toastOptions={{
            style: {
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-primary)',
            },
          }}
        />
      </MotionConfig>
    </PortsContext.Provider>
  );
}
