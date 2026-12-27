import type { AniListEntry } from '../api/anilistApi';

type Entry = AniListEntry | null;

interface EntrySaverOptions {
  saved: Entry;
  save: (entry: Entry) => Promise<Entry>;
  /** Called with every change right away, and with what is really saved afterwards. */
  onShown: (entry: Entry) => void;
  onFailed: (err: unknown) => void;
  /** Once, after the editor is closed and everything is saved. Not when nothing changed. */
  onDone: () => void;
}

/** Several taps on a button are saved together. */
const SAVE_DELAY_MS = 600;

/** Shows changes of an entry right away, saves them one after the other, and takes back failures. */
export function createEntrySaver({ saved, save, onShown, onFailed, onDone }: EntrySaverOptions) {
  let known = saved;
  let wanted: { entry: Entry } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isSaving = false;
  let isClosed = false;
  let hasChanged = false;

  const flush = async () => {
    clearTimeout(timer);
    if (isSaving) return;
    isSaving = true;
    while (wanted) {
      const { entry }: { entry: Entry } = wanted;
      wanted = null;
      try {
        known = await save(entry);
        hasChanged = true;
        if (!wanted) onShown(known);
      } catch (err) {
        wanted = null;
        onShown(known);
        onFailed(err);
      }
    }
    isSaving = false;
    if (!isClosed || !hasChanged) return;
    hasChanged = false;
    onDone();
  };

  return {
    change(entry: Entry) {
      isClosed = false;
      wanted = { entry };
      onShown(entry);
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    close() {
      isClosed = true;
      void flush();
    },
  };
}
