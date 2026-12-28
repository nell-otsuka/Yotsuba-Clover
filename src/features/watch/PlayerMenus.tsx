import { MenuPanel } from './PlayerMenuPrimitives';
import type { PlayerPopoverId, TrackOption } from './PlayerMenuPrimitives';
import { PlaybackSettingsMenu } from './PlayerSettingsMenu';
import type { PlayerSettingsMenuState } from './PlayerSettingsMenu';
import { AudioMenu, SubtitleMenu } from './PlayerTrackMenus';
import type { PlayerAudioMenuState, PlayerSubtitleMenuState } from './PlayerTrackMenus';

export { MenuPanel };
export type { PlayerPopoverId, TrackOption };
export type { PlayerAudioMenuState, PlayerSettingsMenuState, PlayerSubtitleMenuState };

interface PlayerMenusProps {
  openMenu: PlayerPopoverId;
  onToggleMenu: (id: PlayerPopoverId) => void;
  subtitles: PlayerSubtitleMenuState;
  audio: PlayerAudioMenuState;
  settings: PlayerSettingsMenuState;
  hideTrackMenus?: boolean;
  /** The menus open once the tracks and qualities are known, so they never grow while open. */
  isLoading?: boolean;
}

export function PlayerMenus({
  openMenu,
  onToggleMenu,
  subtitles,
  audio,
  settings,
  hideTrackMenus = false,
  isLoading = false,
}: PlayerMenusProps) {
  const showSubMenu =
    !hideTrackMenus && ((subtitles.options?.length ?? 0) > 1 || Boolean(subtitles.onManage));
  const showAudioMenu = !hideTrackMenus && (audio.options?.length ?? 0) > 1;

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
        settings={settings}
      />
    </>
  );
}
