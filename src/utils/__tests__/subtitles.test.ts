import { describe, expect, it } from 'vitest';
import {
  cleanCueText,
  hideSoundDescriptions,
  fitPicture,
  nameLanguage,
  subtitleFontPx,
} from '../subtitles';

describe('nameLanguage', () => {
  it('knows the codes of Bazarr and keeps what is no code', () => {
    expect(['en', 'pb', 'x!'].map(nameLanguage)).toEqual(['English', 'Brazilian Portuguese', 'X!']);
  });
});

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

  it('strips WebVTT formatting, voice, lang, ruby, and timestamp tags while preserving literal angle brackets', () => {
    expect(cleanCueText('<i>First line</i>\\N<b>Second\\hline</b>')).toBe(
      'First line\nSecond line'
    );
    expect(cleanCueText('Line one \\n Line two')).toBe('Line one\nLine two');
    expect(cleanCueText('<c.yellow><v Alice>Hello</v></c> <lang ja>world</lang>')).toBe(
      'Hello world'
    );
    expect(cleanCueText('<ruby>漢<rt>かん</rt></ruby> <00:01:02.345><u>now</u>')).toBe(
      '漢かん now'
    );
    expect(cleanCueText('I <3 anime')).toBe('I <3 anime');
    expect(cleanCueText('I <3 you > everyone')).toBe('I <3 you > everyone');
    expect(cleanCueText('<cat> and <cool> stay intact')).toBe('<cat> and <cool> stay intact');
  });

  it('handles combined honorifics, ASS tags, and formatting together', () => {
    expect(cleanCueText('{\\an8}Hey {comment}Homura{**-chan},\\Nwait\\hfor me!')).toBe(
      'Hey Homura-chan,\nwait for me!'
    );
  });
});

describe('cleanCueText without honorifics', () => {
  const clean = (raw: string) => cleanCueText(raw, false);

  it('removes honorifics joined to a word with a hyphen', () => {
    expect(clean('Araragi-kun, wait!')).toBe('Araragi, wait!');
    expect(clean('Madoka-san and Mami-senpai')).toBe('Madoka and Mami');
    expect(clean('Thank you, Onii-chan.')).toBe('Thank you, Onii.');
    expect(clean('Saotome-Sensei?')).toBe('Saotome?');
  });

  it('drops fansub honorific markers', () => {
    expect(clean('What do you think, Nakazawa{**-kun}?!')).toBe('What do you think, Nakazawa?!');
  });

  it('keeps names and words that only look like honorifics', () => {
    expect(clean('Sanji and Kunimitsu')).toBe('Sanji and Kunimitsu');
    expect(clean('Jean-Luc met Mary-Sanders')).toBe('Jean-Luc met Mary-Sanders');
    expect(clean('Chan is here')).toBe('Chan is here');
    expect(clean('a self-sacrifice - san')).toBe('a self-sacrifice - san');
    expect(clean('Sung Jin-han and Yoo Hee-shi')).toBe('Sung Jin-han and Yoo Hee-shi');
  });

  it('keeps honorifics when they are on', () => {
    expect(cleanCueText('Araragi-kun{**-san}')).toBe('Araragi-kun-san');
  });
});

describe('hideSoundDescriptions', () => {
  it('leaves out sounds, speakers and bare music notes', () => {
    expect(hideSoundDescriptions('[door closes]', true)).toBe('');
    expect(hideSoundDescriptions('[Mika] Wait for me.', true)).toBe('Wait for me.');
    expect(hideSoundDescriptions('[rhythmic music\nplaying]', true)).toBe('');
    expect(hideSoundDescriptions('- [sighs]\n- COOK: Dinner is ready.', true)).toBe(
      '- Dinner is ready.'
    );
    expect(hideSoundDescriptions('♪ ♪', true)).toBe('');
  });

  it('keeps lyrics, signs and normal brackets', () => {
    expect(hideSoundDescriptions('♪ Over the sea ♪', true)).toBe('♪ Over the sea ♪');
    expect(hideSoundDescriptions('(Is she serious?)', false)).toBe('(Is she serious?)');
    expect(hideSoundDescriptions('HARBOUR: 2 KM', false)).toBe('HARBOUR: 2 KM');
    expect(hideSoundDescriptions('Remember: be quiet.', true)).toBe('Remember: be quiet.');
  });
});

describe('subtitle size', () => {
  it('follows the picture height', () => {
    expect(subtitleFontPx('normal', 1080)).toBeGreaterThan(subtitleFontPx('normal', 540));
    expect(subtitleFontPx('normal', 1080) / 1080).toBeCloseTo(
      subtitleFontPx('normal', 540) / 540,
      2
    );
    expect(subtitleFontPx('xlarge', 720)).toBeGreaterThan(subtitleFontPx('large', 720));
    expect(subtitleFontPx('small', 720)).toBeLessThan(subtitleFontPx('normal', 720));
  });

  it('stays readable on small screens', () => {
    expect(subtitleFontPx('small', 150)).toBe(12);
    expect(subtitleFontPx('normal', 219, true)).toBe(15);
    expect(subtitleFontPx('normal', 390, true)).toBe(20);
  });

  it('finds the picture inside black bars while keeping viewport dimensions', () => {
    expect(fitPicture(1920, 1200, 1920, 1080)).toEqual({
      width: 1920,
      height: 1080,
      bottomBar: 60,
      viewportWidth: 1920,
      viewportHeight: 1200,
    });
    expect(fitPicture(1000, 1000, 0, 0)).toEqual({
      width: 1000,
      height: 1000,
      bottomBar: 0,
      viewportWidth: 1000,
      viewportHeight: 1000,
    });
    const tall = fitPicture(2000, 1000, 1920, 1080);
    expect(tall.height).toBe(1000);
    expect(tall.bottomBar).toBe(0);
    expect(tall.viewportWidth).toBe(2000);
    expect(tall.viewportHeight).toBe(1000);
  });
});
