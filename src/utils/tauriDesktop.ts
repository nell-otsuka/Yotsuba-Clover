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
