import type { MutableRefObject } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EpisodeItem, MediaItem, UserAccount } from '../types';
import { normalizeChatPopupModes, shouldShowChatPopups } from '../utils/chatPopupSetting';
import { formatEpisodeLabel } from '../utils/format';
import { playLockReason } from '../utils/syncplayReady';
import { getFirstUnreadIncomingMessageId } from '../utils/syncplayUnread';
import { useChatPopups } from './useChatPopups';
import type { RoomPick, SyncplayController } from './useSyncplay';

export type WatchRailTab = 'episodes' | 'syncplay';

/** What the room decides about the player, so it is known before the player exists. */
export function useWatchPartyState(currentUser: UserAccount, sync: SyncplayController) {
  /** The watch party slows us down when we are ahead of the room. */
  const [syncRate, setSyncRate] = useState(1);
  const effectiveUsername = sync.assignedUsername || currentUser.displayName;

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
  currentEpisode: EpisodeItem | undefined;
  playingSeason: number;
  hasEpisodes: boolean;
  durationSec: number;
  isPlaying: boolean;
  isFullscreen: boolean;
  effectiveTheaterMode: boolean;
  oneColumn: boolean;
  inMpv: boolean;
  currentPositionRef: MutableRefObject<() => number>;
  scrubbingRef: MutableRefObject<boolean>;
  isPlayingRef: MutableRefObject<boolean>;
  setCurrentTimeRef: MutableRefObject<(sec: number) => void>;
  setIsPlayingRef: MutableRefObject<(playing: boolean) => void>;
  onSyncCommandSeek: (sec: number) => void;
  followPickRef: MutableRefObject<(pick: RoomPick) => void>;
}

function useWatchSyncBinding(
  options: UseWatchSyncplayOptions,
  syncFileName: string
) {
  const {
    sync, durationSec, item, currentEpisode, playingSeason,
    currentPositionRef, isPlayingRef, scrubbingRef,
    setCurrentTimeRef, setIsPlayingRef, followPickRef,
  } = options;
  const onSyncCommandSeekRef = useRef(options.onSyncCommandSeek);
  onSyncCommandSeekRef.current = options.onSyncCommandSeek;
  const { bindPlayer } = sync;
  const { setSyncRate } = options.party;

  useEffect(() => {
    bindPlayer({
      fileName: syncFileName,
      durationSec,
      getPlayer: () => ({ position: currentPositionRef.current(), paused: !isPlayingRef.current }),
      isScrubbing: () => scrubbingRef.current,
      onCommand: (command) => {
        if (command.seek !== undefined && !scrubbingRef.current) {
          onSyncCommandSeekRef.current(command.seek);
          setCurrentTimeRef.current(command.seek);
        }
        if (command.paused !== undefined) setIsPlayingRef.current(!command.paused);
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
  }, [bindPlayer, syncFileName, durationSec, item.id, currentEpisode, playingSeason, currentPositionRef, isPlayingRef, scrubbingRef, setCurrentTimeRef, setIsPlayingRef, followPickRef, setSyncRate]);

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
  const [unreadDividerId, setUnreadDividerId] = useState<number | null>(null);
  const wasChatVisibleRef = useRef(false);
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

  const { messages, lastSeenMessageId, markMessagesSeen } = sync;
  useEffect(() => {
    if (!isChatVisible) {
      wasChatVisibleRef.current = false;
      setUnreadDividerId(null);
      return;
    }
    if (!wasChatVisibleRef.current) {
      wasChatVisibleRef.current = true;
      setUnreadDividerId(getFirstUnreadIncomingMessageId(messages, effectiveUsername, lastSeenMessageId));
    }
    markMessagesSeen();
  }, [isChatVisible, messages, lastSeenMessageId, markMessagesSeen, effectiveUsername]);

  const hasUnreadChat =
    currentUser.syncplayEnabled && sync.connected && !isChatVisible && sync.hasUnreadMessages;
  const clearUnreadDivider = useCallback(() => setUnreadDividerId(null), []);

  return { unreadDividerId, clearUnreadDivider, chatPopups, mpvPopups, hasUnreadChat };
}

export function useWatchSyncplay(options: UseWatchSyncplayOptions) {
  const { item, currentUser, sync, currentEpisode, hasEpisodes, isFullscreen } = options;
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
    inWatchParty: options.party.inWatchParty,
    syncRate: options.party.syncRate,
    syncFileName,
    railTab,
    setRailTab,
    roomCollapsed,
    setRoomCollapsed,
    fsChatOpen,
    setFsChatOpen,
    playLock: options.party.playLock,
    ...chat,
  };
}
