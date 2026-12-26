import { describe, expect, it } from 'vitest';
import { findSameTrack } from '../trackChoice';

const tracks = [
  { index: 1, language: 'eng', label: 'English' },
  { index: 2, language: 'eng', label: 'English (Signs)', isSignsOrForced: true },
  { index: 3, language: 'fre', label: 'French', hidden: true },
  { index: 4, language: 'eng', label: 'English SDH' },
];

describe('findSameTrack', () => {
  it('prefers the same name, then the same language', () => {
    expect(findSameTrack(tracks, { language: 'eng', label: 'English SDH' })?.index).toBe(4);
    expect(findSameTrack(tracks, { language: 'eng', label: 'English (Group)' })?.index).toBe(1);
  });

  it('never swaps full subtitles for signs, or picks a hidden one', () => {
    expect(
      findSameTrack(tracks, { language: 'eng', label: 'Songs', isSignsOrForced: true })?.index
    ).toBe(2);
    expect(findSameTrack(tracks, { language: 'fre', label: 'French' })).toBeUndefined();
  });
});
