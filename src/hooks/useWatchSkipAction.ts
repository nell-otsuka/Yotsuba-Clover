import { useMemo } from 'react';
import type { EpisodeItem, MediaItem } from '../types';
import { formatEpisodeLabel } from '../utils/format';
import type { SkipKind, SkipRanges } from '../utils/skipSegments';

export interface WatchSkipAction {
  kind: 'recap' | 'intro' | 'outro' | 'unskip' | 'continue';
  label: string;
  onClick: () => void;
}

interface ResolveSkipActionParams {
  item: MediaItem;
  hasEnded: boolean;
  nextEpObj: EpisodeItem | null;
  continueEp: EpisodeItem | null;
  /** What comes after the last episode. */
  sequel?: { title: string; onOpen: () => void };
  endsRewatch: boolean;
  activeSegment: SkipKind | null;
  skipRanges: SkipRanges;
  outroEndsVideo: boolean;
  canUnskip: boolean;
  lastSkip: { kind: SkipKind; fromSec: number; toSec: number } | null;
  onSelectEpisode: (ep: number, season: number) => void;
  onSkipSegment: (kind: SkipKind) => void;
  onUnskip: () => void;
}

function resolveSegmentAction(p: ResolveSkipActionParams): WatchSkipAction | null {
  const { activeSegment, skipRanges, outroEndsVideo, nextEpObj, onSkipSegment } = p;
  if (activeSegment === 'recap' && skipRanges.recap) {
    return { kind: 'recap', label: 'Skip Recap', onClick: () => onSkipSegment('recap') };
  }
  if (activeSegment === 'intro' && skipRanges.intro) {
    return { kind: 'intro', label: 'Skip Opening', onClick: () => onSkipSegment('intro') };
  }
  if (activeSegment === 'outro' && skipRanges.outro) {
    return {
      kind: 'outro',
      label: outroEndsVideo && nextEpObj ? 'Next Episode' : 'Skip Ending',
      onClick: () => onSkipSegment('outro'),
    };
  }
  return null;
}

function resolveSkipAction(p: ResolveSkipActionParams): WatchSkipAction | null {
  const goOn = p.nextEpObj ?? p.continueEp;
  if (goOn && p.hasEnded) {
    const isNext = goOn === p.nextEpObj && !p.endsRewatch;
    const label = isNext ? 'Next Episode' : `Watch ${formatEpisodeLabel(p.item, goOn)}`;
    return { kind: 'continue', label, onClick: () => p.onSelectEpisode(goOn.number, goOn.season ?? 1) };
  }
  if (p.sequel && p.hasEnded && !p.item.rewatch) {
    return { kind: 'continue', label: `Watch ${p.sequel.title}`, onClick: p.sequel.onOpen };
  }
  const seg = resolveSegmentAction(p);
  if (seg) return seg;
  if (p.canUnskip && p.lastSkip) {
    const k = p.lastSkip.kind;
    const label = k === 'recap' ? 'Watch Recap' : k === 'intro' ? 'Watch Opening' : 'Watch Ending';
    return { kind: 'unskip', label, onClick: p.onUnskip };
  }
  return null;
}

export function useResolvedSkipAction(p: ResolveSkipActionParams): WatchSkipAction | null {
  const {
    item, hasEnded, nextEpObj, continueEp, sequel, endsRewatch, activeSegment, skipRanges,
    outroEndsVideo, canUnskip, lastSkip, onSelectEpisode, onSkipSegment, onUnskip,
  } = p;
  return useMemo(
    () =>
      resolveSkipAction({
        item, hasEnded, nextEpObj, continueEp, sequel, endsRewatch, activeSegment, skipRanges,
        outroEndsVideo, canUnskip, lastSkip, onSelectEpisode, onSkipSegment, onUnskip,
      }),
    [
      item, hasEnded, nextEpObj, continueEp, sequel, endsRewatch, activeSegment, skipRanges,
      outroEndsVideo, canUnskip, lastSkip, onSelectEpisode, onSkipSegment, onUnskip,
    ]
  );
}
