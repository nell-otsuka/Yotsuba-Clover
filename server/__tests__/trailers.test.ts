import { describe, expect, it } from 'vitest';
import { listTrailers } from '../services/trailers.js';

const video = (key: string, name: string, type = 'Trailer', site = 'YouTube') => ({
  key: key.padEnd(11, '0'),
  name,
  type,
  site,
});

describe('listTrailers', () => {
  it('lists every trailer, teasers and dubs after the others', () => {
    const names = listTrailers([
      video('teaser', 'First Look', 'Teaser'),
      video('dub', 'English Trailer [Dubbed]'),
      video('two', 'Trailer 2'),
      video('one', 'Trailer 1'),
      video('two', 'The Same Again'),
    ]).map((t) => t.name);
    expect(names).toEqual(['Trailer 2', 'Trailer 1', 'English Trailer [Dubbed]', 'First Look']);
  });

  it('leaves out clips, other sites and broken keys', () => {
    expect(
      listTrailers([
        video('clip', 'A Scene', 'Clip'),
        video('other', 'Official Trailer', 'Trailer', 'Vimeo'),
        { site: 'YouTube', type: 'Trailer', key: '"><script>' },
      ])
    ).toEqual([]);
    expect(listTrailers(undefined)).toEqual([]);
  });
});
