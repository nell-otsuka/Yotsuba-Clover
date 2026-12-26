/** What someone typed as an address of the app, without a path. Left as it is when it is none. */
export function cleanAddress(typed: string): string {
  const text = typed.trim();
  if (!text) return '';
  const url = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  return URL.canParse(url) ? new URL(url).origin : text;
}

/** Copies text. Without https there is no clipboard, so the field that shows it is copied. */
export async function copyText(text: string, field: HTMLInputElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    field?.select();
    return document.execCommand('copy');
  }
}
