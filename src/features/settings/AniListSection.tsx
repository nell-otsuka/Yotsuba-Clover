import { useState } from 'react';
import {
  disconnectAniList,
  getAniListHistory,
  setAniListHistory,
} from '../../hooks/useAniListAccount';
import { ApiError } from '../../utils/apiError';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import type { NotifyFn } from '../../hooks/useToasts';
import type { UserAccount } from '../../types';
import { AniListConnect } from './AniListConnect';
import { AniListHistoryRow } from './AniListHistoryRow';
import { removeMarksRequest } from './removeMarks';

interface AniListSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
  onLibraryChanged: () => void;
  onNotify: NotifyFn;
}

export function AniListSection({
  currentUser,
  onUpdateUser,
  onLibraryChanged,
  onNotify,
}: AniListSectionProps) {
  const [busy, setBusy] = useState(false);

  const [question, setQuestion] = useState<ConfirmRequest | null>(null);

  const removeMarks = async () => {
    try {
      await setAniListHistory(false, true);
      onLibraryChanged();
    } catch (err) {
      onNotify(
        'Could Not Remove Marks',
        err instanceof Error ? err.message : 'Yotsuba does not answer',
        'warning'
      );
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    try {
      // Cannot be asked anymore once it is disconnected
      const marked = await getAniListHistory().then(
        (history) => history.marked,
        () => 0
      );
      await disconnectAniList();
      onUpdateUser(currentUser.id, {
        anilistConnected: false,
        anilistUsername: undefined,
        anilistHistory: false,
      });
      if (marked > 0) setQuestion(removeMarksRequest(marked, () => void removeMarks()));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        onUpdateUser(currentUser.id, {
          anilistConnected: false,
          anilistUsername: undefined,
        });
        return;
      }
      onNotify(
        'Could Not Disconnect AniList',
        err instanceof Error ? err.message : 'Yotsuba does not answer',
        'warning'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="glass-panel flex flex-col gap-5 rounded-2xl p-5">
      {!currentUser.anilistConnected ? (
        <>
          <p className="text-xs text-zinc-400">
            Keeps your anime list on AniList up to date with what you watch here.
          </p>
          <AniListConnect
            currentUser={currentUser}
            onUpdateUser={onUpdateUser}
            onNotify={onNotify}
          />
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span className="font-semibold text-white">@{currentUser.anilistUsername}</span>
              <span className="text-[11px] text-zinc-500">Connected</span>
            </div>
            <button
              disabled={busy}
              onClick={() => void handleDisconnect()}
              className="h-8 rounded-xl border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-zinc-300 transition-colors hover:border-red-400/35 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-50"
            >
              Disconnect
            </button>
          </div>

          <div className="flex flex-col divide-y divide-white/[0.06] rounded-xl border border-white/[0.07] bg-white/[0.02]">
            <SettingRow
              title="Update Progress Automatically"
              help="When you finish an episode or movie"
            >
              <ToggleSwitch
                checked={currentUser.anilistAutoSync}
                onChange={(next) => onUpdateUser(currentUser.id, { anilistAutoSync: next })}
                ariaLabel="Update Progress Automatically"
              />
            </SettingRow>
            <AniListHistoryRow
              currentUser={currentUser}
              onUpdateUser={onUpdateUser}
              onLibraryChanged={onLibraryChanged}
              onNotify={onNotify}
            />
          </div>
        </>
      )}
      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
    </section>
  );
}
