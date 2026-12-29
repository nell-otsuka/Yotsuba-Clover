import { useCallback, useEffect, useRef, useState } from 'react';
import { NO_ANSWER } from '../api/client';
import { downloadsApi } from '../api/downloadsApi';
import type { DownloadTitle } from '../types';
import { autoDownloadKeyOf } from '../utils/cards';
import type { NotifyFn } from './useToasts';

export interface AutoDownloads {
  /** False until the first answer. */
  isKnown: boolean;
  isOn: (title: DownloadTitle) => boolean;
  /** While the answer is on its way. */
  isChanging: (title: DownloadTitle) => boolean;
  toggle: (title: DownloadTitle) => void;
}

interface UseAutoDownloadsOptions {
  canUse: boolean;
  /** Read again whenever this becomes true, since Sonarr and Radarr can change it too. */
  isShown: boolean;
  notify: NotifyFn;
  onChanged: () => void;
}

/** Titles whose next releases are downloaded by themselves. Undefined for people who cannot change it. */
export function useAutoDownloads(options: UseAutoDownloadsOptions): AutoDownloads | undefined {
  const { canUse, isShown, notify, onChanged } = options;
  const [ids, setIds] = useState<ReadonlySet<string> | null>(null);
  const [changing, setChanging] = useState<ReadonlySet<string>>(new Set());
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    try {
      const { ids: found } = await downloadsApi.listAutomatic();
      if (seq === seqRef.current) setIds(new Set(found));
    } catch {
      // What was known before stays
    }
  }, []);

  useEffect(() => {
    if (canUse) {
      void load();
      return;
    }
    seqRef.current += 1;
    setIds(null);
  }, [canUse, isShown, load]);

  if (!canUse) return undefined;
  const own = ids ?? new Set<string>();

  const change = async (title: DownloadTitle) => {
    const key = autoDownloadKeyOf(title);
    const isOn = !own.has(key);
    const edit = (set: ReadonlySet<string>, isAdded: boolean) =>
      new Set(isAdded ? [...set, key] : [...set].filter((id) => id !== key));
    // An answer from before would show the old state again
    seqRef.current += 1;
    setChanging((set) => edit(set, true));
    try {
      await downloadsApi.setAutomatic(title, isOn);
      setIds((set) => edit(set ?? new Set(), isOn));
      onChanged();
    } catch (err) {
      notify('Could Not Change Download', err instanceof Error ? err.message : NO_ANSWER, 'warning');
    }
    setChanging((set) => edit(set, false));
  };

  return {
    isKnown: ids !== null,
    isOn: (title) => own.has(autoDownloadKeyOf(title)),
    isChanging: (title) => changing.has(autoDownloadKeyOf(title)),
    toggle: (title) => void change(title),
  };
}
