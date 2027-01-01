import type { GoogleAccess, GoogleStatus, IntegrationField, IntegrationProvider } from '../../../shared/models';

type Settings = Record<string, string>;

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({ value: i + 1, label }));

/** The fields the owner fills in, given what was chosen so far. */
export function visibleFields(provider: IntegrationProvider, settings: Settings): IntegrationField[] {
  return provider.fields.filter((f) => !f.managed && (!f.when || settings[f.when.key] === f.when.is));
}

/** What the integration needs from Google. A choice such as "Use a sheet I have" can need more. */
export function neededAccess(provider: IntegrationProvider, settings: Settings): GoogleAccess | null {
  const chosen = provider.fields.flatMap((f) => f.options.filter((o) => o.google && settings[f.key] === o.value));
  return chosen[0]?.google ?? provider.google;
}

/** Fields that decide what to ask Google for, so they come before connecting. */
export function accessFields(provider: IntegrationProvider): IntegrationField[] {
  return provider.fields.filter((f) => f.options.some((o) => o.google));
}

/** What keeps an integration from using Google; null when nothing does. */
export type GoogleProblem = 'unknown' | 'setup' | 'connect' | 'reconnect' | 'access';

export function googleProblem(google: GoogleStatus | null, access: GoogleAccess | null): GoogleProblem | null {
  if (!access) return null;
  if (!google) return 'unknown';
  if (!google.configured) return 'setup';
  if (!google.account) return 'connect';
  if (google.account.needsReconnect) return 'reconnect';
  return google.account.access.includes(access) ? null : 'access';
}

/** Adds or removes a day in a list such as "1,2,3". */
export function toggleDay(days: string, day: number, on: boolean): string {
  const kept = days.split(',').filter((d) => d && d !== String(day));
  return (on ? [...kept, String(day)] : kept).sort().join(',');
}

/** The expense sheet of a saved integration. */
export function sheetLink(settings: Settings): string | null {
  const link = settings['source'] === 'existing' ? settings['link'] : settings['created'];
  return link?.startsWith('https://docs.google.com/spreadsheets/') ? link : null;
}

const RESULTS: Record<string, { ok: boolean; message: string }> = {
  connected: { ok: true, message: 'Google is connected.' },
  missing: { ok: false, message: 'Google is connected, but not every permission was allowed. Connect again and tick every box on Google’s page.' },
  denied: { ok: false, message: 'Google was not connected, because access was cancelled or denied. You can try again.' },
  'wrong-account': { ok: false, message: 'This Google account cannot be used. Choose the account that created the OAuth client in Google Cloud.' },
  expired: { ok: false, message: 'The Google sign-in took too long or was already used. Connect again.' },
  failed: { ok: false, message: 'Google could not be connected. Try again. If it keeps failing, check the client ID, secret and redirect address on the server.' },
};

/** What to tell the owner when they come back from Google. */
export function signInMessage(result: string | null): { ok: boolean; message: string } | null {
  return result && Object.hasOwn(RESULTS, result) ? RESULTS[result] : null;
}
