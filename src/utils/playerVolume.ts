export const PLAYER_VOLUME_STORAGE_KEY = 'yotsuba_player_volume';

export interface PlayerVolumeState {
  volume: number;
  muted: boolean;
}

export const DEFAULT_PLAYER_VOLUME: PlayerVolumeState = {
  volume: 82,
  muted: false,
};

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PLAYER_VOLUME.volume;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function loadPlayerVolume(storage?: Pick<Storage, 'getItem'> | null): PlayerVolumeState {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return DEFAULT_PLAYER_VOLUME;
  try {
    const raw = store.getItem(PLAYER_VOLUME_STORAGE_KEY);
    if (!raw) return DEFAULT_PLAYER_VOLUME;
    const parsed = JSON.parse(raw) as Partial<PlayerVolumeState>;
    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? clampVolume(parsed.volume)
        : DEFAULT_PLAYER_VOLUME.volume;
    const muted = typeof parsed.muted === 'boolean' ? parsed.muted : volume === 0;
    return { volume, muted };
  } catch {
    return DEFAULT_PLAYER_VOLUME;
  }
}

export function savePlayerVolume(
  state: PlayerVolumeState,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(
      PLAYER_VOLUME_STORAGE_KEY,
      JSON.stringify({
        volume: clampVolume(state.volume),
        muted: Boolean(state.muted),
      })
    );
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

/** In a watch party (`syncRate` set) the room decides the speed. */
export function resolvePlaybackRate(options: {
  selectedRate: number;
  isBoosted: boolean;
  syncRate: number | null;
}): number {
  if (options.syncRate !== null) return options.syncRate;
  if (options.isBoosted) return 2;
  return options.selectedRate;
}
