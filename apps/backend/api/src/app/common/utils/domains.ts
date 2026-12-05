/**
 * Domain allow-list helpers for public deployments.
 * Entries are hostnames ("example.com"), wildcard subdomains ("*.example.com"),
 * or full origins ("https://example.com:8443"). Matching is case-insensitive.
 */

const HOST_RE = /^(\*\.)?([a-z0-9-]+\.)*[a-z0-9-]+(:\d{1,5})?$/;

/** Normalises user input into a canonical allow-list entry, or null when invalid. */
export function normalizeDomainEntry(input: string): string | null {
  let value = input.trim().toLowerCase();
  if (!value) return null;
  if (value.startsWith('http://') || value.startsWith('https://')) {
    try {
      const url = new URL(value);
      return url.origin;
    } catch {
      return null;
    }
  }
  value = value.replace(/\/.*$/, '');
  return HOST_RE.test(value) ? value : null;
}

/** True when `origin` (scheme://host[:port]) is allowed by any of `entries`. */
export function isOriginAllowed(origin: string | undefined | null, entries: string[]): boolean {
  if (!origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  const hostWithPort = url.port ? `${host}:${url.port}` : host;
  const fullOrigin = url.origin.toLowerCase();

  return entries.some((raw) => {
    const entry = raw.trim().toLowerCase();
    if (!entry) return false;
    if (entry.startsWith('http://') || entry.startsWith('https://')) {
      return entry === fullOrigin;
    }
    if (entry.startsWith('*.')) {
      const base = entry.slice(2);
      const baseHost = base.split(':')[0];
      const basePort = base.includes(':') ? base.split(':')[1] : undefined;
      if (basePort && basePort !== url.port) return false;
      return host.endsWith(`.${baseHost}`);
    }
    if (entry.includes(':')) return entry === hostWithPort;
    return entry === host;
  });
}

/** Origin helper that tolerates a full URL. */
export function toOrigin(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}
