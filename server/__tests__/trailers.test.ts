import { describe, expect, it } from 'vitest';
import { pickTrailers } from '../services/trailers.js';

const video = (key: string, name: string, type = 'Trailer', site = 'YouTube') => ({
  key: key.padEnd(11, '0'),
  name,
  type,
  site,
});

describe('pickTrailers', () => {
  it('takes real trailers before teasers and the original language before a dub', () => {
    const keys = pickTrailers([
      video('teaser', 'Official Teaser', 'Teaser'),
      video('dub', 'Official English Trailer [Dubbed]'),
      video('fest', 'Festival Trailer'),
      video('sub', 'Official Trailer [Subtitled]'),
    ]);
    expect(keys).toEqual(['sub00000000', 'fest0000000', 'dub00000000', 'teaser00000']);
  });

  it('leaves out clips, other sites and broken keys', () => {
    expect(
      pickTrailers([
        video('clip', 'A Scene', 'Clip'),
        video('other', 'Official Trailer', 'Trailer', 'Vimeo'),
        { site: 'YouTube', type: 'Trailer', key: '"><script>' },
      ])
    ).toEqual([]);
    expect(pickTrailers(undefined)).toEqual([]);
  });
});
