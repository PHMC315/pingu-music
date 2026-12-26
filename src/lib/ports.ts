export interface ServerStatus {
  connected: boolean;
  configured: boolean;
  url?: string;
  username?: string;
  error?: string;
}

export interface ServerCredentials {
  url: string;
  username: string;
  password: string;
}

export interface BackendBridge {
  getServerStatus(): Promise<ServerStatus>;
  testServerConnection(credentials: ServerCredentials): Promise<ServerStatus>;
  saveServerConfig(credentials: ServerCredentials): Promise<ServerStatus>;
  clearServerConfig(): Promise<ServerStatus>;
}

export type PlaybackState = 'idle' | 'playing' | 'paused';

export interface AudioSnapshot {
  state: PlaybackState;
  streamUrl: string | null;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
}

export interface AudioPort {
  getSnapshot(): AudioSnapshot;
  load(streamUrl: string): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(positionSeconds: number): Promise<void>;
  setVolume(volume: number): void;
  subscribe(listener: (snapshot: AudioSnapshot) => void): () => void;
}
