import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeneralSettings, HostChoices } from '../../api/settingsApi';
import { settingsApi } from '../../api/settingsApi';
import type { UserAccount } from '../../types';
import { useGeneralSettings } from '../useGeneralSettings';
import { createDeferred, createUser } from './watchFixtures';

const choicesOf = (patch: Partial<HostChoices> = {}): HostChoices => ({
  languages: [],
  libraries: [],
  isScanning: false,
  ...patch,
});

describe('useGeneralSettings', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(settingsApi, 'getGeneral').mockResolvedValue({ quality: 720 } as GeneralSettings);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  async function renderSettings() {
    const onHostChanged = vi.fn();
    const admin = createUser({ role: 'admin' });
    const view = renderHook(
      ({ user }: { user: UserAccount | null }) => useGeneralSettings(user, vi.fn(), onHostChanged),
      { initialProps: { user: admin as UserAccount | null } }
    );
    await wait(0);
    return { ...view, admin, onHostChanged };
  }

  it('reads the host again once a scan is done', async () => {
    const getChoices = vi.spyOn(settingsApi, 'getChoices').mockResolvedValue(choicesOf({ isScanning: true }));
    const { onHostChanged } = await renderSettings();
    await wait(3000);
    expect(onHostChanged).not.toHaveBeenCalled();
    getChoices.mockResolvedValue(choicesOf());
    await wait(3000);
    expect(onHostChanged).toHaveBeenCalledTimes(1);
    const asked = getChoices.mock.calls.length;
    await wait(30_000);
    expect(getChoices).toHaveBeenCalledTimes(asked);
  });

  it.each(['sign-out', 'demotion'])('forgets the choices and stops asking after a %s', async (kind) => {
    const getChoices = vi.spyOn(settingsApi, 'getChoices').mockResolvedValue(choicesOf({ isScanning: true }));
    const { result, rerender, admin, onHostChanged } = await renderSettings();
    expect(result.current.choices?.isScanning).toBe(true);
    const late = createDeferred<HostChoices>();
    getChoices.mockReturnValue(late.promise);
    await wait(3000);
    const asked = getChoices.mock.calls.length;

    rerender({ user: kind === 'sign-out' ? null : { ...admin, role: 'member' } });
    await act(async () => late.resolve(choicesOf()));
    await wait(30_000);
    expect(result.current.choices).toBeNull();
    expect(getChoices).toHaveBeenCalledTimes(asked);
    expect(onHostChanged).not.toHaveBeenCalled();
  });

  it('keeps a late save away from the next person', async () => {
    vi.spyOn(settingsApi, 'getChoices').mockResolvedValue(choicesOf());
    const { result, rerender, admin, onHostChanged } = await renderSettings();
    const save = createDeferred<GeneralSettings>();
    vi.spyOn(settingsApi, 'updateGeneral').mockReturnValue(save.promise);
    act(() => void result.current.updateSettings({ quality: 2160, setupDone: true }));
    rerender({ user: null });
    rerender({ user: { ...admin, id: 'other', role: 'member' } });
    await wait(0);
    await act(async () => save.resolve({ quality: 2160 } as GeneralSettings));
    expect(result.current.settings.quality).toBe(720);
    expect(onHostChanged).not.toHaveBeenCalled();
  });

  it('keeps the newest choices when answers come in another order', async () => {
    const getChoices = vi.spyOn(settingsApi, 'getChoices').mockResolvedValue(choicesOf());
    const { result } = await renderSettings();
    const slow = createDeferred<HostChoices>();
    getChoices.mockReturnValueOnce(slow.promise);
    getChoices.mockResolvedValue(choicesOf({ languages: [{ code: 'de', name: 'German' }] }));
    act(() => void result.current.loadChoices());
    await act(() => result.current.loadChoices());
    await act(async () => slow.resolve(choicesOf()));
    expect(result.current.choices?.languages).toHaveLength(1);
  });
});
