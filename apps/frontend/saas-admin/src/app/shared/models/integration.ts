/** A set of permissions the owner can give in Google. */
export type GoogleAccess = 'calendar' | 'gmail' | 'sheets' | 'all-sheets';

/** The owner's one Google connection, shared by every agent. */
export interface GoogleStatus {
  configured: boolean;
  /** Server variables that still have to be set. */
  missing: string[];
  account: { email: string; needsReconnect: boolean; access: GoogleAccess[] } | null;
}

export interface GoogleCalendar {
  id: string;
  name: string;
  primary: boolean;
}

export interface IntegrationField {
  key: string;
  label: string;
  hint: string;
  placeholder: string;
  /** Never sent back by the API once saved. */
  secret: boolean;
  optional: boolean;
  default: string;
  type: 'text' | 'select' | 'time' | 'days' | 'timezone' | 'calendar';
  options: { value: string; label: string; google?: GoogleAccess }[];
  /** Only applies while another field has this value. */
  when: { key: string; is: string } | null;
  /** Filled in by the server. */
  managed: boolean;
}

/** An app that can be connected. */
export interface IntegrationProvider {
  id: string;
  name: string;
  category: string;
  icon: string;
  summary: string;
  setup: string;
  whenToUse: string;
  /** What a connection test does, when it does more than look. */
  testNote: string | null;
  /** What it needs from the owner's Google account; null for apps with their own key. */
  google: GoogleAccess | null;
  /** Never offered to visitors. */
  ownerOnly: boolean;
  fields: IntegrationField[];
}

export interface IntegrationDraft {
  provider: string;
  name: string;
  whenToUse: string;
  enabled: boolean;
  settings: Record<string, string>;
}

export interface Integration extends IntegrationDraft {
  id: string;
  /** Keys of the secrets that are stored; `settings` holds the other values. */
  savedSecrets: string[];
  /** The saved keys can no longer be read and have to be entered again. */
  needsSetup: boolean;
  lastUsedAt: string | null;
  lastError: string | null;
}

export interface IntegrationTest {
  ok: boolean;
  message: string;
}
