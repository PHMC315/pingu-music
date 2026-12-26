import { create } from 'zustand';
import type { ServerStatus } from '../lib/ports';

interface AppState {
  serverStatus: ServerStatus | null;
  checkingServer: boolean;
  setServerStatus: (status: ServerStatus) => void;
  setCheckingServer: (checking: boolean) => void;
}

export const useAppStore = create<AppState>((set) => ({
  serverStatus: null,
  checkingServer: false,
  setServerStatus: (serverStatus) => set({ serverStatus }),
  setCheckingServer: (checkingServer) => set({ checkingServer }),
}));
