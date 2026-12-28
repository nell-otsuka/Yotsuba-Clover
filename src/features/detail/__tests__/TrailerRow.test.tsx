import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { TrailerRow } from '../TrailerRow';

const TRAILERS = [{ key: 'abc123', name: 'Official Trailer', site: 'YouTube', type: 'Trailer' }];

describe('TrailerRow', () => {
  it('renders a visible Close button in the trailer modal and closes on click', async () => {
    const user = userEvent.setup();
    render(<TrailerRow trailers={TRAILERS} hasSeasons={false} />);

    const trigger = screen.getByRole('button', { name: 'Official Trailer' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Official Trailer' });
    expect(dialog).toBeInTheDocument();
    const closeButton = screen.getByRole('button', { name: 'Close' });
    expect(closeButton).toHaveAttribute('type', 'button');
    expect(dialog.querySelector('iframe')).toBeInTheDocument();

    await user.click(closeButton);
    expect(trigger).toHaveFocus();
  });
});
