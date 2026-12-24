import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SearchSites } from '../SearchSites';

describe('SearchSites', () => {
  it('renders a keyboard-focusable warning trigger with linked tooltip for failed sites', () => {
    const html = renderToStaticMarkup(
      <SearchSites
        sites={[
          { name: 'Nyaa', state: 'done' },
          { name: 'TokyoTosho', state: 'failed' },
        ]}
        isSearching={false}
      />
    );

    expect(html).toContain('<button type="button"');
    expect(html).toContain('aria-label="TokyoTosho: did not answer"');
    expect(html).toContain('focus-visible:');
    expect(html).toContain('role="tooltip"');
    expect(html).toContain('Did not answer');
    const describedBy = /aria-describedby="([^"]+)"/.exec(html)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
  });
});
