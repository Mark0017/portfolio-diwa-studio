const AUTH = 'https://www.googleapis.com/auth/';

/**
 * What each app needs from Google, and nothing more. `all-sheets` is only asked for when the owner
 * wants to use a sheet this app did not create: Google has no narrower permission for that.
 */
export const GOOGLE_SCOPES = {
  calendar: [`${AUTH}calendar.freebusy`, `${AUTH}calendar.calendarlist.readonly`, `${AUTH}calendar.events.owned`],
  gmail: [`${AUTH}gmail.readonly`],
  sheets: [`${AUTH}drive.file`],
  'all-sheets': [`${AUTH}spreadsheets`],
} as const;

export type GoogleAccess = keyof typeof GOOGLE_SCOPES;
export const GOOGLE_ACCESS = Object.keys(GOOGLE_SCOPES) as GoogleAccess[];

const LABELS: Record<GoogleAccess, string> = {
  calendar: 'Google Calendar',
  gmail: 'Gmail',
  sheets: 'Google Sheets',
  'all-sheets': 'your existing Google Sheets',
};
export const accessLabel = (access: GoogleAccess) => LABELS[access];

export function hasAccess(granted: readonly string[], access: GoogleAccess): boolean {
  if (access === 'sheets' && hasAccess(granted, 'all-sheets')) return true;
  return GOOGLE_SCOPES[access].every((scope) => granted.includes(scope));
}
