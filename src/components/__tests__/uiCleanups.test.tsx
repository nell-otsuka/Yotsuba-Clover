import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createItem } from '../../utils/__tests__/fixtures';
import { ModalShell } from '../modals/ModalShell';
import { MediaMetaBar } from '../ui/MediaMetaBar';

const noop = () => {};

describe('UI cleanups', () => {
  it('MediaMetaBar leaves out a rating and an episode count of 0', () => {
    const { container } = render(
      <MediaMetaBar item={createItem({ year: '2025', rating: 0, episodesCount: 0 })} />
    );
    expect(container).toHaveTextContent('2025');
    expect(container).not.toHaveTextContent('0.0');
    expect(container).not.toHaveTextContent('Episodes');
    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });

  it('ModalShell renders an accessible modal dialog container', () => {
    const { rerender } = render(
      <ModalShell mounted={false} closing={false} onClose={noop} ariaLabel="Hidden modal">
        <div>Hidden</div>
      </ModalShell>
    );
    expect(screen.queryByText('Hidden')).not.toBeInTheDocument();

    rerender(
      <ModalShell
        mounted={true}
        closing={false}
        onClose={noop}
        role="alertdialog"
        ariaLabel="Confirm action"
      >
        <div>Body</div>
      </ModalShell>
    );
    const dialog = screen.getByRole('alertdialog', { name: 'Confirm action' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent('Body');
  });
});
