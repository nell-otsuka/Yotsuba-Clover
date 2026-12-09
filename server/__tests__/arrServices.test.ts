import { describe, expect, it } from 'vitest';
import { formatCountdownLabel } from '../services/arrClient.js';
import { isSeerrItemAnime } from '../services/seerrClient.js';
import { extractXmlApiKey, extractYamlApiKey } from '../services/serviceKeyLoader.js';

describe('homeserver arr helpers', () => {
  it('extracts API keys from Sonarr/Radarr XML and Bazarr YAML', () => {
    expect(extractXmlApiKey('<Config><ApiKey>abc123xyz</ApiKey></Config>')).toBe('abc123xyz');
    expect(extractYamlApiKey('auth:\n  apikey: baz_987654\n  type: none')).toBe('baz_987654');
  });

  it('classifies Japanese animation as anime while leaving western animation as movies/tv', () => {
    expect(isSeerrItemAnime({ genreIds: [16, 18], originalLanguage: 'ja' })).toBe(true);
    expect(isSeerrItemAnime({ genreIds: [16, 35], originalLanguage: 'en', originCountry: ['US'] })).toBe(
      false
    );
  });

  it('formats upcoming countdown labels accurately', () => {
    const now = Date.UTC(2026, 5, 1, 12, 0, 0);
    expect(formatCountdownLabel(new Date(now + 5 * 3_600_000).toISOString(), now)).toBe('In 5h');
    expect(formatCountdownLabel(new Date(now + 52 * 3_600_000).toISOString(), now)).toBe('In 2d 4h');
    expect(formatCountdownLabel(new Date(now - 1000).toISOString(), now)).toBe('Aired');
  });
});
