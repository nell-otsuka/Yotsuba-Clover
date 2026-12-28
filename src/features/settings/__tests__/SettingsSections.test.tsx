import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../hooks/__tests__/watchFixtures';
import { ProfileSection } from '../ProfileSection';
import { SyncplaySection } from '../SyncplaySection';
import { UsersAdminSection } from '../UsersAdminSection';

const admin = createUser({
  id: 'u-1',
  role: 'admin',
  syncplayServer: 'syncplay.example:8999',
  chatSound: true,
  chatSoundVolume: 60,
});
const watcher = createUser({ id: 'u-2', username: 'ren', displayName: 'Ren' });

function expectNoAutofill(field: HTMLElement) {
  expect(field).toHaveAttribute('data-lpignore', 'true');
  expect(field).toHaveAttribute('data-1p-ignore', 'true');
}

describe('ProfileSection', () => {
  it('drops a new display name on Escape and saves it when the field is left', async () => {
    const user = userEvent.setup();
    const onUpdateProfile = vi.fn();
    render(
      <ProfileSection
        currentUser={admin}
        onUpdateProfile={onUpdateProfile}
        onUploadAvatar={async () => {}}
        onRemoveAvatar={() => {}}
        onChangePassword={async () => true}
      />
    );
    const name = screen.getByRole('textbox', { name: 'Display Name' });
    expectNoAutofill(name);

    await user.clear(name);
    await user.type(name, 'Mika Renamed');
    expect(name).toHaveValue('Mika Renamed');
    await user.keyboard('{Escape}');
    expect(name).toHaveValue('Mika');
    expect(name).not.toHaveFocus();
    expect(onUpdateProfile).not.toHaveBeenCalled();

    await user.clear(name);
    await user.type(name, 'Mika Saved');
    await user.tab();
    expect(onUpdateProfile).toHaveBeenCalledExactlyOnceWith({ displayName: 'Mika Saved' });
  });
});

describe('SyncplaySection', () => {
  function renderSection() {
    const onUpdateUser = vi.fn();
    render(<SyncplaySection currentUser={admin} onUpdateUser={onUpdateUser} />);
    return { user: userEvent.setup(), onUpdateUser };
  }

  it('drops a new server address on Escape and saves it when the field is left', async () => {
    const { user, onUpdateUser } = renderSection();
    const server = screen.getByRole('textbox', { name: /^Server Address/ });
    expectNoAutofill(server);

    await user.clear(server);
    await user.type(server, 'other.example:9000{Escape}');
    expect(server).toHaveValue('syncplay.example:8999');
    expect(onUpdateUser).not.toHaveBeenCalled();

    await user.clear(server);
    await user.type(server, 'new.example:8999');
    await user.tab();
    expect(onUpdateUser).toHaveBeenCalledExactlyOnceWith('u-1', {
      syncplayServer: 'new.example:8999',
    });
  });

  it('shows the volume while it is dragged and saves it once on release', () => {
    const { onUpdateUser } = renderSection();
    const slider = screen.getByRole('slider', { name: 'Notification sound volume' });
    vi.spyOn(slider, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 20));

    fireEvent.pointerDown(slider, { clientX: 25, button: 0, buttons: 1, pointerType: 'mouse' });
    expect(screen.getByText('25%')).toBeInTheDocument();
    fireEvent.pointerMove(slider, { clientX: 50, buttons: 1, pointerType: 'mouse' });
    fireEvent.pointerMove(slider, { clientX: 82, buttons: 1, pointerType: 'mouse' });
    expect(slider).toHaveAttribute('aria-valuenow', '82');
    expect(screen.getByText('82%')).toBeInTheDocument();
    expect(onUpdateUser).not.toHaveBeenCalled();

    fireEvent.pointerUp(slider, { clientX: 82, pointerType: 'mouse' });
    expect(onUpdateUser).toHaveBeenCalledExactlyOnceWith('u-1', { chatSoundVolume: 82 });
  });
});

describe('UsersAdminSection', () => {
  it('resets the password of, and deletes, the account that a button names', async () => {
    const user = userEvent.setup();
    const onResetPassword = vi.fn(async () => true);
    const onDeleteUser = vi.fn();
    render(
      <UsersAdminSection
        currentUserId={admin.id}
        isAdmin
        accounts={[admin, watcher]}
        onAddUser={async () => true}
        onChangeRole={() => {}}
        onResetPassword={onResetPassword}
        onDeleteUser={onDeleteUser}
      />
    );
    expectNoAutofill(screen.getByPlaceholderText('Display name, optional'));

    await user.click(screen.getByRole('button', { name: 'Reset Password for Ren' }));
    await user.type(screen.getByPlaceholderText('New password, at least 4 characters'), 'made-up');
    await user.click(screen.getByRole('button', { name: 'Save Password' }));
    expect(onResetPassword).toHaveBeenCalledExactlyOnceWith('u-2', 'made-up');

    await user.click(screen.getByRole('button', { name: 'Delete Ren' }));
    expect(onDeleteUser).toHaveBeenCalledExactlyOnceWith(watcher);
    expect(screen.queryByRole('button', { name: 'Delete Mika' })).not.toBeInTheDocument();
  });
});
