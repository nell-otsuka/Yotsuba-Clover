import { useCallback, useEffect, useRef, useState } from 'react';
import { anilistApi } from '../api/anilistApi';
import type { AniListHistoryOverview } from '../api/anilistApi';
import type { UserAccount } from '../types';
import { ApiError, errorText, NO_ANSWER } from '../utils/apiError';
import type { NotifyFn } from './useToasts';

interface AniListHistoryArgs {
  onUpdateUser: (patch: Partial<UserAccount>) => void;
  onLibraryChanged: () => void;
  onNotify: NotifyFn;
  /** The history is not used anymore, but this many episodes are still marked because of it. */
  onMarksLeft: (marked: number) => void;
}

/** What the AniList list of the user marks as watched here, and the switch for it. */
export function useAniListHistory({
  onUpdateUser,
  onLibraryChanged,
  onNotify,
  onMarksLeft,
}: AniListHistoryArgs) {
  const [overview, setOverview] = useState<AniListHistoryOverview | null>(null);
  const [saving, setSaving] = useState(false);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const next = await anilistApi.getHistory();
      if (request === requestRef.current) setOverview(next);
    } catch {
      // The switch still works, only the numbers are missing
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  const save = async (next: boolean, takeBack = false) => {
    setSaving(true);
    try {
      await anilistApi.setHistory(next, takeBack);
      onUpdateUser({ anilistHistory: next });
      if (!next && !takeBack && overview?.marked) onMarksLeft(overview.marked);
      if (next || takeBack) onLibraryChanged();
      await load();
    } catch (err) {
      onNotify('Could Not Save Setting', errorText(err, 'AniList does not answer'), 'warning');
    } finally {
      setSaving(false);
    }
  };

  return { overview, saving, load, save };
}

/** Disconnects AniList, and removes what its history marked if the user wants that. */
export function useAniListDisconnect({
  onUpdateUser,
  onLibraryChanged,
  onNotify,
  onMarksLeft,
}: AniListHistoryArgs) {
  const [busy, setBusy] = useState(false);

  const removeMarks = async () => {
    try {
      await anilistApi.setHistory(false, true);
      onLibraryChanged();
    } catch (err) {
      onNotify('Could Not Remove Marks', errorText(err, NO_ANSWER), 'warning');
    }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      // Cannot be asked anymore once it is disconnected
      const marked = await anilistApi.getHistory().then(
        (history) => history.marked,
        () => 0
      );
      await anilistApi.disconnect();
      onUpdateUser({ anilistConnected: false, anilistUsername: undefined, anilistHistory: false });
      if (marked > 0) onMarksLeft(marked);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        onUpdateUser({ anilistConnected: false, anilistUsername: undefined });
        return;
      }
      onNotify('Could Not Disconnect AniList', errorText(err, NO_ANSWER), 'warning');
    } finally {
      setBusy(false);
    }
  };

  return { busy, disconnect, removeMarks };
}
