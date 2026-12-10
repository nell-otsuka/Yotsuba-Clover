const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

/**
 * Turns the address the server uses for a service into one the browser can open.
 * Loopback addresses and Docker service names only work on the server, so the page's own host is used.
 */
export function resolveServiceHref(
  rawUrl: string | undefined,
  pageHostname: string
): string | null {
  if (!rawUrl) return null;
  try {
    const url = new URL(rawUrl);
    const isLoopback = LOOPBACK_HOSTS.includes(url.hostname);
    const isServiceName = !isLoopback && !/[.:]/.test(url.hostname);
    if (pageHostname && (isLoopback || isServiceName)) url.hostname = pageHostname;
    return url.toString();
  } catch {
    return null;
  }
}
