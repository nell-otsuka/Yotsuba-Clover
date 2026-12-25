import { describe, expect, it } from 'vitest';
import { subtitleTrackRank } from '../routes/playbackRoutes.js';
import { readLanguage } from '../services/downloads/releaseName.js';
import { isLanguage } from '../utils/languages.js';

describe('isLanguage', () => {
  it('knows every way to write a language', () => {
    for (const code of ['fr', 'fre', 'FRA', 'fr-CA']) expect(isLanguage(code, 'fr')).toBe(true);
    expect(isLanguage('pb', 'pt')).toBe(true);
    expect(isLanguage('nob', 'no')).toBe(true);
    expect(isLanguage('en', 'fr')).toBe(false);
    expect(isLanguage(undefined, 'en')).toBe(false);
  });
});

describe('subtitle language', () => {
  const read = (name: string, subtitleLanguage: string, categories: number[] = []) =>
    readLanguage(name, categories, { anime: true, inOwnLanguage: false, subtitleLanguage })
      .subtitles;

  it('finds the chosen language in the name of a release', () => {
    expect(read('[Group] Moon Garden - 01 VOSTFR [1080p]', 'fr')).toBe('wanted');
    expect(read('[Group] Moon Garden - 01 VOSTFR [1080p]', 'en')).toBe('other');
    expect(read('Moon.Garden.S01.GERMAN.1080p.WEB', 'de')).toBe('wanted');
    expect(read('Moon Garden S01 [Português]', 'pt')).toBe('wanted');
    expect(read('Moon Garden S01 1080p Eng Sub', 'fr')).toBe('other');
    expect(read('Moon Garden S01 1080p Multi-Subs', 'fr')).toBe('wanted');
    expect(read('Moon Garden S01 1080p', 'fr')).toBe('unknown');
  });

  it('does not take a part of a word for a language', () => {
    expect(read('Italics Desperado S01 1080p', 'it')).toBe('unknown');
    expect(read('Desperado S01 1080p', 'es')).toBe('unknown');
  });

  it('puts full subtitles in the chosen language first', () => {
    const tracks = [
      { language: 'eng', label: 'English', codec: 'ass' },
      { language: 'fre', label: 'French · Signs & Songs', codec: 'ass', isSignsOrForced: true },
      { language: 'fre', label: 'French', codec: 'subrip' },
    ];
    const ranked = tracks.sort((a, b) => subtitleTrackRank(a, 'fr') - subtitleTrackRank(b, 'fr'));
    expect(ranked[0].label).toBe('French');
    expect(ranked[1].label).toContain('Signs');
  });
});
