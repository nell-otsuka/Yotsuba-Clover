import { MonitorPlay } from 'lucide-react';
import { MediaImage } from '../../components/ui/MediaImage';
import type { MpvScreenOptions } from '../../hooks/useMpvScreen';
import { useMpvScreen } from '../../hooks/useMpvScreen';
import { isLegacyMpvError, mpvTracks, resolveMpvStartSec } from '../../utils/mpvSync';
import type { WatchPlayer } from './WatchPlayerContext';
import { useWatchLive, useWatchPlayer } from './WatchPlayerContext';

function buildMpvOptions(watch: WatchPlayer, currentTime: number): MpvScreenOptions {
  const { item, currentUser, sync, epState, stream, player, party, syncState, skipProgress, actions } = watch;
  const { chosenInfo } = stream;
  const pickedSub = stream.pickedTracksRef.current.subtitle;
  const leaveStopped = () => {
    watch.leaveMpv();
    player.setIsPlaying(false);
  };

  return {
    itemId: chosenInfo && epState.playableJellyfinId ? epState.playableJellyfinId : null,
    mediaSourceId: chosenInfo?.mediaSourceId,
    title: syncState.syncFileName,
    startSec:
      skipProgress.seekRequest !== null
        ? Math.max(0, skipProgress.seekRequest.sec)
        : resolveMpvStartSec(
            skipProgress.progressDirtyRef.current,
            currentTime,
            chosenInfo?.resumeSec ?? stream.startSec
          ),
    durationSec: stream.durationSec,
    tracks: chosenInfo && mpvTracks(chosenInfo, stream.selectedAudioIdx, stream.selectedSubIdx),
    inRoom: sync.connected,
    isAnime: item.category === 'anime',
    subtitlesOff: pickedSub === undefined ? currentUser.preferredSubs === 'off' : pickedSub === 'off',
    subtitleLanguages: watch.subtitleLanguage.codes.join(','),
    isPlaying: player.isPlaying,
    playbackRate: player.playbackRate,
    roomSpeed: party.inWatchParty ? party.syncRate : null,
    seekRequest: skipProgress.seekRequest,
    messages: syncState.mpvPopups,
    positionRef: watch.controls.mpvPositionRef,
    saveProgress: skipProgress.saveProgress,
    onTime: (sec) => {
      if (!stream.acceptsEvent()) return;
      skipProgress.progressDirtyRef.current = true;
      player.setCurrentTime(sec);
    },
    onViewerPause: (paused, position) => {
      if (!paused && party.playLock) return party.playLock;
      player.setIsPlaying(!paused);
      sync.sendAction(position, paused, false);
      return null;
    },
    onViewerSeek: (position) => {
      player.setCurrentTime(position);
      sync.sendAction(position, !player.isPlaying, true);
    },
    onLoading: sync.reportLoading,
    onEnded: () => {
      if (stream.acceptsEvent()) skipProgress.handleEnded();
    },
    onClosed: watch.leaveMpv,
    onLost: (message) => {
      leaveStopped();
      actions.onNotify('MPV Stopped', message, 'warning');
    },
    onFailed: (message) => {
      leaveStopped();
      if (isLegacyMpvError(message)) {
        watch.externalPlayer.onLaunchExternalMpv(
          item,
          epState.currentEpisode?.number,
          epState.playingSeason,
          watch.currentPosition()
        );
        return;
      }
      actions.onNotify('Could Not Open MPV', message, 'warning');
    },
  };
}

/** Takes the video's place while the episode plays in MPV. */
export function MpvScreen() {
  const watch = useWatchPlayer();
  const options = buildMpvOptions(watch, useWatchLive().currentTime);
  useMpvScreen(options);
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <MediaImage
        src={watch.epState.currentEpisode?.still || watch.item.backdrop}
        skeleton={false}
        className="absolute inset-0 h-full w-full bg-black"
        imgClassName="h-full w-full object-cover opacity-20"
      />
      <div className="relative flex flex-col items-center gap-3 px-4 text-center">
        <MonitorPlay className="h-9 w-9 text-zinc-300" />
        <p className="font-display text-base font-bold text-white">
          {options.itemId ? 'Playing in MPV' : 'Opening MPV'}
        </p>
        <button
          type="button"
          onClick={watch.leaveMpv}
          className="glass-pill h-9 rounded-xl px-4 text-xs font-medium text-zinc-200 hover:text-white"
        >
          Watch Here Instead
        </button>
      </div>
    </div>
  );
}
