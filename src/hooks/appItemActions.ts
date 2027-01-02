import type { MarkChoice } from '../api/libraryApi';
import type { Download, DownloadTitle, EpisodeItem, MediaItem, SeasonChoice, UserAccount, UserRole } from '../types';
import { findOwner } from '../utils/cards';
import { findSaveFolder } from '../utils/collections';
import {
  cancelDownloadRequest,
  deleteAccountRequest,
  deleteSeasonRequest,
  deleteTitleRequest,
  makeAdminRequest,
  markNotWatchedRequest,
  reconnectVpnRequest,
  replaceReleaseRequest,
} from '../utils/confirmations';
import {
  isEpisodeDownloading,
  isReplacingRelease,
  isSameTitle,
  itemFromDownload,
  listSeasonDownloads,
} from '../utils/downloads';
import { isMovieFormat } from '../utils/format';
import { isCounted } from '../utils/seasons';
import type { ReleasePick } from '../utils/releaseChoices';
import type { AppDataState } from './useAppData';
import type { AppModalsState } from './useAppModals';
import type { AppWatchActions } from './useAppWatchActions';
import type { ArtworkUpdatedPayload } from './useArtworkPicker';
import type { NotifyFn } from './useToasts';

function buildConfirmActions(data: AppDataState, modals: AppModalsState) {
  const { setConfirmRequest } = modals;
  const { changeUserRole, createUser, deleteUser } = data.accounts;

  const askDeleteTitle = (item: MediaItem) =>
    setConfirmRequest(deleteTitleRequest(item, () => data.library.deleteTitle(item)));

  const askDeleteSeason = (item: MediaItem, seasonNum: number) =>
    setConfirmRequest(
      deleteSeasonRequest(item, seasonNum, () => data.library.deleteSeason(item, seasonNum))
    );

  const askToMark = (item: MediaItem, choice: MarkChoice) => {
    const isMarked = (e: EpisodeItem) => {
      const season = e.season ?? 1;
      const isChosen = choice.season === undefined ? isCounted(e) : season === choice.season;
      return isChosen && e.downloaded && Boolean(e.watched || e.progressPct);
    };
    const isWholeSeriesUnmark =
      !choice.watched &&
      !choice.episodes &&
      choice.season === undefined &&
      !isMovieFormat(item.format);
    const mark = () => void data.library.markWatched(item, choice);
    if (isWholeSeriesUnmark && !item.episodes) {
      if ((item.installedEpisodes ?? 0) > 1) {
        setConfirmRequest(
          markNotWatchedRequest(item.watched ? item.installedEpisodes : undefined, mark)
        );
      } else {
        mark();
      }
      return;
    }
    const count =
      choice.watched || choice.episodes ? 0 : (item.episodes ?? []).filter(isMarked).length;
    if (count > 1) setConfirmRequest(markNotWatchedRequest(count, mark));
    else mark();
  };

  const askToReconnectVpn = () =>
    setConfirmRequest(reconnectVpnRequest(data.system.switchVpn));

  const askToChangeRole = (account: UserAccount, role: UserRole) => {
    const change = () => void changeUserRole(account.id, role);
    if (role === 'admin') setConfirmRequest(makeAdminRequest(account.displayName, change));
    else change();
  };

  const handleAddUser = async (
    username: string,
    password: string,
    displayName: string | undefined,
    role: UserRole
  ) => {
    const user = await createUser(username, password, displayName);
    if (user && role !== 'member') askToChangeRole(user, role);
    return Boolean(user);
  };

  const handleDeleteUser = (account: UserAccount) =>
    setConfirmRequest(deleteAccountRequest(account.displayName, () => void deleteUser(account.id)));

  return {
    askDeleteTitle,
    askDeleteSeason,
    askToMark,
    askToReconnectVpn,
    askToChangeRole,
    handleAddUser,
    handleDeleteUser,
  };
}

function buildReleaseActions(
  data: AppDataState,
  modals: AppModalsState,
  watch: AppWatchActions
) {
  const { setConfirmRequest, setReleaseRequest } = modals;
  const findItem = (download: Download) =>
    findOwner(data.items, download) ?? itemFromDownload(download);

  const openReleases = async (
    item: MediaItem,
    season?: number | 'all',
    episode?: number,
    instead?: Download
  ) => {
    const full = isMovieFormat(item.format) ? item : await watch.loadSeasons(item);
    if (!full) return;
    const folder = findSaveFolder(full, data.allCollections);
    setReleaseRequest({ item: { ...full, folder }, season, episode, instead });
  };

  /** A new title is saved where its collection says. */
  const automatic = data.automatic && {
    ...data.automatic,
    toggle: (title: DownloadTitle) => {
      // A title that only Sonarr or Radarr knows has its folder already
      const folder = 'category' in title ? findSaveFolder(title as MediaItem, data.allCollections) : undefined;
      data.automatic?.toggle({ ...title, folder });
    },
  };

  const handlePickRelease = (item: MediaItem, season: SeasonChoice, picks: ReleasePick[]) => {
    // Others can have the rest of the season, so a card always says which episodes
    const own = item.entryId
      ? item.episodes?.filter((e) => !e.unlisted && (e.season ?? 1) === season).map((e) => e.number)
      : undefined;
    const whole = own?.length ? own : null;
    const all = !whole && picks.some((p) => !p.episodes);
    const episodes = all ? null : picks.flatMap((p) => p.episodes ?? whole ?? []);
    const running = listSeasonDownloads(
      data.downloads.downloads.filter((d) => isSameTitle(d, item)),
      season
    ).filter((d) => !episodes || episodes.some((n) => isEpisodeDownloading([d], n)));
    const start = () => {
      setReleaseRequest(null);
      void data.downloads.start(item, season, {
        picks: picks.map(({ release, episodes: pickEpisodes }) => ({
          releaseId: release.id,
          episodes: pickEpisodes ?? whole,
        })),
        replacing: isReplacingRelease(item, season, episodes),
        replace: running.length > 0,
      });
    };
    const question = replaceReleaseRequest(item, season, episodes, running, start);
    if (question) setConfirmRequest(question);
    else start();
  };

  const downloadActions = data.accounts.isAdmin
    ? {
        onRetry: data.downloads.retry,
        onPickRelease: (d: Download) =>
          void openReleases(
            findItem(d),
            d.alsoSeasons ? 'all' : (d.season ?? undefined),
            d.episodes.length === 1 ? d.episodes[0].number : undefined,
            d
          ),
        onSearchSubtitles: data.downloads.searchSubtitles,
        onCancel: (d: Download) =>
          setConfirmRequest(cancelDownloadRequest(d, () => data.downloads.cancel(d))),
        onDismiss: data.downloads.dismiss,
      }
    : undefined;

  return { openReleases, findItem, downloadActions, handlePickRelease, automatic };
}

interface UseAppItemActionsArgs {
  data: AppDataState;
  modals: AppModalsState;
  watch: AppWatchActions;
  notify: NotifyFn;
}

/** Handles release picking, download actions, confirmation prompts, and artwork updates. */
export function buildAppItemActions({ data, modals, watch, notify }: UseAppItemActionsArgs) {
  const confirms = buildConfirmActions(data, modals);
  const releases = buildReleaseActions(data, modals, watch);

  const handleArtworkApplied = (target: MediaItem, updated: ArtworkUpdatedPayload) => {
    data.library.patchItem(target, {
      ...(updated.poster ? { poster: updated.poster } : {}),
      ...(updated.backdrop ? { backdrop: updated.backdrop } : {}),
      ...(updated.artworkBytes !== undefined ? { artworkBytes: updated.artworkBytes } : {}),
    });
    modals.setArtworkItem((opened) => (opened?.id === target.id ? null : opened));
    notify('Artwork Updated', target.title, 'success');
  };

  return {
    ...releases,
    ...confirms,
    handleArtworkApplied,
  };
}
