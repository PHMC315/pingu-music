export interface ServerStatus {
  connected: boolean;
  url?: string;
  error?: string;
}

export interface BackendBridge {
  pingServer(): Promise<ServerStatus>;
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
