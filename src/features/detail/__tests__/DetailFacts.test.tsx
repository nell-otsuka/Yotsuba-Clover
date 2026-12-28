import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createItem } from '../../../utils/__tests__/fixtures';
import { DetailFacts } from '../DetailFacts';

const facts = (id: string) => (
  <DetailFacts
    item={createItem({ id, studio: 'Madhouse', studios: ['Madhouse', 'Aniplex', 'MAPPA'] })}
    seasonGroups={[]}
    canViewAdmin={false}
  />
);

describe('DetailFacts', () => {
  it('names every studio once when opened, and only the first on the next title', async () => {
    const user = userEvent.setup();
    const { rerender } = render(facts('one'));
    const more = screen.getByRole('button', { name: 'Show all studios' });
    expect(more).toHaveTextContent('2 more');
    expect(screen.getByText('Madhouse')).toBeInTheDocument();
    expect(screen.queryByText('Aniplex')).not.toBeInTheDocument();

    await user.click(more);
    expect(screen.getByText('Aniplex')).toBeInTheDocument();
    expect(screen.getByText('MAPPA')).toBeInTheDocument();
    expect(screen.getAllByText('Madhouse')).toHaveLength(1);
    expect(more).not.toBeInTheDocument();

    rerender(facts('two'));
    expect(screen.queryByText('Aniplex')).not.toBeInTheDocument();
  });
});
