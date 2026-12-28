import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { anilistApi } from '../../../api/anilistApi';
import { createUser } from '../../../hooks/__tests__/watchFixtures';
import { hasReachedThreshold } from '../../../hooks/useAniListSync';
import { DEFAULT_WATCH_THRESHOLDS } from '../../../types';
import { AniListSection } from '../AniListSection';

const connectedUser = createUser({
  id: 'u-1',
  anilistConnected: true,
  anilistUsername: 'mika',
  anilistAutoSync: true,
});

afterEach(() => vi.restoreAllMocks());

describe('AniListSection and threshold integration', () => {
  it('switches automatic updates, and has no threshold of its own', async () => {
    vi.spyOn(anilistApi, 'getHistory').mockRejectedValue(new Error('No answer'));
    const onUpdateUser = vi.fn();
    render(
      <AniListSection
        currentUser={connectedUser}
        onUpdateUser={onUpdateUser}
        onLibraryChanged={vi.fn()}
        onNotify={vi.fn()}
      />
    );
    expect(screen.queryByText(/threshold|% watched/i)).not.toBeInTheDocument();
    const updates = screen.getByRole('switch', { name: 'Update Progress Automatically' });
    expect(updates).toBeChecked();
    await userEvent.click(updates);
    expect(onUpdateUser).toHaveBeenCalledExactlyOnceWith('u-1', { anilistAutoSync: false });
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
