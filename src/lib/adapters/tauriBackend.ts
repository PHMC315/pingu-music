import { invoke } from '@tauri-apps/api/core';
import type { BackendBridge, ServerCredentials, ServerStatus } from '../ports';

export function createTauriBackendBridge(): BackendBridge {
  return {
    getServerStatus() {
      return invoke<ServerStatus>('get_server_status');
    },
    testServerConnection(credentials: ServerCredentials) {
      return invoke<ServerStatus>('test_server_connection', {
        url: credentials.url,
        username: credentials.username,
        password: credentials.password,
      });
    },
    saveServerConfig(credentials: ServerCredentials) {
      return invoke<ServerStatus>('save_server_config', {
        url: credentials.url,
        username: credentials.username,
        password: credentials.password,
      });
    },
    clearServerConfig() {
      return invoke<ServerStatus>('clear_server_config');
    },
  };
}
