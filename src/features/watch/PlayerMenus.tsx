import { isMovieFormat } from '../../utils/format';
import { PlaybackSettingsMenu } from './PlayerSettingsMenu';
import { AudioMenu, SubtitleMenu } from './PlayerTrackMenus';
import type { PlayerAudioMenuState, PlayerSubtitleMenuState } from './PlayerTrackMenus';
import type { WatchPlayer } from './WatchPlayerContext';
import { useWatchPlayer } from './WatchPlayerContext';

function getSubtitleMenu(watch: WatchPlayer): PlayerSubtitleMenuState {
  const { item, currentUser, epState, stream, actions } = watch;
  const { onUpdateProfile, onManageSubtitles } = actions;
  const episode = isMovieFormat(item.format)
    ? undefined
    : { season: epState.playingSeason, episode: epState.epNum };
  return {
    options: stream.subOptions,
    track: stream.activeSubId,
    size: currentUser.subtitleSize,
    keepHonorifics: currentUser.subtitleHonorifics,
    keepSoundDescriptions: currentUser.subtitleSoundDescriptions,
    onSelect: stream.selectSub,
    onSelectSize: (subtitleSize) => onUpdateProfile({ subtitleSize }),
    onToggleHonorifics: (subtitleHonorifics) => onUpdateProfile({ subtitleHonorifics }),
    onToggleSoundDescriptions: (subtitleSoundDescriptions) =>
      onUpdateProfile({ subtitleSoundDescriptions }),
    onManage: watch.isAdmin && onManageSubtitles ? () => onManageSubtitles(item, episode) : undefined,
  };
}

/** Subtitles, audio and settings. MPV has its own menus for the tracks. */
export function PlayerMenus() {
  const watch = useWatchPlayer();
  const { controls, stream, player, party } = watch;
  const { speedIdx, autoSkipSegments, skipRecaps, autoNext } = player;
  const { openMenu, setOpenMenu: onToggleMenu, inMpv: hideTrackMenus } = controls;
  // The menus open once the tracks and qualities are known, so they never grow while open
  const isLoading = stream.loadingStream && !stream.playbackInfo;
  const subtitles = getSubtitleMenu(watch);
  const audio: PlayerAudioMenuState = {
    options: stream.audioOptions, track: stream.activeAudioId, onSelect: stream.selectAudio,
  };
  const showSubMenu = !hideTrackMenus && (stream.subOptions.length > 1 || Boolean(subtitles.onManage));
  const showAudioMenu = !hideTrackMenus && stream.audioOptions.length > 1;

  return (
    <>
      {showSubMenu && (
        <SubtitleMenu
          openMenu={openMenu}
          onToggleMenu={onToggleMenu}
          isLoading={isLoading}
          subtitles={subtitles}
        />
      )}
      {showAudioMenu && (
        <AudioMenu
          openMenu={openMenu}
          onToggleMenu={onToggleMenu}
          isLoading={isLoading}
          audio={audio}
        />
      )}
      <PlaybackSettingsMenu
        openMenu={openMenu}
        onToggleMenu={onToggleMenu}
        isLoading={isLoading}
        hideTrackMenus={hideTrackMenus}
        settings={{
          qualities: stream.playbackInfo?.qualities,
          quality: stream.quality,
          speedIdx,
          speedLocked: party.inWatchParty,
          autoSkipSegments,
          skipRecaps,
          autoNext,
          onSelectQuality: stream.selectQuality,
          onSelectSpeedIdx: player.setSpeedIdx,
          onToggleAutoSkipSegments: player.toggleAutoSkipSegments,
          onToggleSkipRecaps: player.toggleSkipRecaps,
          onToggleAutoNext: player.toggleAutoNext,
        }}
      />
    </>
  );
}
