/** Everything that can be read from the name of a release, without asking another service. */

import { getLanguage } from '../../utils/languages.js';

export type Resolution = 2160 | 1080 | 720 | 576 | 480;
export type ReleaseSource = 'Blu-ray' | 'Web' | 'TV' | 'DVD';
export type ReleaseAudio = 'original' | 'dual' | 'dubbed' | 'unknown';
export type ReleaseSubtitles = 'wanted' | 'other' | 'none' | 'unknown';

export interface KnownTitle {
  title: string;
  /** The season this title stands for, or null when it stands for the whole series. */
  season: number | null;
  /** The episode it starts with, when it stands for a later part of the season. */
  startsAt?: number;
}

export interface ReleaseLanguage {
  audio: ReleaseAudio;
  subtitles: ReleaseSubtitles;
  /** Subtitles in another language that are part of the picture. */
  burnedIn: boolean;
}

/** Nyaa sorts its releases by language. Prowlarr passes the category on with these numbers. */
const NYAA_ENGLISH = 127720;
const NYAA_OTHER_LANGUAGE = 131088;
const NYAA_RAW = 134634;

const DUB =
  /\b(?:(?:eng(?:lish)?|ger(?:man)?|deu(?:tsch)?|fre(?:nch)?|ita(?:lian)?|spa(?:nish)?|korean|chinese|mandarin|hindi|tamil|telugu|arabic|greek|russian|latino|castellano)[ ._-]*dub(?:bed|s)?|dub(?:bed|lado)?|vf|vff|truefrench)\b|中配|國語|国语|台配/i;
const SEVERAL_AUDIO = /\b(?:dual|multi|[2-9])[ ._-]*audios?\b|\bdual\b|\bmulti\b(?![ ._-]*sub)/i;
const ENGLISH_SUBS =
  /\beng(?:lish)?[ ._-]*(?:soft[ ._-]*)?sub(?:s|bed|titles?)?\b|\besubs?\b|\[eng\]|\(eng\b/i;
const SEVERAL_SUBS =
  /\bmulti(?:ple)?[ ._-]*(?:lang(?:uage)?[ ._-]*)?sub(?:s|titles?)?\b|\bmsubs?\b/i;
const OTHER_SUBS =
  /\bvost(?:fr|a)?\b|\bsubfrench\b|\bsub[ ._]?(?:esp|español|ita|french|spanish|arabic)\b|\b(?:arabic|greek|spanish|french|german|italian|swedish|nordic|indo(?:nesian)?|thai)[ ._-]*subs?\b|\blegendado\b|\bswesub\b|\bpt-?br\b|\bch[st]\b|[简繁簡][日体體中]|中文|字幕/i;
/** Other names of a language in releases, next to its English name. */
const LANGUAGE_TAGS: Record<string, string> = {
  ar: 'ara',
  cs: 'cze|ces|czsub',
  da: 'dan|nordic',
  de: 'ger|deu|deutsch',
  el: 'gre|greeksubs?',
  es: 'spa|esp|español|castellano|latino',
  fi: 'nordic',
  fr: 'fre|fra|français|vostf?r?|subfrench|vff|vfq|truefrench',
  hu: 'hun',
  id: 'indo',
  it: 'ita',
  ja: 'jpn|jap',
  ko: 'kor',
  nl: 'dut|nld',
  no: 'nor|nordic',
  pl: 'pol|plsub',
  pt: 'por|português|pt-?br|legendado|dublado',
  ro: 'rum|ron|rosub',
  ru: 'rus',
  sv: 'swe|swesub|nordic',
  th: 'tha',
  tr: 'tur',
  uk: 'ukr',
  vi: 'vie|vietsub',
  zh: 'chi|zho|ch[st]|mandarin',
};
const CHINESE_TEXT = /[简繁簡][日体體中]|中文|字幕/;

function namesLanguage(text: string, language: string): boolean {
  if (language === 'zh' && CHINESE_TEXT.test(text)) return true;
  const names = [getLanguage(language).name, LANGUAGE_TAGS[language]].filter(Boolean).join('|');
  // \b does not know letters such as ç
  return new RegExp(`(?<![\\p{L}\\d])(?:${names})(?:[ ._-]*subs?)?(?![\\p{L}\\d])`, 'iu').test(text);
}

const BURNED_IN = /\bhard[ ._-]*(?:coded[ ._-]*)?subs?(?:bed)?\b|\bhc\b|内嵌|內嵌|\[baha\]/i;

const SOURCES: [ReleaseSource, RegExp][] = [
  ['Blu-ray', /\bb(?:d|lu-?ray)(?:[ ._-]?(?:rip|remux|mv|1080p?|720p?))?\b|\bbrrip\b|\bremux\b/i],
  ['Web', /\bweb(?:[ ._-]?(?:rip|dl))?\b|\b(?:cr|amzn|nf|dsnp|hulu|hidive|baha|viu|adn)\b/i],
  ['DVD', /\bdvd(?:[ ._-]?(?:rip|5|9|r|iso))?\b/i],
  ['TV', /\b(?:hd|pd|ds)?tv(?:[ ._-]?rip)?\b/i],
];

export function readResolution(name: string): Resolution | null {
  const height = /(?:\b|bd)(2160|1080|720|576|480)[pi]\b|\b\d{3,4}\s*[x×]\s*(2160|1080|720|576|480)\b/i.exec(
    name.replace(/_/g, ' ').replace(/р\b/g, 'p')
  );
  if (height) return Number(height[1] ?? height[2]) as Resolution;
  return /\b(?:4k|uhd)\b/i.test(name) ? 2160 : null;
}

export function readSource(name: string): ReleaseSource | null {
  const spaced = name.replace(/_/g, ' ');
  return SOURCES.find(([, pattern]) => pattern.test(spaced))?.[0] ?? null;
}

export function readGroup(name: string): string | null {
  const bracket = /^\s*[[【]([^\]】]{2,40})[\]】]/.exec(name);
  if (bracket) return bracket[1].trim();
  const afterCodec =
    /(?:26[45]|hevc|avc|av1|aac[\d. ]*|ddp?[\d. ]*|flac[\d. ]*|opus|ac3|dts|xvid|divx|dl|rip|remux)-([A-Za-z0-9]{2,20})\b/i;
  return afterCodec.exec(name)?.[1] ?? null;
}

interface LanguageSignals {
  text: string;
  isRaw: boolean;
  isOther: boolean;
  isEnglish: boolean;
  opts: { anime: boolean; inOwnLanguage: boolean; subtitleLanguage: string };
}

interface SubtitleSignals extends LanguageSignals {
  audio: ReleaseAudio;
  wantsEnglish: boolean;
  hasEnglish: boolean;
  hasWanted: boolean;
}

const NO_DUB = /\b(?:no|non)[ ._-]*dub/i;

const AUDIO_RULES: [ReleaseAudio, (s: LanguageSignals) => boolean][] = [
  ['dual', (s) => SEVERAL_AUDIO.test(s.text)],
  ['dubbed', (s) => DUB.test(s.text) && !NO_DUB.test(s.text)],
  ['original', (s) => s.opts.anime || s.isRaw || s.isEnglish || s.isOther || s.opts.inOwnLanguage],
];

const SUBTITLE_RULES: [(s: SubtitleSignals) => boolean, (s: SubtitleSignals) => ReleaseSubtitles][] = [
  [(s) => SEVERAL_SUBS.test(s.text) || s.hasWanted, () => 'wanted'],
  [(s) => s.hasEnglish || s.isOther || OTHER_SUBS.test(s.text), () => 'other'],
  [(s) => s.isRaw, () => 'none'],
  [(s) => s.isEnglish && s.audio !== 'dubbed', (s) => (s.wantsEnglish ? 'wanted' : 'other')],
];

export function readLanguage(
  name: string,
  categories: number[],
  opts: { anime: boolean; inOwnLanguage: boolean; subtitleLanguage: string }
): ReleaseLanguage {
  const signals: LanguageSignals = {
    text: name.replace(/_/g, ' '),
    isRaw: categories.includes(NYAA_RAW),
    isOther: categories.includes(NYAA_OTHER_LANGUAGE),
    isEnglish: categories.includes(NYAA_ENGLISH),
    opts,
  };
  const audio = AUDIO_RULES.find(([, test]) => test(signals))?.[0] ?? 'unknown';
  const wantsEnglish = opts.subtitleLanguage === 'en';
  const hasEnglish = ENGLISH_SUBS.test(signals.text);
  const subSignals: SubtitleSignals = {
    ...signals,
    audio,
    wantsEnglish,
    hasEnglish,
    hasWanted: wantsEnglish ? hasEnglish : namesLanguage(signals.text, opts.subtitleLanguage),
  };
  const matchedSub = SUBTITLE_RULES.find(([test]) => test(subSignals));
  const subtitles: ReleaseSubtitles = matchedSub ? matchedSub[1](subSignals) : 'unknown';

  return { audio, subtitles, burnedIn: subtitles !== 'wanted' && BURNED_IN.test(signals.text) };
}

/** Prowlarr adds "S01" to every Nyaa name without a season. Radarr then takes a movie for a series. */
export function withoutAddedSeason(name: string): string {
  return name.replace(/\s+S01(?=\s|$)/, '');
}

export function normalizeTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Characters and words that come after a title, or stand between two of them. */
const TITLE_END =
  /[|/,~()[\]【】+]|\s-\s(?=\d)|\bS\d{1,2}\b.*?(?=[|/(]|$)|\b(?:19|20)\d{2}\b|\b\d{3,4}p\b|\b(?:bd(?:rip|remux)?|blu-?ray|web(?:rip|-dl)?|hdtv|dvd\w*|batch|complete|dc|remastered|extended|unrated|uncut|theatrical|imax|\d{1,3}-\d{1,3})\b/i;

const MIN_OWN_NAME = 8;
const CJK_WORDS =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}](?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー☆★△ ]*[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー☆★△])?/gu;
const SEASON_WORDS = /\b(?:\d{1,2}(?:st|nd|rd|th)[ ._]season|season[ ._]\d{1,2})\b/gi;

/** The titles a name consists of: "[A] One / Two (Three) S01" gives One, Two and Three. */
function titleParts(name: string): string[] {
  return name
    .replace(/^\s*[[【][^\]】]*[\]】]\s*/, '')
    .replace(/_/g, ' ')
    .split(TITLE_END)
    .map((part) => normalizeTitle(part.replace(/\./g, ' ')))
    .filter((part) => part.length > 1);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTitlePattern(title: string): RegExp | null {
  const rawTokens = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}'’&]+/u)
    .filter(Boolean);
  if (rawTokens.length === 0) return null;
  const parts = rawTokens.map((tok) => {
    if (tok === '&' || tok.toLowerCase() === 'and') return '(?:&|and)';
    return tok
      .split(/['’]/u)
      .filter(Boolean)
      .map(escapeRegExp)
      .join("['’]?");
  });
  const body = parts.join('[\\s._:,!?;"\'’&\\-]+');
  const first = rawTokens[0];
  const last = rawTokens[rawTokens.length - 1];
  const left = /^[\p{Script=Latin}\p{N}]/u.test(first) ? '(?<![\\p{Script=Latin}\\p{N}])' : '';
  const right = /[\p{Script=Latin}\p{N}]$/u.test(last) ? '(?![\\p{Script=Latin}\\p{N}])' : '';
  return new RegExp(`${left}${body}${right}`, 'iu');
}

/** Removes matched known title names from a release or path segment so title words are not misread as extras. */
export function stripKnownTitles(name: string, known: KnownTitle[]): string {
  const normalizedName = name.normalize('NFKD').replace(/\p{M}/gu, '');
  const sorted = known
    .map((entry) => ({ title: entry.title, key: normalizeTitle(entry.title) }))
    .filter(({ key }) => key.length > 1)
    .sort((a, b) => b.key.length - a.key.length);
  const strippedKeys: string[] = [];
  let result = normalizedName;
  for (const { title, key } of sorted) {
    if (strippedKeys.some((prev) => prev.includes(key))) continue;
    const pattern = buildTitlePattern(title);
    if (!pattern) continue;
    if (pattern.test(result)) {
      result = result.replace(pattern, ' ');
      strippedKeys.push(key);
    }
  }
  return result;
}

export function findKnownTitles(name: string, known: KnownTitle[]): KnownTitle[] {
  const found = matchTitles(name, known);
  if (found.length > 0) return found;
  const withSeasons = matchTitles(name.replace(SEASON_WORDS, '|').replace(CJK_WORDS, '|$&|'), known);
  if (withSeasons.length > 0) return withSeasons;
  // Titles containing a year (e.g. "Blade Runner 2049", "1917") get split by TITLE_END
  const withYears = known.filter((k) => /\b(?:19|20)\d{2}\b/.test(k.title));
  if (withYears.length === 0) return [];
  const normalizedName = name.normalize('NFKD').replace(/\p{M}/gu, '');
  return withYears.filter((k) => {
    const pattern = buildTitlePattern(k.title);
    if (!pattern) return false;
    const match = pattern.exec(normalizedName);
    if (!match) return false;
    const before = normalizedName
      .slice(0, match.index)
      .replace(/^\s*[[【][^\]】]*[\]】]\s*/, '')
      .replace(/[_\s.|/,~()[\]【】-]+/g, '');
    return before.length === 0;
  });
}

/**
 * A season with a name of its own, like "Thousand-Year Blood War" of Bleach. Such names are
 * often written after an added "S01" or with the name of a part behind them.
 */
export function findNamedSeason(name: string, known: KnownTitle[]): number | null {
  const general = known.filter((k) => k.season === null).map((k) => normalizeTitle(k.title));
  const text = normalizeTitle(name.replace(/\bS\d{1,2}(?:E\d+)?\b/gi, ' '));
  const match = known.find((k) => {
    const key = normalizeTitle(k.title);
    const ownName = general.some((g) => key.startsWith(g) && key.length >= g.length + MIN_OWN_NAME);
    return k.season !== null && ownName && text.includes(key);
  });
  return match?.season ?? null;
}

function matchTitles(name: string, known: KnownTitle[]): KnownTitle[] {
  const titles = known
    .map((entry) => ({ entry, key: normalizeTitle(entry.title) }))
    .filter(({ key }) => key)
    .sort((a, b) => b.key.length - a.key.length);
  const found = new Set<KnownTitle>();
  for (const part of titleParts(name)) {
    // Some names write two titles in a row: "Frieren.Beyond.Journeys.End.Sousou.no.Frieren"
    const inPart: KnownTitle[] = [];
    let rest = part;
    while (rest) {
      const next = titles.find(({ key }) => rest.startsWith(key));
      if (!next) break;
      inPart.push(next.entry);
      rest = rest.slice(next.key.length);
    }
    if (!rest) inPart.forEach((entry) => found.add(entry));
  }
  return [...found];
}

/** Seasons that are written as several: "S01-S04", "S1+S2", "Seasons 1-3", "Seasons 1 & 3". */
export function readSeasonRange(name: string): number[] {
  const text = name.replace(/_/g, ' ');
  const range =
    /\bS(\d{1,2})\s*(?:-|~|>|to)\s*S(\d{1,2})\b(?![.-]?\d|[\s-]?bit\b)(?!\s*(?:E\d|-\s*\d))/i.exec(text) ??
    /\bS(\d{1,2})-(\d{1,2})\b(?![.-]?\d|[\s-]?bit\b)(?!\s*(?:E|\d|-))/i.exec(text) ??
    /\bseasons?\s*(\d{1,2})\s*(?:-|~|to)\s*(\d{1,2})\b(?![.-]?\d|[\s-]?bit\b)/i.exec(text);
  if (range) {
    const [from, to] = [Number(range[1]), Number(range[2])];
    if (to > from && to - from < 40) return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }
  const list =
    /\bS\d{1,2}\b(?![.-]?\d|[\s-]?bit\b)(?:\s*(?:[+&,]\s*S?|\band\s+S)\d{1,2}\b(?![.-]?\d|[\s-]?bit\b)|[. ]S\d{1,2}\b(?![.-]?\d|[\s-]?bit\b))+/i.exec(
      text
    ) ??
    /\bseasons?\s*\d{1,2}\b(?![.-]?\d|[\s-]?bit\b)(?:\s*(?:[+&,]|and)\s*(?:seasons?\s*)?\d{1,2}\b(?![.-]?\d|[\s-]?bit\b))+/i.exec(
      text
    );
  return list ? [...new Set([...list[0].matchAll(/\d{1,2}/g)].map((m) => Number(m[0])))] : [];
}

/** An episode range next to an added "S01", for example "S01 (25-47)". */
export function readEpisodeRange(name: string): [number, number] | null {
  const match =
    /(?:^|[\s([第]|\bS\d{1,2}(?=E))(?:E|EP)?(\d{1,4})\s*[-~]\s*(?:E|EP)?(\d{1,4})(?:\s*END)?(?=[\s)\]話话]|$)/i.exec(
      name.replace(/_/g, ' ').replace(/\bS\d{1,2}\s*-\s*S?\d{1,2}\b/gi, ' ')
    );
  if (!match) return null;
  const [from, to] = [Number(match[1]), Number(match[2])];
  return to > from && from < 1900 ? [from, to] : null;
}
