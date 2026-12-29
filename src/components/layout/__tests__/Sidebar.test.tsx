import { act, render, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../hooks/__tests__/watchFixtures';
import { Sidebar } from '../Sidebar';

describe('Sidebar on a phone', () => {
  afterEach(() => vi.restoreAllMocks());

  it('closes its menu when the phone is turned, so the page can scroll again', async () => {
    const listeners = new Set<() => void>();
    let isWide = false;
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) =>
        ({
          get matches() {
            return query === '(width >= 40rem)' && isWide;
          },
          addEventListener: (_: string, listener: () => void) => listeners.add(listener),
          removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
        }) as unknown as MediaQueryList
    );
    const onClose = vi.fn();
    function Page() {
      const [open, setOpen] = useState(true);
      return (
        <Sidebar
          activeTab="anime" onSelect={() => undefined} activeDownloadsCount={0} stuckDownloadsCount={0}
          hasNewSeasons={false} health="healthy" currentUser={createUser()} mobileOpen={open}
          onCloseMobile={() => {
            onClose();
            setOpen(false);
          }}
        />
      );
    }
    const isLocked = () => `${document.documentElement.style.cssText}${document.body.style.cssText}`.includes('hidden');
    render(<Page />);
    expect(onClose).not.toHaveBeenCalled();
    expect(isLocked()).toBe(true);
    act(() => {
      isWide = true;
      listeners.forEach((listener) => listener());
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(isLocked()).toBe(false));
  });
});
