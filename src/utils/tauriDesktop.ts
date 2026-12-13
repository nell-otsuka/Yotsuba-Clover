export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function toggleTauriFullscreen(): Promise<boolean> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  const isFs = await win.isFullscreen();
  await win.setFullscreen(!isFs);
  return !isFs;
}

export async function openServerPicker(): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('open_server_picker');
}

export type ExternalPlayer = 'mpv' | 'syncplay';

/** File name of each player found on this computer, or null when it is missing. */
export type ExternalPlayers = Record<ExternalPlayer, string | null>;

export interface ExternalLaunchRequest {
  player: ExternalPlayer;
  streamPath: string;
  title: string;
  startSec: number;
  room?: { server: string; name: string; username: string };
}

export async function getExternalPlayers(): Promise<ExternalPlayers | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<ExternalPlayers>('external_players');
  } catch {
    return null;
  }
}

export async function chooseExternalPlayer(player: ExternalPlayer): Promise<ExternalPlayers> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<ExternalPlayers>('choose_external_player', { player });
}

export async function launchExternalPlayer(request: ExternalLaunchRequest): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('launch_external_player', { request });
}

export interface ScreenshotSettings {
  saveToFolder: boolean;
  folder: string;
}

export async function getScreenshotSettings(): Promise<ScreenshotSettings | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<ScreenshotSettings>('screenshot_settings');
  } catch {
    return null;
  }
}

export async function setScreenshotSaving(enabled: boolean): Promise<ScreenshotSettings> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<ScreenshotSettings>('set_screenshot_saving', { enabled });
}

export async function chooseScreenshotFolder(): Promise<ScreenshotSettings> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<ScreenshotSettings>('choose_screenshot_folder');
}

/** Saves the PNG in the folder chosen in the desktop app. Null when saving is turned off. */
export async function saveScreenshotToFolder(png: Blob, fileName: string): Promise<string | null> {
  const { invoke } = await import('@tauri-apps/api/core');
  const bytes = new Uint8Array(await png.arrayBuffer());
  return invoke<string | null>('save_screenshot', bytes, {
    headers: { 'x-file-name': encodeURIComponent(fileName) },
  });
}
