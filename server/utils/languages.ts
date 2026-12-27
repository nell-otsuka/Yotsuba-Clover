/** Maps ISO 639-1 and ISO 639-2/B/T language codes to a canonical ISO 639-2/T code. */
const ISO_GROUPS: readonly (readonly string[])[] = [
  ['ara', 'ar'], ['bul', 'bg'], ['cat', 'ca'], ['ces', 'cs', 'cze'],
  ['dan', 'da'], ['deu', 'de', 'ger'], ['ell', 'el', 'gre'], ['eng', 'en'],
  ['spa', 'es'], ['eus', 'eu', 'baq'], ['fas', 'fa', 'per'], ['fin', 'fi'],
  ['fra', 'fr', 'fre'], ['heb', 'he'], ['hin', 'hi'], ['hrv', 'hr'],
  ['hun', 'hu'], ['ind', 'id'], ['ita', 'it'], ['jpn', 'ja'],
  ['kor', 'ko'], ['msa', 'ms', 'may'], ['nob', 'nb'], ['nld', 'nl', 'dut'],
  ['nno', 'nn'], ['nor', 'no'], ['pol', 'pl'], ['por', 'pt'],
  ['ron', 'ro', 'rum'], ['rus', 'ru'], ['slk', 'sk', 'slo'], ['srp', 'sr'],
  ['swe', 'sv'], ['tha', 'th'], ['tgl', 'tl'], ['tur', 'tr'],
  ['ukr', 'uk'], ['vie', 'vi'], ['zho', 'zh', 'chi'],
];

export const ISO_LANG_CANONICAL: Record<string, string> = Object.fromEntries(
  ISO_GROUPS.flatMap(([canonical, ...aliases]) => [
    [canonical, canonical],
    ...aliases.map((alias) => [alias, canonical] as const),
  ])
);

/** Every code of a language, such as fr, fre and fra. */
export function listLanguageCodes(code: string): string[] {
  const wanted = ISO_LANG_CANONICAL[code];
  return Object.keys(ISO_LANG_CANONICAL).filter((c) => ISO_LANG_CANONICAL[c] === wanted);
}

/** Normalizes ISO 639-1, ISO 639-2/B, and ISO 639-2/T language codes while preserving regional subtags. */
export function normalizeSubtitleLanguage(language: string): string {
  const raw = language.trim().toLowerCase().replace(/_/g, '-');
  if (!raw) return 'und';
  const [base, ...rest] = raw.split('-');
  const mapped = ISO_LANG_CANONICAL[base] || base;
  return rest.length > 0 ? [mapped, ...rest].join('-') : mapped;
}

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
