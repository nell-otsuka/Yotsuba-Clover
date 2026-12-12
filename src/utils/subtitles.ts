/**
 * Cleans WebVTT / ASS-converted subtitle cue text for display:
 * 1. Unwraps Aegisub honorifics-toggle markers (`{**-kun}` -> `-kun`, `{**-san}` -> `-san`, etc.)
 *    so Japanese honorifics stay intact without raw braces or asterisks.
 * 2. Strips all remaining `{...}` ASS override tags and inline comments per the libass/ASS spec.
 * 3. Strips HTML formatting tags and converts ASS `\N`, `\n`, and `\h` escapes.
 */
export function cleanCueText(raw: string): string {
  return raw
    .replace(/\{\*\*\s*(-[a-z0-9-]+)\s*\}/gi, '$1')
    .replace(/\{[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\\h/g, ' ')
    .replace(/\\N/gi, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim();
}
