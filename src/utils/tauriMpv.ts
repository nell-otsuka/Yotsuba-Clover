export interface MpvPropertyEvent {
  event?: string;
  name?: string;
  data?: unknown;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function mpvLoad(opts: {
  url: string;
  startSec?: number;
  volume?: number;
  muted?: boolean;
  speed?: number;
  mpvPath?: string;
}): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('mpv_load', {
    url: opts.url,
    startSec: opts.startSec ?? 0,
    volume: opts.volume ?? 82,
    muted: opts.muted ?? false,
    speed: opts.speed ?? 1,
    mpvPath: opts.mpvPath || null,
  });
}

export async function mpvSetBounds(bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
}): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('mpv_set_bounds', bounds);
}

export async function mpvCommand(args: unknown[]): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('mpv_command', { args });
}

export async function mpvHide(): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('mpv_hide');
}

export async function listenMpvEvents(
  handler: (payload: MpvPropertyEvent) => void
): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<MpvPropertyEvent>('mpv://event', (event) => {
    if (event.payload) handler(event.payload);
  });
}

export async function toggleTauriFullscreen(): Promise<boolean> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  const isFs = await win.isFullscreen();
  await win.setFullscreen(!isFs);
  return !isFs;
}
