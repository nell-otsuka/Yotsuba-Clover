import type { RefObject } from 'react';
import { Check, Download } from 'lucide-react';
import type { MarkChoice } from '../../api/libraryApi';
import type { EpisodeItem, MediaItem } from '../../types';
import {
  episodeTitle,
  formatDurationMinutes,
  formatEpisodeLabel,
  formatReleaseDate,
} from '../../utils/format';
import { CARD_BUTTON_CLASS, CardCover, PlayIcon } from '../ui/CardCover';
import { CardMenu } from '../ui/CardMenu';
import { useContextMenuTrigger } from '../ui/contextMenuTrigger';
import { useMediaMenu } from '../ui/MediaMenuContext';
import { MetaLine } from '../ui/MetaLine';
import { getEpisodeDisplayState } from './episodeDisplayState';
import { listEpisodeMarks } from './markActions';

function EpisodeStatusLabel({
  ep,
  isPlaying,
  isStarted,
  isUpcoming,
  canPick,
  download,
  airDate,
  progressPct,
}: {
  ep: EpisodeItem;
  isPlaying: boolean;
  isStarted: boolean;
  isUpcoming: boolean;
  canPick: boolean;
  download: string | null;
  airDate: string;
  progressPct: number;
}) {
  if (isPlaying) return <span className="font-medium text-accent">Now Playing</span>;
  if (download) return <span className="font-medium tabular-nums text-zinc-200">{download}</span>;
  if (isUpcoming) {
    return <span>{airDate ? `Airs ${formatReleaseDate(ep.airDate, ep.airDate)}` : 'Not Released'}</span>;
  }
  if (canPick) {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
        <Download className="h-3 w-3" />
        Pick Release
      </span>
    );
  }
  if (!ep.downloaded) return <span>Not Installed</span>;
  if (isStarted) {
    return (
      <span className="font-medium text-zinc-200">
        {ep.durationMin > 0
          ? `${formatDurationMinutes(Math.max(1, Math.round(ep.durationMin * (1 - progressPct / 100))))} left`
          : `${Math.round(progressPct)}% watched`}
      </span>
    );
  }
  return null;
}

export interface EpisodeItemCardProps {
  item: MediaItem;
  ep: EpisodeItem;
  earlierEpisodes: EpisodeItem[];
  isCards: boolean;
  hasOverviews: boolean;
  isUpcoming: boolean;
  download: string | null;
  playback: { season?: number; episode?: number; pct?: number };
  startRef?: RefObject<HTMLDivElement | null>;
  onSelectEpisode: (ep: EpisodeItem, seasonNum: number) => void;
  onPickRelease?: (seasonNum: number, epNumber: number) => void;
  onMark?: (choice: MarkChoice) => void;
}

function EpisodeCardCover({
  item,
  ep,
  isCards,
  canPick,
  isPlaying,
  isWatched,
  progressPct,
}: {
  item: MediaItem;
  ep: EpisodeItem;
  isCards: boolean;
  canPick: boolean;
  isPlaying: boolean;
  isWatched: boolean;
  progressPct: number;
}) {
  const code = formatEpisodeLabel(item, ep, !isCards);
  return (
    <CardCover
      src={ep.still || item.backdrop || item.poster}
      className="aspect-video"
      progressPct={progressPct}
      actions={
        (canPick || (ep.downloaded && !isPlaying)) && (
          <span
            className={`bg-accent text-accent-fg ${CARD_BUTTON_CLASS} ${isCards ? '' : 'scale-75 hover:scale-[0.82]'}`}
          >
            {canPick ? <Download className="h-5 w-5" /> : <PlayIcon />}
          </span>
        )
      }
    >
      {(isWatched || canPick) && (
        <span className="absolute inset-0 bg-black/50 transition-opacity duration-300 group-hover:opacity-0" />
      )}
      <span
        className={`absolute flex items-center gap-1 rounded-md bg-black/80 font-semibold tabular-nums text-white ${
          isCards ? 'left-2 top-2 px-1.5 py-0.5 text-[10px]' : 'left-1 top-1 px-1 py-0.5 text-[9px]'
        }`}
      >
        {code}
        {ep.watched && <Check aria-label="Watched" className="h-3 w-3" strokeWidth={3} />}
      </span>
    </CardCover>
  );
}

function EpisodeCardText({
  ep,
  title,
  isCards,
  hasMenu,
  isPlaying,
  isStarted,
  isWatched,
  isUpcoming,
  canPick,
  download,
  airDate,
  progressPct,
}: {
  ep: EpisodeItem;
  title: string;
  isCards: boolean;
  hasMenu: boolean;
  isPlaying: boolean;
  isStarted: boolean;
  isWatched: boolean;
  isUpcoming: boolean;
  canPick: boolean;
  download: string | null;
  airDate: string;
  progressPct: number;
}) {
  const titleTone = isPlaying ? 'text-white' : isWatched ? 'text-zinc-400' : 'text-zinc-100';
  return (
    <>
      <span className={`flex min-w-0 items-center gap-1.5 ${hasMenu ? 'pr-7 pointer-coarse:pr-9' : ''}`}>
        <span
          className={`min-w-0 text-[13px] font-medium transition-colors group-hover:text-white ${isCards ? 'truncate' : 'line-clamp-2 leading-snug'} ${titleTone}`}
        >
          {title}
        </span>
        {ep.specialKind === 'recap' && (
          <span className="inline-flex shrink-0 items-center rounded-md border border-amber-400/30 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-amber-300">
            Recap
          </span>
        )}
      </span>
      <MetaLine tight className="mt-1 h-4 text-[11px] leading-4 text-zinc-500">
        <EpisodeStatusLabel ep={ep} isPlaying={isPlaying} isStarted={isStarted} isUpcoming={isUpcoming} canPick={canPick} download={download} airDate={airDate} progressPct={progressPct} />
        {ep.durationMin > 0 && !isStarted && <span>{formatDurationMinutes(ep.durationMin)}</span>}
        {isCards && airDate && !isUpcoming && <span>{formatReleaseDate(ep.airDate, ep.airDate)}</span>}
      </MetaLine>
    </>
  );
}

export function EpisodeItemCard(props: EpisodeItemCardProps) {
  const { item, ep, earlierEpisodes, isCards, hasOverviews, isUpcoming, download, playback, startRef, onSelectEpisode, onPickRelease, onMark } = props;
  const mediaMenu = useMediaMenu();
  const season = ep.season ?? 1;
  const display = getEpisodeDisplayState(ep, { playingSeason: playback.season, playingEpisode: playback.episode });
  const isPlaying = display.state === 'playing';
  const isWatched = display.state === 'watched';
  const airDate = ep.airDate ? ep.airDate.slice(0, 10) : '';
  const canPick = Boolean(onPickRelease) && !ep.downloaded && !ep.unlisted && !isUpcoming && !download;
  const menu = isCards && onMark && ep.downloaded ? listEpisodeMarks(ep, earlierEpisodes, onMark) : [];
  const title = episodeTitle(item, ep);
  const code = formatEpisodeLabel(item, ep, !isCards);
  const contextHandlers = useContextMenuTrigger(() => {
    const resolved = mediaMenu?.getEpisodeActions(item, ep, earlierEpisodes, {
      isPlaying,
      canPick,
      onSelectEpisode,
      onPickRelease,
      onMark,
    });
    if (!resolved) return null;
    return { ...resolved, title, subtitle: code === title ? undefined : code };
  });
  const progressPct = isPlaying ? (playback.pct ?? display.progressPct) : display.progressPct;
  const canActivate = ep.downloaded || canPick;
  const layoutClass = isCards ? '' : `flex items-center gap-3 p-2 transition-colors ${isPlaying ? 'bg-white/[0.09]' : 'hover:bg-white/[0.05]'}`;
  const cover = (
    <EpisodeCardCover item={item} ep={ep} isCards={isCards} canPick={canPick} isPlaying={isPlaying} isWatched={isWatched} progressPct={progressPct} />
  );
  const text = (
    <EpisodeCardText
      ep={ep}
      title={title}
      isCards={isCards}
      hasMenu={menu.length > 0}
      isPlaying={isPlaying}
      isStarted={display.state === 'in-progress'}
      isWatched={isWatched}
      isUpcoming={isUpcoming}
      canPick={canPick}
      download={download}
      airDate={airDate}
      progressPct={display.progressPct}
    />
  );

  return (
    <div {...contextHandlers} ref={startRef} className={`context-menu-target group relative shrink-0 ${isCards ? 'w-[248px] sm:w-[300px]' : ''}`}>
      <button
        type="button"
        disabled={!canActivate}
        aria-current={isPlaying ? 'true' : undefined}
        onClick={() => (ep.downloaded ? onSelectEpisode(ep, season) : onPickRelease?.(season, ep.number))}
        className={`block w-full rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:pointer-events-none ${canActivate ? '' : 'opacity-60'} ${layoutClass}`}
      >
        {isCards ? (
          <>
            {cover}
            <span className="mt-2.5 block px-0.5">
              {text}
              {hasOverviews && <span className="mt-1.5 line-clamp-2 h-8 text-[11px] leading-4 text-zinc-400">{ep.overview}</span>}
            </span>
          </>
        ) : (
          <>
            <span className="block w-28 shrink-0">{cover}</span>
            <span className="min-w-0 flex-1">{text}</span>
          </>
        )}
      </button>
      <CardMenu ariaLabel={`More actions for ${title}`} actions={menu} />
    </div>
  );
}
