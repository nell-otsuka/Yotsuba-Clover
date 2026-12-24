import { describe, expect, it } from 'vitest';
import { AniListMatchResponse } from '../../api/anilistApi';
import { aniListDetails, aniListEntryLabel, aniListPlanLabel } from '../anilist';

const media = { id: 1, format: 'TV', episodes: 12, year: 2011, title: { english: 'Madoka' } };
const match = (rest: Partial<AniListMatchResponse>): AniListMatchResponse => ({
  state: 'auto',
  partKey: 'tmdb-tv-1:1',
  media,
  ...rest,
});

describe('AniList labels', () => {
  it('describes the entry', () => {
    expect(aniListDetails(media)).toBe('TV · 2011 · 12 eps');
    expect(aniListEntryLabel(match({ entry: { status: 'CURRENT', progress: 4 } }))).toBe(
      'Watching · 4 / 12',
    );
    expect(aniListEntryLabel(match({ entry: null }))).toBe('Not on your list');
  });

  it('says what will happen', () => {
    expect(
      aniListPlanLabel(match({ entry: { status: 'COMPLETED', progress: 12 }, plan: null }), false),
    ).toBe('Already completed, nothing will change');
    expect(
      aniListPlanLabel(
        match({ entry: { status: 'CURRENT', progress: 4 }, plan: { progress: 5 } }),
        false,
      ),
    ).toBe('Episode 5 will be saved');
    expect(
      aniListPlanLabel(
        match({
          entry: { status: 'CURRENT', progress: 11 },
          plan: { progress: 12, status: 'COMPLETED' },
        }),
        false,
      ),
    ).toBe('Episode 12 will be saved and marked Completed');
    expect(
      aniListPlanLabel(match({ entry: null, plan: { progress: 1, status: 'CURRENT' } }), false),
    ).toBe('Episode 1 will be saved and marked Watching');
    expect(
      aniListPlanLabel(match({ entry: null, plan: { progress: 1, status: 'COMPLETED' } }), true),
    ).toBe('Will be marked Completed');
  });
});
