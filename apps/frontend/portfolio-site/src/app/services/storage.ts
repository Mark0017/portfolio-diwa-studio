/** Storage helpers that never throw (private mode, disabled storage, quota). */

export function readJson<T>(storage: 'local' | 'session', key: string): T | null {
  try {
    const raw = pick(storage)?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(storage: 'local' | 'session', key: string, value: unknown): void {
  try {
    pick(storage)?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore: persistence is a convenience.
  }
}

export function removeKey(storage: 'local' | 'session', key: string): void {
  try {
    pick(storage)?.removeItem(key);
  } catch {
    // Ignore.
  }
}

const SESSION_ID_KEY = 'diwa.portfolio.sessionId';
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/** Visitor session id kept in localStorage (`[A-Za-z0-9_-]{8,64}`), created on first use. */
export function visitorSessionId(): string {
  const stored = readJson<string>('local', SESSION_ID_KEY);
  if (stored && SESSION_ID_PATTERN.test(stored)) return stored;
  const id = randomId();
  writeJson('local', SESSION_ID_KEY, id);
  return id;
}

export function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function pick(storage: 'local' | 'session'): Storage | null {
  if (typeof window === 'undefined') return null;
  return storage === 'local' ? window.localStorage : window.sessionStorage;
}
