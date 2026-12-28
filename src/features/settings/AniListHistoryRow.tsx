import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { AniListMatchQuery } from '../../api/anilistApi';
import { AniListMatchDialog } from '../../components/anilist/AniListMatchDialog';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { useAniListHistory } from '../../hooks/useAniListHistory';
import type { NotifyFn } from '../../hooks/useToasts';
import type { UserAccount } from '../../types';
import { describeHistory } from '../../utils/anilist';
import { formatSeason } from '../../utils/format';
import { removeMarksRequest } from './removeMarks';

interface AniListHistoryRowProps {
  currentUser: UserAccount;
  onUpdateUser: (patch: Partial<UserAccount>) => void;
  onLibraryChanged: () => void;
  onNotify: NotifyFn;
}

const SHOWN_FIRST = 5;

export function AniListHistoryRow({
  currentUser,
  onUpdateUser,
  onLibraryChanged,
  onNotify,
}: AniListHistoryRowProps) {
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);
  const [choosing, setChoosing] = useState<AniListMatchQuery | null>(null);
  const [showsAll, setShowsAll] = useState(false);
  const isOn = currentUser.anilistHistory;

  const { overview, saving, load, save } = useAniListHistory({
    onUpdateUser,
    onLibraryChanged,
    onNotify,
    onMarksLeft: (marked) =>
      setQuestion(removeMarksRequest(marked, () => void save(false, true))),
  });

  const unsure = isOn ? (overview?.unsure ?? []) : [];

  return (
    <>
      <SettingRow title="Use My AniList History" help={describeHistory(overview, isOn)}>
        <ToggleSwitch
          checked={isOn}
          disabled={saving}
          onChange={(next) => void save(next)}
          ariaLabel="Use My AniList History"
        />
      </SettingRow>
      {unsure.length > 0 && (
        <div className="px-4 py-3">
          <p className="text-xs text-zinc-200">Not Found on AniList</p>
          <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">
            Choose the right one to mark what you have watched
          </p>
          <ul className="-mx-2 mt-2">
            {(showsAll ? unsure : unsure.slice(0, SHOWN_FIRST)).map((query) => (
              <li key={query.key}>
                <button
                  type="button"
                  onClick={() => setChoosing(query)}
                  className="flex min-h-9 w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-200 transition-colors hover:bg-white/[0.05] hover:text-white pointer-coarse:min-h-11"
                >
                  <span className="min-w-0">
                    <span className="block truncate">{query.title}</span>
                    {!query.isMovie && (
                      <span className="block text-[11px] text-zinc-500">
                        {formatSeason(query.season)}
                      </span>
                    )}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" />
                </button>
              </li>
            ))}
          </ul>
          {!showsAll && unsure.length > SHOWN_FIRST && (
            <button
              type="button"
              onClick={() => setShowsAll(true)}
              className="mt-1 text-[11px] font-medium text-zinc-400 transition-colors hover:text-white"
            >
              Show All {unsure.length}
            </button>
          )}
        </div>
      )}
      <ConfirmDialog request={question} onClose={() => setQuestion(null)} />
      <AniListMatchDialog
        query={choosing}
        onClose={() => {
          setChoosing(null);
          void load();
        }}
        onMatched={onLibraryChanged}
        onNotify={onNotify}
      />
    </>
  );
}
