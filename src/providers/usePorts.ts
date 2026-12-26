import { createContext, useContext } from 'react';
import type { AudioPort, BackendBridge } from '../lib/ports';

export interface PortsContextValue {
  backend: BackendBridge;
  audio: AudioPort;
}

export const PortsContext = createContext<PortsContextValue | null>(null);

function usePorts(): PortsContextValue {
  const ctx = useContext(PortsContext);
  if (!ctx) {
    throw new Error('usePorts must be used inside <AppProviders>');
  }
  return ctx;
}

export function useBackendBridge(): BackendBridge {
  return usePorts().backend;
}

export function useAudioPort(): AudioPort {
  return usePorts().audio;
}
