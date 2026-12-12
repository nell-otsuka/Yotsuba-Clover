import { describe, expect, it } from 'vitest';
import { cleanCueText } from '../subtitles';

describe('cleanCueText', () => {
  it('unwraps Aegisub honorific markers cleanly', () => {
    expect(cleanCueText('What do you think, Nakazawa{**-kun}?!')).toBe(
      'What do you think, Nakazawa-kun?!'
    );
    expect(cleanCueText('Madoka{**-san}, Sayaka{**-chan}, Mami{**-senpai}')).toBe(
      'Madoka-san, Sayaka-chan, Mami-senpai'
    );
    expect(cleanCueText('Saotome{**-sensei} and Onii{**-sama}')).toBe(
      'Saotome-sensei and Onii-sama'
    );
  });

  it('strips ASS override tags and arbitrary inline comment blocks', () => {
    expect(cleanCueText('{\\an8\\pos(640,50)}Top sign')).toBe('Top sign');
    expect(cleanCueText('{TS note: sign}Hello {**translator comment}world')).toBe('Hello world');
    expect(cleanCueText('{\\i1}Whispering{\\i0}')).toBe('Whispering');
  });

  it('strips HTML tags and converts ASS line breaks and hard spaces', () => {
    expect(cleanCueText('<i>First line</i>\\N<b>Second\\hline</b>')).toBe(
      'First line\nSecond line'
    );
    expect(cleanCueText('Line one \\n Line two')).toBe('Line one\nLine two');
  });

  it('handles combined honorifics, ASS tags, and formatting together', () => {
    expect(
      cleanCueText('{\\an8}Hey {comment}Homura{**-chan},\\Nwait\\hfor me!')
    ).toBe('Hey Homura-chan,\nwait for me!');
  });
});
