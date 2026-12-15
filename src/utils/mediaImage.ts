export const IMAGE_RETRY_DELAYS_MS = [3000, 6000, 12000];

export function buildRetryImageUrl(src: string, attempt: number): string {
  if (attempt <= 0) return src;
  const sep = src.includes('?') ? '&' : '?';
  return `${src}${sep}r=${attempt}`;
}

export function canRetryImageUrl(src: string): boolean {
  return src.startsWith('/api/library/image/');
}
