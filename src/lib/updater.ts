import { invoke } from '@tauri-apps/api/core';
import { isAndroidTauri } from './adapters/createAudioPort';
import type { UpdateInfo } from './ports';

export async function installAppUpdate(info: UpdateInfo): Promise<void> {
  if (isAndroidTauri()) {
    if (!info.androidApkUrl) {
      throw new Error('No Android APK URL found in update manifest');
    }
    await invoke('plugin:media-session|installApk', {
      url: info.androidApkUrl,
    });
    return;
  }

  const [{ check }, { relaunch }] = await Promise.all([
    import('@tauri-apps/plugin-updater'),
    import('@tauri-apps/plugin-process'),
  ]);
  const update = await check();
  if (!update) {
    throw new Error('No desktop update package available for this platform');
  }
  await update.downloadAndInstall();
  await relaunch();
}
