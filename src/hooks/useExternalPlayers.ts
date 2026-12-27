import { useCallback, useEffect, useState } from 'react';
import { playbackApi } from '../api/playbackApi';
import { resolvePlayableJellyfinId } from '../utils/playbackHelpers';
import type { MediaItem, UserAccount } from '../types';
import { formatEpisodeName } from '../utils/format';
import {
  chooseExternalPlayer,
  ExternalPlayers,
  getExternalPlayers,
  launchExternalPlayer,
} from '../utils/tauriDesktop';
import type { NotifyFn } from './useToasts';

const NO_ANSWER = 'MPV does not answer. Close it and try again.';

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : NO_ANSWER;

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

  const launch = async (
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    startSecOverride?: number
  ) => {
    if (!currentUser || !players) return;
    if (!requireMpv()) return;
    const playableId = resolvePlayableJellyfinId(item, epNumber, seasonNumber);
    if (!playableId) {
      notify('Not Installed', item.title, 'warning');
      return;
    }

    const season = seasonNumber ?? 1;
    const episodeTag = epNumber !== undefined
      ? ` ${formatEpisodeName(item, epNumber, season)}`
      : '';
    const title = `${item.title}${episodeTag}`;
    const isResumePoint =
      epNumber === undefined || (epNumber === item.resumeEpisode && season === (item.resumeSeason ?? 1));

    const startSec =
      startSecOverride !== undefined
        ? Math.max(0, Math.floor(startSecOverride))
        : isResumePoint
          ? Math.floor((item.resumeMinutes || 0) * 60)
          : 0;

    try {
      const info = await playbackApi.getInfo(playableId).catch(() => null);
      const resolvedStartSec =
        startSecOverride !== undefined
          ? Math.max(0, Math.floor(startSecOverride))
          : info && info.resumeSec > 0
            ? Math.floor(info.resumeSec)
            : startSec;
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
  };

  return {
    players,
    choose,
    requireMpv,
    launchMpv: (item: MediaItem, epNumber?: number, seasonNumber?: number, startSec?: number) =>
      void launch(item, epNumber, seasonNumber, startSec),
  };
}
