import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SearchSites } from '../SearchSites';

describe('SearchSites', () => {
  it('says which site did not answer as soon as the search is over', () => {
    const sites = (isSearching: boolean) => (
      <SearchSites
        sites={[
          { name: 'Nyaa', state: 'done' },
          { name: 'TokyoTosho', state: 'failed' },
        ]}
        isSearching={isSearching}
      />
    );
    const { rerender } = render(sites(true));
    expect(screen.queryByText(/did not answer/)).not.toBeInTheDocument();
    rerender(sites(false));
    expect(screen.getByText(/did not answer/)).toHaveTextContent('TokyoTosho did not answer');
    expect(screen.queryByText(/Nyaa did not answer/)).not.toBeInTheDocument();
  });
});
