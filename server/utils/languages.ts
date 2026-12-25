import { normalizeSubtitleLanguage } from '../store/subtitleVisibilityStore.js';

export interface Language {
  /** Two letters, as in Bazarr. */
  code: string;
  name: string;
}

/** Languages that can be chosen for subtitles. */
export const LANGUAGES: Language[] = [
  { code: 'ar', name: 'Arabic' },
  { code: 'zh', name: 'Chinese' },
  { code: 'cs', name: 'Czech' },
  { code: 'da', name: 'Danish' },
  { code: 'nl', name: 'Dutch' },
  { code: 'en', name: 'English' },
  { code: 'fi', name: 'Finnish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'el', name: 'Greek' },
  { code: 'he', name: 'Hebrew' },
  { code: 'hu', name: 'Hungarian' },
  { code: 'id', name: 'Indonesian' },
  { code: 'it', name: 'Italian' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'no', name: 'Norwegian' },
  { code: 'pl', name: 'Polish' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'ro', name: 'Romanian' },
  { code: 'ru', name: 'Russian' },
  { code: 'es', name: 'Spanish' },
  { code: 'sv', name: 'Swedish' },
  { code: 'th', name: 'Thai' },
  { code: 'tr', name: 'Turkish' },
  { code: 'uk', name: 'Ukrainian' },
  { code: 'vi', name: 'Vietnamese' },
];

export const DEFAULT_LANGUAGE = 'en';

/** Bazarr's own codes for a variant of a language. */
const VARIANTS: Record<string, string> = {
  pb: 'pt',
  zt: 'zh',
  ea: 'es',
  nb: 'no',
  nn: 'no',
  nob: 'no',
};

export function getLanguage(code: string): Language {
  return LANGUAGES.find((l) => l.code === code) ?? { code: 'en', name: 'English' };
}

/** Compares codes of two or three letters, with or without a country. */
export function isLanguage(code: string | undefined, wanted: string): boolean {
  if (!code) return false;
  const base = (value: string) => {
    const [short] = value.toLowerCase().split(/[-_]/);
    return normalizeSubtitleLanguage(VARIANTS[short] ?? short);
  };
  return base(code) === base(wanted);
}
