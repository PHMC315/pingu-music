import { invoke } from '@tauri-apps/api/core';
import type { BackendBridge, ServerStatus } from '../ports';

export function createTauriBackendBridge(): BackendBridge {
  return {
    pingServer() {
      return invoke<ServerStatus>('ping_server');
    },
  };
}
