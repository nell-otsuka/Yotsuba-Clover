import { describe, expect, it } from 'vitest';
import { mergeCast } from '../services/castList.js';

describe('mergeCast', () => {
  it('lists a person once and joins their roles', () => {
    const cast = mergeCast([
      { personId: 7, name: 'Aoi Yuki', character: 'Madoka Kaname', profile: null },
      { personId: 8, name: 'Chiwa Saito', character: 'Homura Akemi', profile: '/h.jpg' },
      { personId: 7, name: 'Aoi Yuki', character: 'Ultimate Madoka', profile: '/m.jpg' },
      { personId: 7, name: 'Aoi Yuki', character: 'Madoka Kaname', profile: null },
    ]);
    expect(cast).toEqual([
      { name: 'Aoi Yuki', character: 'Madoka Kaname, Ultimate Madoka', profile: '/m.jpg' },
      { name: 'Chiwa Saito', character: 'Homura Akemi', profile: '/h.jpg' },
    ]);
  });

  it('matches by name when there is no id', () => {
    const cast = mergeCast([
      { name: 'Aoi Yuki', character: '', profile: null },
      { name: 'aoi yuki ', character: 'Madoka', profile: null },
    ]);
    expect(cast).toEqual([{ name: 'Aoi Yuki', character: 'Madoka', profile: null }]);
  });

  it('keeps the limit in people, not credits', () => {
    const credits = [1, 1, 2, 3].map((id) => ({
      personId: id,
      name: `P${id}`,
      character: `R${id}`,
      profile: null,
    }));
    expect(mergeCast(credits, 2).map((c) => c.name)).toEqual(['P1', 'P2']);
  });
});
