import { useState } from 'react';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useAniListDisconnect } from '../../hooks/useAniListHistory';
import type { NotifyFn } from '../../hooks/useToasts';
import type { UserAccount } from '../../types';
import { AniListConnect } from './AniListConnect';
import { AniListHistoryRow } from './AniListHistoryRow';
import { removeMarksRequest } from './removeMarks';

interface AniListSectionProps {
  currentUser: UserAccount;
  onUpdateUser: (patch: Partial<UserAccount>) => void;
  onLibraryChanged: () => void;
  onNotify: NotifyFn;
}

export function AniListSection({
  currentUser,
  onUpdateUser,
  onLibraryChanged,
  onNotify,
}: AniListSectionProps) {
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);

  const { busy, disconnect, removeMarks } = useAniListDisconnect({
    onUpdateUser,
    onLibraryChanged,
    onNotify,
    onMarksLeft: (marked) => setQuestion(removeMarksRequest(marked, () => void removeMarks())),
  });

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
              type="button"
              disabled={busy}
              onClick={() => void disconnect()}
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
                onChange={(next) => onUpdateUser({ anilistAutoSync: next })}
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
