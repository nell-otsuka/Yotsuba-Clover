import { useCallback, useEffect, useState } from 'react';
import { playbackApi } from '../api/playbackApi';
import { resolvePlayableJellyfinId } from '../utils/playbackHelpers';
import type { MediaItem, UserAccount } from '../types';
import { formatEpisodeName } from '../utils/format';
import type { ExternalPlayers } from '../utils/tauriDesktop';
import {
  chooseExternalPlayer,
  getExternalPlayers,
  launchExternalPlayer,
} from '../utils/tauriDesktop';
import type { NotifyFn } from './useToasts';

const NO_ANSWER = 'MPV does not answer. Close it and try again.';

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : NO_ANSWER;

function formatLaunchTitle(item: MediaItem, epNumber: number | undefined, season: number): string {
  const episodeTag =
    epNumber !== undefined ? ` ${formatEpisodeName(item, epNumber, season)}` : '';
  return `${item.title}${episodeTag}`;
}

function resolveInitialStartSec(
  item: MediaItem,
  epNumber: number | undefined,
  season: number,
  startSecOverride?: number
): number {
  if (startSecOverride !== undefined) return Math.max(0, Math.floor(startSecOverride));
  const isResumePoint =
    epNumber === undefined ||
    (epNumber === item.resumeEpisode && season === (item.resumeSeason ?? 1));
  return isResumePoint ? Math.floor((item.resumeMinutes || 0) * 60) : 0;
}

function resolveFinalStartSec(
  startSecOverride: number | undefined,
  infoResumeSec: number | undefined,
  fallbackSec: number
): number {
  if (startSecOverride !== undefined) return Math.max(0, Math.floor(startSecOverride));
  if (infoResumeSec && infoResumeSec > 0) return Math.floor(infoResumeSec);
  return fallbackSec;
}

interface LaunchMpvArgs {
  item: MediaItem;
  currentUser: UserAccount;
  subtitleLanguages: string;
  notify: NotifyFn;
  epNumber?: number;
  seasonNumber?: number;
  startSecOverride?: number;
}

async function runMpvLaunch({
  item,
  currentUser,
  subtitleLanguages,
  notify,
  epNumber,
  seasonNumber,
  startSecOverride,
}: LaunchMpvArgs): Promise<void> {
  const playableId = resolvePlayableJellyfinId(item, epNumber, seasonNumber);
  if (!playableId) {
    notify('Not Installed', item.title, 'warning');
    return;
  }

  const season = seasonNumber ?? 1;
  const title = formatLaunchTitle(item, epNumber, season);
  const startSec = resolveInitialStartSec(item, epNumber, season, startSecOverride);

  try {
    const info = await playbackApi.getInfo(playableId).catch(() => null);
    const resolvedStartSec = resolveFinalStartSec(startSecOverride, info?.resumeSec, startSec);
    const { streamPath } = await playbackApi.getNativeSource(playableId, info?.mediaSourceId);
    await launchExternalPlayer({
      streamPath,
      title,
      startSec: resolvedStartSec,
      isAnime: item.category === 'anime',
      subtitlesOff: currentUser.preferredSubs === 'off',
      subtitleLanguages,
    });
    notify('Opened in MPV', title, 'success');
  } catch (err) {
    notify('Could Not Open MPV', errorText(err), 'warning');
  }
}

/** `players` stays null in browsers and in desktop versions without external player support. */
export function useExternalPlayers(
  notify: NotifyFn,
  currentUser: UserAccount | null,
  subtitleLanguages: string,
  onNeedsSetup: () => void
) {
  const [players, setPlayers] = useState<ExternalPlayers | null>(null);

  useEffect(() => {
    let active = true;
    void getExternalPlayers().then((found) => {
      if (active) setPlayers(found);
    });
    return () => {
      active = false;
    };
  }, []);

  const choose = useCallback(async () => {
    try {
      setPlayers(await chooseExternalPlayer());
    } catch (err) {
      notify('Could Not Set MPV', errorText(err), 'warning');
    }
  }, [notify]);

  const requireMpv = useCallback((): boolean => {
    if (players?.mpv) return true;
    notify('MPV Not Found', 'Choose where MPV is installed on this computer', 'warning');
    onNeedsSetup();
    return false;
  }, [players, notify, onNeedsSetup]);

  const launchMpv = (
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    startSecOverride?: number
  ) => {
    if (!currentUser || !players || !requireMpv()) return;
    void runMpvLaunch({
      item,
      currentUser,
      subtitleLanguages,
      notify,
      epNumber,
      seasonNumber,
      startSecOverride,
    });
  };

  return { players, choose, requireMpv, launchMpv };
}
