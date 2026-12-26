import type { AudioPort } from '../ports';
import { createAndroidAudioPort } from './androidAudio';
import { createHtmlAudioPort } from './htmlAudio';

export interface PlatformEnv {
  userAgent?: string;
  hasTauriInternals?: boolean;
}

export function isAndroidTauri(env?: PlatformEnv): boolean {
  const userAgent =
    env?.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const hasTauriInternals =
    env?.hasTauriInternals ??
    (typeof window !== 'undefined' &&
      ('__TAURI_INTERNALS__' in window || '__TAURI__' in window));
  return hasTauriInternals && /android/i.test(userAgent);
}

export function createAudioPort(env?: PlatformEnv): AudioPort {
  if (isAndroidTauri(env)) {
    return createAndroidAudioPort();
  }
  return createHtmlAudioPort();
}
