import { create } from 'zustand';
import type { ServerStatus } from '../lib/ports';

interface AppState {
  serverStatus: ServerStatus | null;
  checkingServer: boolean;
  editingServer: boolean;
  setServerStatus: (status: ServerStatus) => void;
  setCheckingServer: (checking: boolean) => void;
  setEditingServer: (editing: boolean) => void;
}

export const useAppStore = create<AppState>((set) => ({
  serverStatus: null,
  checkingServer: false,
  editingServer: false,
  setServerStatus: (serverStatus) => set({ serverStatus }),
  setCheckingServer: (checkingServer) => set({ checkingServer }),
  setEditingServer: (editingServer) => set({ editingServer }),
}));
