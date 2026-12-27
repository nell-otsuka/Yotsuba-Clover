import type { SubtitleSize } from '../types';

const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });
/** Codes that only Bazarr uses. */
const BAZARR_CODES: Record<string, string> = { pb: 'pt-BR', zt: 'zh-Hant', ea: 'es-419' };

/** "English" for "en". What is no language code stays as it is. */
export function nameLanguage(code: string): string {
  try {
    return LANGUAGE_NAMES.of(BAZARR_CODES[code] ?? code) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

export const SUBTITLE_SIZES: { id: SubtitleSize; label: string }[] = [
  { id: 'small', label: 'Small' },
  { id: 'normal', label: 'Normal' },
  { id: 'large', label: 'Large' },
  { id: 'xlarge', label: 'Extra Large' },
];

/** Text height as a share of the picture height, so a line covers the same part of the frame at any size. */
const SIZE_SHARE: Record<SubtitleSize, number> = {
  small: 0.034,
  normal: 0.042,
  large: 0.051,
  xlarge: 0.062,
};

/** Below this the text stops shrinking, so it stays readable on a phone. */
const MIN_FONT_PX = 12;

/** On a phone the picture is small but close to the eyes, so text takes a larger share of it. */
const TOUCH_SCALE = 1.25;
const TOUCH_MIN_PX: Record<SubtitleSize, number> = { small: 13, normal: 15, large: 17, xlarge: 20 };

export function subtitleFontPx(size: SubtitleSize, pictureHeight: number, touch = false): number {
  if (touch) {
    const px = Math.round(pictureHeight * SIZE_SHARE[size] * TOUCH_SCALE);
    return Math.max(TOUCH_MIN_PX[size], px);
  }
  return Math.max(MIN_FONT_PX, Math.round(pictureHeight * (SIZE_SHARE[size] ?? SIZE_SHARE.normal)));
}

export interface PictureBox {
  /** Size of the shown picture inside the player, without black bars. */
  width: number;
  height: number;
  /** Height of the black bar under the picture. */
  bottomBar: number;
  /** Full playback viewport dimensions, including black bars. */
  viewportWidth: number;
  viewportHeight: number;
}

/** Where an `object-contain` video draws its picture inside a box of the given size. */
export function fitPicture(
  boxWidth: number,
  boxHeight: number,
  videoWidth: number,
  videoHeight: number
): PictureBox {
  if (!videoWidth || !videoHeight || !boxWidth || !boxHeight) {
    return {
      width: boxWidth,
      height: boxHeight,
      bottomBar: 0,
      viewportWidth: boxWidth,
      viewportHeight: boxHeight,
    };
  }
  const scale = Math.min(boxWidth / videoWidth, boxHeight / videoHeight);
  const width = videoWidth * scale;
  const height = videoHeight * scale;
  return {
    width,
    height,
    bottomBar: (boxHeight - height) / 2,
    viewportWidth: boxWidth,
    viewportHeight: boxHeight,
  };
}

const HONORIFICS = [
  'san',
  'kun',
  'chan',
  'tan',
  'sama',
  'senpai',
  'sempai',
  'sensei',
  'dono',
  'hime',
  'kouhai',
  'kohai',
  'nee',
  'nii',
  'neesan',
  'niisan',
  'neechan',
  'niichan',
].join('|');

/** A Japanese honorific joined to a word with a hyphen, not followed by more letters. */
const HONORIFIC_SUFFIX = new RegExp(`(?<=\\p{L})-(?:${HONORIFICS})(?!\\p{L})`, 'giu');

/** WebVTT cue tags: c, i, b, u, ruby, rt, v, lang, and cue timestamps. */
const VTT_TAG_RE =
  /<\/?(?:c|i|b|u|ruby|rt|v|lang)(?:[.\s][^>]*)?>|<\d{1,2}(?::\d{2}){1,2}[.,]\d{1,3}>/gi;

/**
 * Cleans WebVTT / ASS-converted subtitle cue text for display:
 * 1. Handles honorific markers for fansub tools (`{**-kun}`): kept as `-kun`, or dropped.
 * 2. Strips all remaining `{...}` ASS override tags and inline comments.
 * 3. Strips WebVTT formatting/voice/lang/timestamp tags (preserving literal text like `<3`)
 *    and converts ASS `\N`, `\n`, and `\h` escapes.
 * 4. Removes honorifics written into the text when they are turned off.
 */
export function cleanCueText(raw: string, keepHonorifics = true): string {
  const text = raw
    .replace(/\{\*\*\s*(-[a-z0-9-]+)\s*\}/gi, keepHonorifics ? '$1' : '')
    .replace(/\{[^}]*\}/g, '')
    .replace(VTT_TAG_RE, '')
    .replace(/\\h/g, ' ')
    .replace(/\\N/gi, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
  return keepHonorifics ? text : text.replace(HONORIFIC_SUFFIX, '');
}

/** `COOPER:` or `MAN 2:` before what someone says. */
const SPEAKER_LABEL = /^(-\s*)?(?:DR\. |MR\. |MRS\. |MS\. )?[A-Z][A-Z0-9'&# ]+:\s*/gm;

/**
 * Leaves out `[door closes]`, `[Paul]` and lines with nothing but music notes. Round brackets and
 * `COOPER:` only stand for sounds and speakers in subtitles written for people who do not hear.
 */
export function hideSoundDescriptions(text: string, isSdh: boolean): string {
  let spoken = text.replace(/\[[^\]]*\]:?/g, '');
  if (isSdh) spoken = spoken.replace(/\([^)]*\):?/g, '').replace(SPEAKER_LABEL, '$1');
  return spoken
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .filter((line) => line && !/^[-\s♪♫#*]*$/.test(line))
    .join('\n');
}
