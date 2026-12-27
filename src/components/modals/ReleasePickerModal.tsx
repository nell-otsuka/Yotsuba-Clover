import { useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { CLOSE_BUTTON_CLASS, SMALL_BUTTON_CLASS } from '../ui/buttonClasses';
import { usePresence } from '../../hooks/usePresence';
import { useReleaseSearch } from '../../hooks/useReleaseSearch';
import { ModalShell } from './ModalShell';
import { Download, MediaItem, SeasonChoice } from '../../types';
import {
  formatGB,
  isEpisodeDownloading,
  isReplacingRelease,
  isSameTitle,
  listSeasonDownloads,
  nameSeason,
} from '../../utils/downloads';
import { formatSeason, isMovieFormat, localTodayIso, shownNumber } from '../../utils/format';
import {
  describeMissingSpace,
  explainNoBest,
  filterChoices,
  findBestChoice,
  listChoices,
  listChosen,
  ReleaseChoice,
  ReleasePick,
} from '../../utils/releaseChoices';
import {
  formatInstalledSize,
  getInstalledSizeGB,
  holdsEpisode,
  NO_FILTERS,
} from '../../utils/releases';
import {
  describeInstalled,
  findNextSeason,
  groupEpisodesBySeason,
  listAiredEpisodes,
  listOutSpecials,
  listMissing,
} from '../../utils/seasons';
import { EpisodeChooser } from '../releases/EpisodeChooser';
import { RecommendedRelease } from '../releases/RecommendedRelease';
import { ReleaseFilterBar } from '../releases/ReleaseFilterBar';
import { ReleaseRow } from '../releases/ReleaseRow';
import { ReleaseSkeleton } from '../releases/ReleaseSkeleton';
import { SearchSites } from '../releases/SearchSites';
import { MediaImage } from '../ui/MediaImage';
import { MetaLine } from '../ui/MetaLine';
import { SelectMenu } from '../ui/SelectMenu';

export interface ReleasePickerRequest {
  item: MediaItem;
  /** Without one, the first season that is not complete is shown. */
  season?: number | 'all';
  /** Without one, everything that is missing of the season is shown. */
  episode?: number;
  /** This download goes for the new release, so its episodes are picked again. */
  instead?: Download;
}

interface PickerProps {
  downloads: Download[];
  freeGB: number | null;
  onClose: () => void;
  onPick: (item: MediaItem, season: SeasonChoice, picks: ReleasePick[]) => void;
}

interface ReleasePickerModalProps extends PickerProps {
  request: ReleasePickerRequest | null;
}

export function ReleasePickerModal({ request, ...props }: ReleasePickerModalProps) {
  const lastRequest = useRef(request);
  if (request) lastRequest.current = request;
  const { mounted, closing } = usePresence(Boolean(request), 140);
  if (!lastRequest.current) return null;

  const shown = lastRequest.current;
  const pickerKey = `${shown.item.id}:${shown.season ?? 'default'}:${shown.episode ?? ''}`;

  return (
    <ModalShell
      mounted={mounted}
      closing={closing}
      onClose={props.onClose}
      variant="fullscreen"
      ariaLabelledBy="release-picker-title"
      panelClassName="flex h-full w-full max-w-3xl flex-col overflow-hidden border-white/15 bg-[#111117] shadow-2xl sm:h-[min(88dvh,780px)] sm:rounded-2xl sm:border"
    >
      <ReleasePicker key={pickerKey} {...props} request={shown} />
    </ModalShell>
  );
}

function ReleasePicker({
  request: { item, season: requestedSeason, episode: requestedEpisode, instead },
  downloads,
  freeGB,
  onClose,
  onPick,
}: PickerProps & { request: ReleasePickerRequest }) {
  const seasons = groupEpisodesBySeason(item.episodes);
  const validRequestedSeason =
    requestedSeason === 'all' || seasons.some((s) => s.seasonNum === requestedSeason)
      ? requestedSeason
      : undefined;
  const [season, setSeason] = useState<SeasonChoice>(() =>
    isMovieFormat(item.format)
      ? null
      : (validRequestedSeason ?? findNextSeason(seasons) ?? seasons[0]?.seasonNum ?? 1)
  );
  const [chosenEpisode, setChosenEpisode] = useState<number | null>(requestedEpisode ?? null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [opened, setOpened] = useState<ReleaseChoice | null>(null);
  const running = listSeasonDownloads(
    downloads.filter((d) => isSameTitle(d, item) && d.id !== instead?.id),
    season
  );
  const runningIds = running.flatMap((d) => d.torrentHashes);

  // Everything that is out, or only one of them
  const isSpecials = season === 0;
  const group = seasons.find((s) => s.seasonNum === season);
  const today = localTodayIso();
  const aired = group && (isSpecials ? listOutSpecials : listAiredEpisodes)(group, today);
  const isAiring = Boolean(aired) && !isSpecials;
  const out = group ? (aired ?? group.episodes) : [];
  const outNumbers = out.map((e) => e.number);
  const missing = listMissing(out, (n) => isEpisodeDownloading(running, n));
  const episode =
    outNumbers.length === 1
      ? outNumbers[0]
      : chosenEpisode !== null && outNumbers.includes(chosenEpisode)
        ? chosenEpisode
        : null;
  const again =
    instead && instead.season === season && !instead.alsoSeasons
      ? outNumbers.filter((n) => instead.episodes.some((e) => e.number === n))
      : [];
  // What is installed already is only downloaded again when nothing else is left
  const wanted =
    episode !== null
      ? [episode]
      : again.length > 0
        ? again
        : outNumbers.length > 0
          ? missing.length > 0
            ? missing
            : outNumbers
          : null;
  const { releases, isSearching, needsSubtitles, error, ...search } = useReleaseSearch(
    item,
    season,
    isSpecials ? (episode !== null ? [episode] : outNumbers) : undefined
  );
  const isReplacingTarget =
    season === null
      ? item.libraryStatus === 'ready'
      : isReplacingRelease(item, season, episode !== null ? [episode] : null);
  const installedGB = isReplacingTarget ? getInstalledSizeGB(item, season) : null;
  const choices = listChoices(releases, {
    season,
    wanted,
    isEverything: !isAiring && wanted?.length === outNumbers.length,
    freeGB,
    measureOld: (episodes) =>
      (getInstalledSizeGB(item, season, episodes) ?? 0) +
      (again.length > 0 || season === null ? (instead?.sizeGB ?? 0) : 0),
  });
  const best = findBestChoice(choices);
  const rows = filterChoices(choices, filters);
  const isComing = (choice: ReleaseChoice) => {
    const episodes = listChosen(choice);
    return (
      runningIds.includes(choice.id) &&
      (!episodes || episodes.every((n) => isEpisodeDownloading(running, n)))
    );
  };
  const isReplacing = (choice: ReleaseChoice) =>
    isReplacingRelease(item, season, listChosen(choice));
  const canChoose = ({ picks }: ReleaseChoice) =>
    typeof season === 'number' &&
    (picks.length > 1 || outNumbers.filter((n) => holdsEpisode(picks[0].release, n)).length > 1);
  const seasonOptions = [
    { value: 'all', label: 'All Seasons' },
    ...seasons.map((s) => ({
      value: String(s.seasonNum),
      // Releases go by the season, also when its episodes count on here
      label: `${formatSeason(s.seasonNum)}${item.joined?.[s.seasonNum] ? `, ${nameSeason(item, s.seasonNum)}` : ''}${describeInstalled(s)}`,
    })),
  ];
  // The counts do not fit on the closed menu
  const seasonLabel = typeof season === 'number' ? formatSeason(season) : undefined;
  const changeSeason = (value: string) => {
    setSeason(value === 'all' ? value : Number(value));
    setChosenEpisode(null);
  };
  const showsEpisodes = outNumbers.length > 1;
  const canChooseEpisodes = typeof season === 'number' && showsEpisodes && episode === null;
  const episodeOptions = [
    { value: 'all', label: isAiring || isSpecials ? 'All Available' : 'All Episodes' },
    ...out.map((e) => ({
      value: String(e.number),
      label: isSpecials ? `${e.number}. ${e.title}` : `Episode ${shownNumber(item, e.number, e.season)}`,
    })),
  ];
  const changeEpisode = (value: string) => setChosenEpisode(value === 'all' ? null : Number(value));
  const pick = (choice: ReleaseChoice) => onPick(item, season, choice.picks);

  return (
    <>
      <header className="border-b border-white/[0.08] px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-3">
          <MediaImage
            src={item.poster}
            className="h-12 w-8 shrink-0 rounded-md border border-white/10"
          />
          <div className="min-w-0 flex-1">
            <h2
              id="release-picker-title"
              className="truncate font-display text-base font-bold text-white"
            >
              {item.title}
            </h2>
            <div className="mt-0.5 flex gap-x-2.5 text-xs text-zinc-400 max-sm:flex-col">
              <span className="shrink-0">Pick Release</span>
              <MetaLine tight className="h-4 tabular-nums">
                {isReplacingTarget && (
                  <span className="text-zinc-200">{formatInstalledSize(installedGB)}</span>
                )}
                {freeGB !== null && `${formatGB(freeGB)} Free`}
              </MetaLine>
            </div>
          </div>
          <div
            className={`hidden min-w-0 items-center gap-2 [&>div]:max-w-44 ${opened ? '' : 'sm:flex'}`}
          >
            {seasons.length > 1 && (
              <SelectMenu
                ariaLabel="Season"
                value={String(season)}
                valueLabel={seasonLabel}
                options={seasonOptions}
                onChange={changeSeason}
              />
            )}
            {showsEpisodes && (
              <SelectMenu
                ariaLabel={isSpecials ? 'Special' : 'Episode'}
                value={episode === null ? 'all' : String(episode)}
                options={episodeOptions}
                onChange={changeEpisode}
              />
            )}
          </div>
          <button
            type="button"
            onClick={search.searchAgain}
            disabled={isSearching}
            hidden={Boolean(opened)}
            aria-label="Search Again"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-zinc-400 transition-colors hover:text-white sm:hidden"
          >
            <RefreshCw className={`h-4 w-4 ${isSearching ? 'animate-spin' : ''}`} />
          </button>
          <button type="button" onClick={onClose} aria-label="Close" className={CLOSE_BUTTON_CLASS}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {!opened && (seasons.length > 1 || showsEpisodes) && (
          <div
            className={`mt-3 grid gap-2 sm:hidden ${seasons.length > 1 && showsEpisodes ? 'grid-cols-2' : 'grid-cols-1'}`}
          >
            {seasons.length > 1 && (
              <SelectMenu
                ariaLabel="Season"
                fullWidth
                align="left"
                value={String(season)}
                valueLabel={seasonLabel}
                options={seasonOptions}
                onChange={changeSeason}
              />
            )}
            {showsEpisodes && (
              <SelectMenu
                ariaLabel={isSpecials ? 'Special' : 'Episode'}
                fullWidth
                value={episode === null ? 'all' : String(episode)}
                options={episodeOptions}
                onChange={changeEpisode}
              />
            )}
          </div>
        )}
      </header>

      {opened && typeof season === 'number' && (
        <EpisodeChooser
          key={opened.id}
          item={item}
          season={season}
          choice={opened}
          running={running}
          freeGB={freeGB}
          onBack={() => setOpened(null)}
          onPick={(picks) => onPick(item, season, picks)}
        />
      )}

      {/* On phones everything below the title scrolls as one page, so the list gets the whole screen */}
      <div
        hidden={Boolean(opened)}
        className="flex min-h-0 flex-1 flex-col cramped:block cramped:overflow-y-auto cramped:overscroll-contain"
      >
        <div className="flex flex-col gap-3 border-b border-white/[0.08] px-4 py-3 max-sm:border-b-0 max-sm:pb-0 sm:px-5">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <SearchSites sites={search.sites} isSearching={isSearching} />
            {search.canShowNow ? (
              <button
                onClick={search.showResultsNow}
                className="glass-pill h-8 shrink-0 rounded-xl px-3 text-xs font-medium text-zinc-200"
              >
                Show Results
              </button>
            ) : isSearching ? (
              <span className="shrink-0 text-xs tabular-nums text-zinc-400">
                {search.elapsedSeconds} s
              </span>
            ) : (
              <button
                onClick={search.searchAgain}
                className="glass-pill hidden h-8 shrink-0 items-center gap-1.5 rounded-xl px-3 sm:inline-flex text-xs font-medium text-zinc-200"
              >
                <RefreshCw className="h-3 w-3" />
                Search Again
              </button>
            )}
          </div>

          {!error && isSearching && <ReleaseSkeleton isBest hasEpisodes={canChooseEpisodes} />}
          {!isSearching && !error && choices.length > 0 && (
            <RecommendedRelease
              choice={best}
              joined={item.joined}
              season={season}
              needsSubtitles={needsSubtitles}
              isDownloading={best ? isComing(best) : false}
              isReplacing={best ? isReplacing(best) : false}
              note={describeMissingSpace(choices, best)}
              reason={explainNoBest(choices)}
              onChoose={best && canChoose(best) ? setOpened : undefined}
              onPick={pick}
            />
          )}

          <ReleaseFilterBar
            filters={filters}
            needsSubtitles={needsSubtitles}
            onChange={setFilters}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable] px-4 py-3 cramped:overflow-visible sm:px-5 pointer-fine:sm:pr-3.5">
          <p role="status" className="sr-only">
            {isSearching ? 'Searching' : `${choices.length} releases found`}
          </p>
          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
            >
              {error}
            </p>
          ) : isSearching ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <ReleaseSkeleton key={i} hasEpisodes={canChooseEpisodes} />
              ))}
            </div>
          ) : rows.length > 0 ? (
            <ul className="flex flex-col gap-2" aria-label="Releases">
              {rows.map((choice) => (
                <li key={choice.id}>
                  <ReleaseRow
                    choice={choice}
                    joined={item.joined}
                    season={season}
                    needsSubtitles={needsSubtitles}
                    isDownloading={isComing(choice)}
                    isReplacing={isReplacing(choice)}
                    onChoose={canChoose(choice) ? setOpened : undefined}
                    onPick={pick}
                  />
                </li>
              ))}
            </ul>
          ) : choices.length > 0 ? (
            <div className="flex flex-col items-center gap-3 py-10">
              <p className="text-sm text-zinc-300">No release matches these filters</p>
              <button onClick={() => setFilters(NO_FILTERS)} className={SMALL_BUTTON_CLASS}>
                Reset Filters
              </button>
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-zinc-300">
              {search.sites.length > 0 && search.sites.every((s) => s.state === 'failed')
                ? 'No site answered. Search again in a minute.'
                : season === 'all'
                  ? 'No release holds every season'
                  : `No release found for ${
                      season === null
                        ? 'this movie'
                        : isSpecials
                          ? episode === null
                            ? 'these specials'
                            : 'this special'
                          : episode === null
                            ? `Season ${season}`
                            : `Episode ${shownNumber(item, episode, Number(season))}`
                    }`}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
