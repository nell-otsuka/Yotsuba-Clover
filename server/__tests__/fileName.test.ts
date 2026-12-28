import { describe, expect, it } from 'vitest';
import { externalTrackKey } from '../store/subtitleVisibilityStore.js';
import { fileNameOf } from '../utils/fileName.js';

describe('names of files on other computers', () => {
  it('are read from Windows and Linux paths', () => {
    expect(fileNameOf('C:\\Media\\Harbour Film.en.srt')).toBe('Harbour Film.en.srt');
    expect(fileNameOf('/media/Harbour Film.en.srt')).toBe('Harbour Film.en.srt');
  });

  it('give one key for the same subtitle file', () => {
    expect(externalTrackKey('D:\\Media\\Harbour Film.EN.srt')).toBe('ext:harbour film.en.srt');
    expect(externalTrackKey('/data/media/harbour film.en.srt')).toBe('ext:harbour film.en.srt');
  });
});
