export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function isTauriFullscreen(): Promise<boolean> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().isFullscreen();
}

export async function setTauriFullscreen(fullscreen: boolean): Promise<void> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().setFullscreen(fullscreen);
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

/** File name of MPV as found on this computer, or null when it is missing. */
export interface ExternalPlayers {
  mpv: string | null;
}

export interface ExternalLaunchRequest {
  streamPath: string;
  title: string;
  startSec: number;
  isAnime?: boolean;
  subtitlesOff?: boolean;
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

// Desktop apps up to 0.4.0 also launch Syncplay, so they need to be told which player
export async function chooseExternalPlayer(): Promise<ExternalPlayers> {
  return invokeDesktop<ExternalPlayers>('choose_external_player', { player: 'mpv' });
}

export async function launchExternalPlayer(request: ExternalLaunchRequest): Promise<void> {
  return invokeDesktop<void>('launch_external_player', {
    request: { ...request, player: 'mpv' },
  });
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

// MPV as the screen for the app

export interface MpvOpenRequest {
  streamPath: string;
  title: string;
  startSec: number;
  inRoom: boolean;
  paused?: boolean;
  isAnime?: boolean;
  subtitlesOff?: boolean;
}

export interface MpvState {
  position: number;
  paused: boolean;
  speed?: number;
  /** Seeking or waiting for the network, so the position is not moving. */
  loading: boolean;
  ended: boolean;
}

export interface MpvChange {
  seek?: number;
  paused?: boolean;
  speed?: number;
}

async function invokeDesktop<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

export const mpvScreen = {
  open: (request: MpvOpenRequest) => invokeDesktop<void>('mpv_open', { request }),
  /** Null once the MPV window has been closed. */
  state: () => invokeDesktop<MpvState | null>('mpv_state'),
  apply: (change: MpvChange) => invokeDesktop<void>('mpv_apply', { change }),
  showText: (text: string) => invokeDesktop<void>('mpv_show_text', { text }),
  close: () => invokeDesktop<void>('mpv_close'),
};
