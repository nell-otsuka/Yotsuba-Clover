const STORAGE_KEY = 'yotsuba_video_quality';
export const ORIGINAL_QUALITY = 'original';

/** Kept per device: a phone away from home and a computer at home want different things. */
export function loadVideoQuality(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || ORIGINAL_QUALITY;
  } catch {
    return ORIGINAL_QUALITY;
  }
}

export function saveVideoQuality(id: string) {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private windows can refuse storage; the choice then lasts until reload
  }
}

/** The chosen quality, or Original for a video that is not offered in it. */
export function resolveVideoQuality(chosen: string, offered: { id: string }[]): string {
  return offered.some((q) => q.id === chosen) ? chosen : ORIGINAL_QUALITY;
}
