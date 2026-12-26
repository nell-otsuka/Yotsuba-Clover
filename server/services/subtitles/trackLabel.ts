import { JellyfinMediaStreamDto } from '../jellyfinClient.js';

const LANG_NAMES: Record<string, string> = {
  en: 'English',
  eng: 'English',
  ja: 'Japanese',
  jpn: 'Japanese',
  fr: 'French',
  fre: 'French',
  fra: 'French',
  de: 'German',
  ger: 'German',
  deu: 'German',
  es: 'Spanish',
  spa: 'Spanish',
  it: 'Italian',
  ita: 'Italian',
  pt: 'Portuguese',
  por: 'Portuguese',
  ko: 'Korean',
  kor: 'Korean',
  zh: 'Chinese',
  zho: 'Chinese',
  chi: 'Chinese',
  ru: 'Russian',
  rus: 'Russian',
};

export function formatLangName(code?: string): string {
  if (!code) return 'Unknown';
  const c = code.toLowerCase();
  return LANG_NAMES[c] || code.toUpperCase();
}

/**
 * Names a subtitle from its own title and flags. Jellyfin's display title is not used for the name,
 * because it is written in the language of the server.
 */
export function formatSubtitleLabel(
  s: Pick<
    JellyfinMediaStreamDto,
    'Language' | 'Title' | 'DisplayTitle' | 'IsForced' | 'IsHearingImpaired'
  >,
  fit?: { status: string; language: string }
): { label: string; isSignsOrForced: boolean } {
  const lang = formatLangName(s.Language || fit?.language);
  if (fit?.status === 'partial') {
    return { label: `${lang} Foreign Lines Only`, isSignsOrForced: true };
  }
  const isSignsOrForced =
    Boolean(s.IsForced) ||
    /signs|songs|forced|lyrics/i.test(`${s.Title || ''} ${s.DisplayTitle || ''}`);
  const title = (s.Title || '')
    .replace(/^english\s*subs?\s*/i, '')
    .replace(new RegExp(`^${lang}\\b[\\s-]*`, 'i'), '')
    .replace(/^[[(]([^\])]*)[\])]$/, '$1')
    .trim();
  const details = [
    isSignsOrForced && !/signs|songs/i.test(title) ? 'Signs & Songs' : '',
    title,
    s.IsHearingImpaired && !/\bsdh\b/i.test(title) ? 'SDH' : '',
  ].filter(Boolean);
  return { label: [lang, details.join(', ')].filter(Boolean).join(' '), isSignsOrForced };
}
