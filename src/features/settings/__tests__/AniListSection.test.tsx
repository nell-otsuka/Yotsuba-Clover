import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AniListSection } from '../AniListSection';
import { hasReachedThreshold } from '../../../hooks/useAniListSync';
import { DEFAULT_WATCH_THRESHOLDS, UserAccount } from '../../../types';

const connectedUser: UserAccount = {
  id: 'u-1',
  username: 'mika',
  displayName: 'Mika',
  role: 'member',
  accent: 'white',
  detailBackdrop: true,
  defaultPlayer: 'web',
  preferredSubs: 'on',
  subtitleSize: 'normal',
  subtitleHonorifics: true,
  subtitleSoundDescriptions: true,
  autoPlay: true,
  autoSkipSegments: true,
  skipRecaps: false,
  autoNext: true,
  seekThumbnails: true,
  syncplayEnabled: true,
  syncplayServer: '',
  syncplayAutoReady: true,
  chatPopupModes: { fullscreen: true, cinema: true, normal: false, maxMessages: 3 },
  chatSound: true,
  chatSoundVolume: 60,
  anilistConnected: true,
  anilistUsername: 'mika',
  anilistAutoSync: true,
  anilistHistory: false,
};

describe('AniListSection and threshold integration', () => {
  it('omits the separate mark watched threshold dropdown when connected', () => {
    const html = renderToStaticMarkup(
      <AniListSection
        currentUser={connectedUser}
        onUpdateUser={() => {}}
        onLibraryChanged={() => {}}
        onNotify={() => {}}
      />
    );

    expect(html).toContain('Update Progress Automatically');
    expect(html).not.toContain('Mark watched threshold');
    expect(html).not.toContain('75% watched');
    expect(html).not.toContain('85% watched');
  });

  it('uses Jellyfin default maxResumePct of 90 and honors custom server thresholds', () => {
    expect(DEFAULT_WATCH_THRESHOLDS.maxResumePct).toBe(90);

    expect(hasReachedThreshold(85)).toBe(false);
    expect(hasReachedThreshold(89.9)).toBe(false);
    expect(hasReachedThreshold(90)).toBe(true);
    expect(hasReachedThreshold(95)).toBe(true);

    expect(hasReachedThreshold(91, 92)).toBe(false);
    expect(hasReachedThreshold(92, 92)).toBe(true);
    expect(hasReachedThreshold(80, 80)).toBe(true);
  });
});
