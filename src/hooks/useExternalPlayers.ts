import { useCallback, useEffect, useState } from 'react';
import { playbackApi, resolvePlayableJellyfinId } from '../api/playbackApi';
import { MediaItem, UserAccount } from '../types';
import { formatEpisodeCode } from '../utils/format';
import { ownRoomName } from '../utils/watchParty';
import {
  chooseExternalPlayer,
  ExternalPlayer,
  ExternalPlayers,
  getExternalPlayers,
  launchExternalPlayer,
} from '../utils/tauriDesktop';
import { NotifyFn } from './useToasts';

const PLAYER_LABELS: Record<ExternalPlayer, string> = { mpv: 'MPV', syncplay: 'Syncplay' };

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

  const choose = useCallback(
    async (player: ExternalPlayer) => {
      try {
        setPlayers(await chooseExternalPlayer(player));
      } catch (err) {
        notify(`Could not set ${PLAYER_LABELS[player]}`, errorText(err), 'warning');
      }
    },
    [notify]
  );

  const launch = async (
    player: ExternalPlayer,
    item: MediaItem,
    epNumber?: number,
    seasonNumber?: number,
    startSecOverride?: number
  ) => {
    if (!currentUser || !players) return;
    const label = PLAYER_LABELS[player];
    if (!players[player]) {
      notify(`${label} Not Found`, `Choose where ${label} is installed on this computer`, 'warning');
      onNeedsSetup();
      return;
    }
    const playableId = resolvePlayableJellyfinId(item, epNumber, seasonNumber);
    if (!playableId) {
      notify('Not Installed Yet', `Install this title before opening it in ${label}`, 'warning');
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
      await launchExternalPlayer({
        player,
        streamPath,
        title,
        startSec,
        room:
          player === 'syncplay'
            ? {
                server: currentUser.syncplayServer,
                name: ownRoomName(currentUser.displayName),
                username: currentUser.displayName,
              }
            : undefined,
      });
      notify(`Opened in ${label}`, title, 'success');
    } catch (err) {
      notify(`Could not open ${label}`, errorText(err), 'warning');
    }
  };

  return {
    players,
    choose,
    launchMpv: (
      item: MediaItem,
      epNumber?: number,
      seasonNumber?: number,
      startSec?: number
    ) => void launch('mpv', item, epNumber, seasonNumber, startSec),
    launchSyncplay: (
      item: MediaItem,
      epNumber?: number,
      seasonNumber?: number,
      startSec?: number
    ) => void launch('syncplay', item, epNumber, seasonNumber, startSec),
  };
}
