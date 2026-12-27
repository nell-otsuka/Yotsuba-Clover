import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { AniListHistoryOverview, AniListMatchQuery, anilistApi } from '../../api/anilistApi';
import { AniListMatchDialog } from '../../components/anilist/AniListMatchDialog';
import { ConfirmDialog, ConfirmRequest } from '../../components/modals/ConfirmDialog';
import { SettingRow } from '../../components/ui/SettingRow';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { NotifyFn } from '../../hooks/useToasts';
import { UserAccount } from '../../types';
import { countOf, describeHistory } from '../../utils/anilist';
import { formatSeason } from '../../utils/format';

interface AniListHistoryRowProps {
  currentUser: UserAccount;
  onUpdateUser: (userId: string, patch: Partial<UserAccount>) => void;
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
  const [overview, setOverview] = useState<AniListHistoryOverview | null>(null);
  const [saving, setSaving] = useState(false);
  const [question, setQuestion] = useState<ConfirmRequest | null>(null);
  const [choosing, setChoosing] = useState<AniListMatchQuery | null>(null);
  const [showsAll, setShowsAll] = useState(false);
  const requestRef = useRef(0);
  const isOn = currentUser.anilistHistory;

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
      onUpdateUser(currentUser.id, { anilistHistory: next });
      if (!next && !takeBack && overview?.marked) {
        setQuestion({
          title: 'Keep What Was Marked?',
          message: `${countOf(overview.marked, 'episode')} were marked as watched from AniList. What you watched here always stays.`,
          confirmLabel: 'Remove Marks',
          onConfirm: () => void save(false, true),
        });
      }
      if (next || takeBack) onLibraryChanged();
      await load();
    } catch (err) {
      onNotify(
        'Could Not Save',
        err instanceof Error ? err.message : 'AniList is unavailable',
        'warning'
      );
    } finally {
      setSaving(false);
    }
  };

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
          <p className="text-xs text-zinc-200">Which Entry Is It?</p>
          <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">
            Choose it once, then what you have seen is marked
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
