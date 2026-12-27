import { describe, expect, it } from 'vitest';
import { labelAudioTracks } from '../routes/playbackRoutes.js';
import { formatLangName } from '../services/subtitles/trackLabel.js';

const track = (Language: string, Codec: string, Channels: number) => ({
  Index: 0,
  Type: 'Audio' as const,
  Language,
  Codec,
  Channels,
});

describe('track names', () => {
  it('knows the codes that files use', () => {
    const codes = ['ara', 'pol', 'dut', 'cze', 'ja', 'fre', 'und', 'qaa', 'not a code'];
    expect(codes.map(formatLangName)).toEqual([
      'Arabic',
      'Polish',
      'Dutch',
      'Czech',
      'Japanese',
      'French',
      'Unknown',
      'QAA',
      'NOT A CODE',
    ]);
  });

  it('names the codec only where two audio tracks would read the same', () => {
    expect(
      labelAudioTracks([track('jpn', 'flac', 2), track('eng', 'aac', 6), track('eng', 'dts', 6)])
    ).toEqual(['Japanese 2.0', 'English 5.1 AAC', 'English 5.1 DTS']);
  });
});
