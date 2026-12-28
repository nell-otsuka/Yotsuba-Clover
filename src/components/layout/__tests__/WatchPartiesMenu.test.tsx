import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { SyncplayController } from '../../../hooks/useSyncplay';
import type { UserAccount } from '../../../types';
import { WatchPartiesMenu } from '../WatchPartiesMenu';

const USER = {
  id: 'u1',
  username: 'alice',
  displayName: 'Alice',
  role: 'admin',
  syncplayServer: 'syncplay.pl:8999',
} as UserAccount;

function createSync(overrides: Partial<SyncplayController> = {}): SyncplayController {
  return {
    connected: false,
    connecting: false,
    isReturning: false,
    roomName: '',
    serverAddress: '',
    needsPassword: false,
    assignedUsername: 'Alice',
    isReady: false,
    peers: [],
    messages: [],
    hasUnreadMessages: false,
    lastSeenMessageId: 0,
    currentFileName: null,
    connectionError: null,
    canReconnect: false,
    join: vi.fn(),
    leave: vi.fn(),
    reconnect: vi.fn(),
    toggleReady: vi.fn(),
    sendMessage: vi.fn(),
    markMessagesSeen: vi.fn(),
    ...overrides,
  } as unknown as SyncplayController;
}

describe('WatchPartiesMenu', () => {
  it('exposes ARIA menu/dialog attributes and restores focus to trigger on Escape', async () => {
    const user = userEvent.setup();
    render(
      <WatchPartiesMenu
        parties={[]}
        arePartiesLoaded
        currentUser={USER}
        sync={createSync()}
        onJoin={vi.fn()}
        onOpen={vi.fn()}
        onJoinExternal={vi.fn()}
        onSaveRooms={vi.fn()}
      />
    );

    const trigger = screen.getByRole('button', { name: 'Syncplay' });
    expect(trigger).toHaveAttribute('type', 'button');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const dialog = screen.getByRole('dialog', { name: 'Syncplay' });
    expect(dialog).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-controls', dialog.id);

    await user.keyboard('{Escape}');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
  });

  it('caps height and enables scrolling when connected so chat stays reachable on landscape phones', async () => {
    const user = userEvent.setup();
    render(
      <WatchPartiesMenu
        parties={[]}
        arePartiesLoaded
        currentUser={USER}
        sync={createSync({ connected: true, roomName: 'MovieNight' })}
        onJoin={vi.fn()}
        onOpen={vi.fn()}
        onJoinExternal={vi.fn()}
        onSaveRooms={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Syncplay: MovieNight' }));
    const dialog = screen.getByRole('dialog', { name: 'Syncplay: MovieNight' });
    const popover = dialog.parentElement!;
    expect(popover.className).toContain('max-h-[calc(100dvh-5rem)]');
    expect(popover.className).toContain('overflow-y-auto');
  });

  it('does not hijack arrow or Home/End navigation inside the nested ChatColorButton', async () => {
    const user = userEvent.setup();
    render(
      <WatchPartiesMenu
        parties={[]}
        arePartiesLoaded
        currentUser={USER}
        sync={createSync({ connected: true, roomName: 'MovieNight' })}
        onJoin={vi.fn()}
        onOpen={vi.fn()}
        onJoinExternal={vi.fn()}
        onSaveRooms={vi.fn()}
        onChangeChatColor={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Syncplay: MovieNight' }));
    const colorTrigger = screen.getByRole('button', { name: 'Chat Color' });
    await user.click(colorTrigger);

    const colorDialog = screen.getByRole('dialog', { name: 'Chat Color' });
    const swatches = Array.from(colorDialog.querySelectorAll('button'));
    expect(swatches.length).toBeGreaterThan(7);

    await user.keyboard('{Home}');
    expect(swatches[0]).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(swatches[7]).toHaveFocus();

    await user.keyboard('{End}');
    expect(swatches[swatches.length - 1]).toHaveFocus();
  });
});
