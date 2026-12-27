import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SearchSites } from '../SearchSites';

describe('SearchSites', () => {
  it('says which site did not answer as soon as the search is over', () => {
    const render = (isSearching: boolean) =>
      renderToStaticMarkup(
        <SearchSites
          sites={[
            { name: 'Nyaa', state: 'done' },
            { name: 'TokyoTosho', state: 'failed' },
          ]}
          isSearching={isSearching}
        />
      );
    expect(render(false)).toContain('TokyoTosho did not answer');
    expect(render(false)).not.toContain('Nyaa did not answer');
    expect(render(true)).not.toContain('did not answer');
  });
});
