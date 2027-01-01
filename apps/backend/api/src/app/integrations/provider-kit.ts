import { truncate } from '../common/utils/text';
import type { GoogleAccess } from './google/google-access';
import { IntegrationError, type OutboundHttp, type OutboundRequest, type OutboundResponse } from './outbound-http';
import type { IntegrationSettings } from './settings-cipher';

export interface ProviderField {
  key: string;
  label: string;
  hint: string;
  placeholder?: string;
  /** How the owner fills it in. The value is always stored as text. Default: a text box. */
  type?: 'text' | 'select' | 'time' | 'days' | 'timezone' | 'calendar';
  /** What a `select` offers. */
  options?: Array<{ value: string; label: string; /** Needs this from Google instead of what the app usually needs. */ google?: GoogleAccess }>;
  /** Only applies while another field has this value. */
  when?: { key: string; is: string };
  /** Filled in by the server, never by the owner. */
  managed?: boolean;
  /** Never sent back to the browser. */
  secret?: boolean;
  optional?: boolean;
  /** Decides where the secrets are sent: changing it means entering them again. */
  destination?: boolean;
  default?: string;
  /** Tidies what the owner typed or pasted; throws an IntegrationError when it cannot be right. */
  clean?: (value: string) => string;
}

/** Calls Google as the account the owner connected (see google/google-accounts.service.ts). */
export interface GoogleClient {
  /** Fails with a readable error when Google is not connected or `access` was not allowed. */
  request(request: OutboundRequest, access: GoogleAccess): Promise<OutboundResponse>;
  /** The same check without calling Google. */
  require(access: GoogleAccess): Promise<void>;
}

export interface ActionContext {
  http: Pick<OutboundHttp, 'request'>;
  google: GoogleClient;
  /** Null while the owner checks a connection for an agent that does not exist yet. */
  agent: { id: string; name: string } | null;
  conversationId: string | null;
  /** Where the agent's "today" and "tomorrow" are. */
  timeZone: string;
}

/** What the model may fill in, as JSON Schema. */
export interface ActionParameters {
  type: 'object';
  properties: Record<string, { type: string; description: string; enum?: string[]; items?: { type: string } }>;
  required: string[];
}

export interface ProviderAction {
  /** Completes the tool's name, as in gmail_search. Empty when it is all the app does. */
  name: string;
  /** What the action does, for the model. */
  action: string;
  parameters: ActionParameters;
  /** Only looks things up, so the agent must never say that something was done. */
  readOnly?: boolean;
  /** Does the action and returns what the agent may tell the visitor. */
  run(settings: IntegrationSettings, args: Record<string, unknown>, context: ActionContext): Promise<string>;
}

export interface Provider {
  id: string;
  name: string;
  category: 'Google' | 'Automation' | 'Productivity' | 'Developer' | 'CRM';
  icon: string;
  summary: string;
  /** Where the owner finds what the fields ask for. */
  setup: string;
  fields: ProviderField[];
  /** Suggested answer to "When should the agent use it?". */
  whenToUse: string;
  /** What the check does, when it does more than look. */
  testNote?: string;
  /** Works through the owner's Google sign-in instead of a key, and needs this from it. */
  google?: GoogleAccess;
  /** Private: only offered while the owner tests the agent, never to visitors. */
  ownerOnly?: boolean;
  actions: ProviderAction[];
  /** Checks settings that depend on each other; throws an IntegrationError. */
  validate?(settings: IntegrationSettings): void;
  /** Runs before new settings are stored, for what has to exist first. Returns what to store. */
  prepare?(settings: IntegrationSettings, context: ActionContext): Promise<IntegrationSettings>;
  /** Tries the connection and returns what was found, for the owner. */
  test(settings: IntegrationSettings, context: ActionContext): Promise<string>;
}

/** An app with one thing to do. Its tool is named after the app alone. */
export type SingleActionProvider = Omit<Provider, 'actions'> & Omit<ProviderAction, 'name' | 'readOnly'>;

export function single({ action, parameters, run, ...provider }: SingleActionProvider): Provider {
  return { ...provider, actions: [{ name: '', action, parameters, run }] };
}

export const text = (description: string) => ({ type: 'string' as const, description });

/** One value the model filled in, as plain text of a sensible length. */
export function arg(args: Record<string, unknown>, key: string, max = 200): string {
  const value = args[key];
  return typeof value === 'string' || typeof value === 'number' ? truncate(String(value).trim(), max) : '';
}

/** The model left out something the action needs; it can ask the visitor. */
export class MissingDetailError extends IntegrationError {}

/** Nothing is broken, but the action cannot be done as asked. The model is told why. */
export class RefusedError extends IntegrationError {}

/** The Google sign-in is missing, has ended or lacks a permission. Only the owner can fix it. */
export class GoogleAccessError extends IntegrationError {}

export function need(args: Record<string, unknown>, key: string, max?: number): string {
  const value = arg(args, key, max);
  if (!value) throw new MissingDetailError(`The ${key} is missing.`);
  return value;
}

export const oneLine = (value: string) => value.replace(/\s+/g, ' ');

/** Turns an error status into something the owner can act on. */
export function expectOk(app: string, response: OutboundResponse): OutboundResponse {
  if (response.ok) return response;
  const reasons: Record<number, string> = {
    401: `${app} did not accept the key. It may be wrong, expired or revoked.`,
    403: `The key does not have permission to do this in ${app}.`,
    404: `This was not found in ${app}, or the key has no access to it.`,
    429: `${app} received too many requests. Try again later.`,
  };
  throw new IntegrationError(reasons[response.status] ?? `${app} answered with an error (HTTP ${response.status}).`);
}

export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
