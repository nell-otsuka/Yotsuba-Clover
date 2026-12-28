import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { AniListMatchQuery } from '../../api/anilistApi';
import { useAniListSync } from '../../hooks/useAniListSync';
import { useLatchedPresence } from '../../hooks/usePresence';
import type { NotifyFn } from '../../hooks/useToasts';
import type { MediaItem } from '../../types';
import { buildAniListQuery } from '../../utils/anilist';
import { isMovieFormat } from '../../utils/format';
import { groupEpisodesBySeason, listSeen } from '../../utils/seasons';
import { isSeen } from '../../utils/watchAction';
import { CLOSE_BUTTON_CLASS } from '../ui/buttonClasses';
import { Z_CLASS } from '../ui/overlayClasses';
import { SelectMenu } from '../ui/SelectMenu';
import { ModalShell } from './ModalShell';

export interface RewatchRequest {
  /** With its episodes, for a series. */
  item: MediaItem;
  inMpv: boolean;
  /** Only this one, from its own page. */
  season?: number;
}

interface RewatchDialogProps {
  request: RewatchRequest | null;
  /** Whether AniList is told what is watched here. */
  aniListSyncs: boolean;
  /** Plays without starting a rewatch. */
  onJustPlay: (request: RewatchRequest) => void;
  onStart: (request: RewatchRequest, seasons: number[]) => void;
  onNotify: NotifyFn;
  onClose: () => void;
}

const ALL = 'all';
const NO_QUERY: AniListMatchQuery = { key: '', title: '', isMovie: false, season: 1, episode: 1 };

function computeRewatchPlan(shown: RewatchRequest | null, aniListSyncs: boolean, choice: string) {
  const groups = groupEpisodesBySeason(shown?.item.episodes);
  const only = shown?.season;
  const seen = listSeen(only === undefined ? groups : groups.filter((g) => g.seasonNum === only));
  const seasons = !shown || isMovieFormat(shown.item.format) ? [1] : seen.seasons;
  const isOnAniList = Boolean(aniListSyncs && shown?.item.category === 'anime' && seasons.length > 0);
  const offersPlay = only === undefined ? Boolean(shown && isSeen(shown.item)) : seen.isAll;
  const regular = groups.filter((g) => g.seasonNum > 0).length;
  const allLabel = seasons.length < regular ? 'All Watched Seasons' : 'All Seasons';
  const canChoose = seasons.length > 1 && !shown?.item.joined;
  const isKnown = canChoose && choice !== ALL && seasons.includes(Number(choice));
  const chosen = isKnown ? [Number(choice)] : seasons;
  return { groups, seasons, isOnAniList, offersPlay, allLabel, canChoose, isKnown, chosen };
}

export function RewatchDialog({
  request,
  aniListSyncs,
  onJustPlay,
  onStart,
  onNotify,
  onClose,
}: RewatchDialogProps) {
  const { shown, mounted, closing } = useLatchedPresence(request, 140);
  const [selection, setSelection] = useState({ request, choice: ALL });
  if (request !== selection.request) {
    setSelection({ request, choice: request ? ALL : selection.choice });
  }
  const choice = selection.choice;
  const startRef = useRef<HTMLButtonElement>(null);

  const plan = computeRewatchPlan(shown, aniListSyncs, choice);
  const { match } = useAniListSync({
    enabled: mounted && plan.isOnAniList,
    query:
      shown && plan.isOnAniList
        ? buildAniListQuery(shown.item, plan.groups, plan.seasons[0], 1)
        : NO_QUERY,
    autoSync: false,
    watchedPct: 0,
    fromCopy: true,
    onNotify,
  });

  if (!shown) return null;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={onClose}
      variant="center"
      ariaIds={{ labelledBy: 'rewatch-title', describedBy: 'rewatch-message' }}
      zIndexClass={Z_CLASS.dialog}
      panelClassName="w-full max-w-sm rounded-2xl border border-white/15 bg-surface-elevated p-5 shadow-2xl"
      initialFocusRef={startRef}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="rewatch-title" className="font-display text-base font-bold text-white">
          Start Rewatch?
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <p id="rewatch-message" className="mt-2 text-sm leading-relaxed text-zinc-300">
        A rewatch keeps its own progress from the beginning.
        {plan.offersPlay && ' Just Play starts the video without one.'}
        {plan.isOnAniList &&
          match?.entry?.status === 'COMPLETED' &&
          ' AniList is set to Rewatching.'}
      </p>
      {plan.canChoose && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-sm text-zinc-300">Seasons</span>
          <SelectMenu
            ariaLabel="Seasons to Rewatch"
            value={plan.isKnown ? choice : ALL}
            options={[
              { value: ALL, label: plan.allLabel },
              ...plan.seasons.map((season) => ({
                value: String(season),
                label: `Season ${season}`,
              })),
            ]}
            onChange={(next) => setSelection({ request, choice: next })}
          />
        </div>
      )}
      <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
        <button
          type="button"
          onClick={() => {
            onClose();
            if (plan.offersPlay) onJustPlay(shown);
          }}
          className="glass-pill h-10 rounded-xl px-4 text-xs font-medium text-zinc-200"
        >
          {plan.offersPlay ? 'Just Play' : 'Cancel'}
        </button>
        <button
          ref={startRef}
          type="button"
          disabled={closing}
          onClick={() => {
            onClose();
            onStart(shown, plan.chosen);
          }}
          className="bg-accent text-accent-fg h-10 rounded-xl px-4 text-xs font-semibold transition-colors"
        >
          Start Rewatch
        </button>
      </div>
    </ModalShell>
  );
}
