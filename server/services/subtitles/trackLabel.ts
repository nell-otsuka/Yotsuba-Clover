import type { JellyfinMediaStreamDto } from '../jellyfinClient.js';

const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });

export function formatLangName(code?: string): string {
  if (!code) return 'Unknown';
  if (/^(und|mis|zxx)$/i.test(code)) return 'Unknown';
  try {
    const name = LANGUAGE_NAMES.of(code);
    if (name && name.toLowerCase() !== code.toLowerCase()) return name;
  } catch {
    // Not a language code
  }
  return code.toUpperCase();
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
    .replace(new RegExp(`^${lang.replace(/[()]/g, '\\$&')}(?!\\w)[\\s-]*`, 'i'), '')
    .replace(/^[[(]([^\])]*)[\])]$/, '$1')
    .trim();
  const details = [
    isSignsOrForced && !/signs|songs/i.test(title) ? 'Signs & Songs' : '',
    title,
    s.IsHearingImpaired && !/\bsdh\b/i.test(title) ? 'SDH' : '',
  ].filter(Boolean);
  return { label: [lang, details.join(', ')].filter(Boolean).join(' '), isSignsOrForced };
}
