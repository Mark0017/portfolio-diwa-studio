/**
 * Launch parameters of the orb iframe, captured once before Angular boots:
 * `?agentId=…&parentOrigin=…#token=…`. The token travels in the fragment so it never reaches a
 * server log or a Referer header; it is removed from the address bar immediately.
 */
export interface LaunchParams {
  agentId: string | null;
  parentOrigin: string | null;
  token: string | null;
}

let captured: LaunchParams | null = null;

export function captureLaunchParams(): LaunchParams {
  if (captured) return captured;
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const token = hash.get('token');
  if (window.location.hash) {
    history.replaceState(history.state, '', window.location.pathname + window.location.search);
  }
  captured = {
    agentId: query.get('agentId')?.trim() || null,
    parentOrigin: normaliseOrigin(query.get('parentOrigin')),
    token: token?.trim() || null,
  };
  return captured;
}

/** Returns the origin only when the value is exactly a serialised origin (scheme://host[:port]). */
export function normaliseOrigin(value: string | null): string | null {
  if (!value) return null;
  try {
    const origin = new URL(value).origin;
    return origin !== 'null' && origin === value.replace(/\/+$/, '') ? origin : null;
  } catch {
    return null;
  }
}

/** Expiry of a JWT in ms since epoch, read without verification (only used to refresh early). */
export function tokenExpiry(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown };
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}
