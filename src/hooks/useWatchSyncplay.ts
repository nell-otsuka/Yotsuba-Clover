import { useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem, UserAccount } from '../types';
import { normalizeChatPopupModes, shouldShowChatPopups } from '../utils/chatPopupSetting';
import { formatEpisodeLabel } from '../utils/format';
import { playLockReason } from '../utils/syncplayReady';
import { resolveSyncUsername } from '../utils/syncplayUnread';
import { useChatPopups } from './useChatPopups';
import type { usePlayer } from './usePlayer';
import { useStableObject } from './useStableObject';
import { useSyncChatUnreadDivider } from './useSyncChatUnreadDivider';
import type { RoomPick, SyncplayController } from './useSyncplay';
import type { useWatchEpisodeState } from './useWatchEpisodeState';
import type { WatchSession } from './useWatchSession';

export type WatchRailTab = 'episodes' | 'syncplay';

/** What the room decides about the player, so it is known before the player exists. */
export function useWatchPartyState(currentUser: UserAccount, sync: SyncplayController) {
  /** The watch party slows us down when we are ahead of the room. */
  const [syncRate, setSyncRate] = useState(1);
  const effectiveUsername = resolveSyncUsername(sync.assignedUsername, currentUser);

  useEffect(() => {
    if (!sync.connected) setSyncRate(1);
  }, [sync.connected]);

  return {
    inWatchParty: currentUser.syncplayEnabled && sync.connected,
    effectiveUsername,
    playLock: playLockReason(sync.connected, effectiveUsername, sync.isReady, sync.peers),
    syncRate,
    setSyncRate,
  };
}

interface UseWatchSyncplayOptions {
  item: MediaItem;
  currentUser: UserAccount;
  sync: SyncplayController;
  party: ReturnType<typeof useWatchPartyState>;
  session: WatchSession;
  epState: Pick<ReturnType<typeof useWatchEpisodeState>, 'currentEpisode' | 'playingSeason' | 'hasEpisodes'>;
  player: Pick<ReturnType<typeof usePlayer>, 'isFullscreen' | 'isPlayingRef' | 'setCurrentTime' | 'setIsPlaying'>;
  durationSec: number;
  effectiveTheaterMode: boolean;
  oneColumn: boolean;
  inMpv: boolean;
  currentPosition: () => number;
  followPick: (pick: RoomPick) => void;
}

function useWatchSyncBinding(options: UseWatchSyncplayOptions, syncFileName: string) {
  const { durationSec, item, currentPosition } = options;
  const { currentEpisode, playingSeason } = options.epState;
  const { isPlayingRef, setCurrentTime, setIsPlaying } = options.player;
  const { scrubbingRef, noteChosenPosition, triggerSeek } = options.session;
  const { bindPlayer } = options.sync;
  const { setSyncRate } = options.party;
  const followPickRef = useRef(options.followPick);
  followPickRef.current = options.followPick;

  useEffect(() => {
    bindPlayer({
      fileName: syncFileName,
      durationSec,
      getPlayer: () => ({ position: currentPosition(), paused: !isPlayingRef.current }),
      isScrubbing: () => scrubbingRef.current,
      onCommand: (command) => {
        if (command.seek !== undefined && !scrubbingRef.current) {
          noteChosenPosition(command.seek);
          triggerSeek(command.seek);
          setCurrentTime(command.seek);
        }
        if (command.paused !== undefined) setIsPlaying(!command.paused);
        if (command.rate !== undefined) setSyncRate(command.rate);
      },
      watching: {
        itemId: item.id,
        season: currentEpisode ? playingSeason : undefined,
        episode: currentEpisode?.number,
        label: syncFileName,
      },
      onPicked: (pick) => followPickRef.current(pick),
    });
  }, [bindPlayer, syncFileName, durationSec, item.id, currentEpisode, playingSeason, currentPosition, isPlayingRef, scrubbingRef, noteChosenPosition, triggerSeek, setCurrentTime, setIsPlaying, setSyncRate]);

  useEffect(() => () => bindPlayer(null), [bindPlayer]);
}

function useWatchSyncChat(
  currentUser: UserAccount,
  sync: SyncplayController,
  effectiveUsername: string,
  flags: {
    isFullscreen: boolean;
    effectiveTheaterMode: boolean;
    oneColumn: boolean;
    inMpv: boolean;
    hasEpisodes: boolean;
    fsChatOpen: boolean;
    roomCollapsed: boolean;
    railTab: WatchRailTab;
  }
) {
  const isChatVisible =
    currentUser.syncplayEnabled &&
    sync.connected &&
    (flags.isFullscreen
      ? flags.fsChatOpen
      : flags.oneColumn
        ? !flags.roomCollapsed
        : !flags.hasEpisodes || flags.railTab === 'syncplay');

  const popupModes = useMemo(
    () => normalizeChatPopupModes(currentUser.chatPopupModes),
    [currentUser.chatPopupModes]
  );
  const chatPopups = useChatPopups(
    sync.messages,
    currentUser.syncplayEnabled &&
      sync.connected &&
      shouldShowChatPopups(popupModes, { isFullscreen: flags.isFullscreen, isCinema: flags.effectiveTheaterMode }),
    popupModes.maxMessages
  );
  const mpvPopups = useChatPopups(
    sync.messages,
    flags.inMpv && currentUser.syncplayEnabled && sync.connected && popupModes.fullscreen,
    popupModes.maxMessages
  );

  const { unreadDividerId, clearUnreadDivider } = useSyncChatUnreadDivider({
    visible: isChatVisible,
    messages: sync.messages,
    username: effectiveUsername,
    lastSeenMessageId: sync.lastSeenMessageId,
    onSeen: sync.markMessagesSeen,
  });
  const hasUnreadChat =
    currentUser.syncplayEnabled && sync.connected && !isChatVisible && sync.hasUnreadMessages;

  return {
    unreadDividerId,
    clearUnreadDivider,
    chatPopups: useStableObject(chatPopups),
    mpvPopups: useStableObject(mpvPopups),
    hasUnreadChat,
  };
}

export function useWatchSyncplay(options: UseWatchSyncplayOptions) {
  const { item, currentUser, sync } = options;
  const { currentEpisode, hasEpisodes } = options.epState;
  const { isFullscreen } = options.player;
  const hasSyncplayRail = currentUser.syncplayEnabled && (sync.connected || sync.connecting);
  const [railTab, setRailTab] = useState<WatchRailTab>(
    hasSyncplayRail ? 'syncplay' : hasEpisodes ? 'episodes' : 'syncplay'
  );
  const [roomCollapsed, setRoomCollapsed] = useState(false);
  const [fsChatOpen, setFsChatOpen] = useState(false);
  const syncFileName = currentEpisode
    ? `${item.title} ${formatEpisodeLabel(item, currentEpisode)}`
    : item.title;

  useWatchSyncBinding(options, syncFileName);

  useEffect(() => {
    if (sync.connected || sync.connecting) {
      setRailTab('syncplay');
    } else {
      setRoomCollapsed(false);
      if (hasEpisodes) setRailTab('episodes');
    }
  }, [sync.connected, sync.connecting, hasEpisodes]);

  useEffect(() => {
    if (!sync.connected) setFsChatOpen(false);
  }, [sync.connected]);

  useEffect(() => {
    if (!isFullscreen) setFsChatOpen(false);
  }, [isFullscreen]);

  const chat = useWatchSyncChat(currentUser, sync, options.party.effectiveUsername, {
    isFullscreen,
    effectiveTheaterMode: options.effectiveTheaterMode,
    oneColumn: options.oneColumn,
    inMpv: options.inMpv,
    hasEpisodes,
    fsChatOpen,
    roomCollapsed,
    railTab,
  });

  return {
    hasSyncplayRail,
    syncFileName,
    railTab,
    setRailTab,
    roomCollapsed,
    setRoomCollapsed,
    fsChatOpen,
    setFsChatOpen,
    ...chat,
  };
}
