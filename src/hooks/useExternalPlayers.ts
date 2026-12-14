import { useCallback, useEffect, useState } from 'react';
import { playbackApi, resolvePlayableJellyfinId } from '../api/playbackApi';
import { MediaItem, UserAccount } from '../types';
import { formatEpisodeCode } from '../utils/format';
import {
  chooseExternalPlayer,
  ExternalPlayers,
  getExternalPlayers,
  launchExternalPlayer,
} from '../utils/tauriDesktop';
import { NotifyFn } from './useToasts';

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : typeof err === 'string' ? err : 'Something went wrong';

/** `players` stays null in browsers and in desktop versions without external player support. */
export function useExternalPlayers(
  notify: NotifyFn,
  currentUser: UserAccount | null,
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
      notify('Could not set MPV', errorText(err), 'warning');
    }
  }, [notify]);

  const launch = async (
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    startSecOverride?: number
  ) => {
    if (!currentUser || !players) return;
    if (!players.mpv) {
      notify('MPV Not Found', 'Choose where MPV is installed on this computer', 'warning');
      onNeedsSetup();
      return;
    }
    const playableId = resolvePlayableJellyfinId(item, epNumber, seasonNumber);
    if (!playableId) {
      notify('Not Installed Yet', 'Install this title before opening it in MPV', 'warning');
      return;
    }

    const season = seasonNumber || 1;
    const episodeTag = epNumber
      ? ` · ${formatEpisodeCode(epNumber, season, (item.seasonsCount || 1) > 1)}`
      : '';
    const title = `${item.title}${episodeTag}`;
    const isResumePoint =
      !epNumber || (epNumber === item.resumeEpisode && season === (item.resumeSeason || 1));

    const startSec =
      startSecOverride !== undefined
        ? Math.max(0, Math.floor(startSecOverride))
        : isResumePoint
        ? Math.floor((item.resumeMinutes || 0) * 60)
        : 0;

    try {
      const { streamPath } = await playbackApi.getNativeSource(playableId);
      await launchExternalPlayer({ streamPath, title, startSec });
      notify('Opened in MPV', title, 'success');
    } catch (err) {
      notify('Could not open MPV', errorText(err), 'warning');
    }
  };

  return {
    players,
    choose,
    launchMpv: (item: MediaItem, epNumber?: number, seasonNumber?: number, startSec?: number) =>
      void launch(item, epNumber, seasonNumber, startSec),
  };
}
