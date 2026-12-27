/** The rows above the list of a collection that only show when they hold something. */
export interface HomeRows {
  watching: boolean;
  soon: boolean;
}

const STORAGE_KEY = 'yotsuba_home_rows';

function load(): Record<string, HomeRows | undefined> {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/**
 * What a collection had last time on this device, so the right rows keep their place. Missing
 * before the first visit.
 */
export function recallHomeRows(collectionId: string): HomeRows | undefined {
  return load()[collectionId];
}

export function rememberHomeRows(collectionId: string, rows: HomeRows): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...load(), [collectionId]: rows }));
  } catch {
    // Private windows can refuse storage
  }
}
