import { describe, expect, it } from 'vitest';
import type { GoogleStatus, IntegrationField, IntegrationProvider } from '../../../shared/models';
import { googleProblem, neededAccess, sheetLink, signInMessage, toggleDay, visibleFields } from './integration-fields';

const field = (key: string, over: Partial<IntegrationField> = {}): IntegrationField => ({
  key, label: key, hint: '', placeholder: '', secret: false, optional: false, default: '', type: 'text', options: [], when: null, managed: false, ...over,
});
const provider = (over: Partial<IntegrationProvider>): IntegrationProvider => ({
  id: 'slack', name: 'Slack', category: 'Productivity', icon: '', summary: '', setup: '', whenToUse: '', testNote: null, google: null, ownerOnly: false, fields: [], ...over,
});
const sheets = provider({
  id: 'googlesheets', name: 'Google Sheets', google: 'sheets',
  fields: [
    field('source', { type: 'select', options: [{ value: 'new', label: 'New' }, { value: 'existing', label: 'Mine', google: 'all-sheets' }] }),
    field('link', { when: { key: 'source', is: 'existing' } }),
    field('created', { managed: true }),
  ],
});
const status = (account: Partial<NonNullable<GoogleStatus['account']>> | null, configured = true): GoogleStatus => ({
  configured, missing: [], account: account && { email: 'me@example.com', needsReconnect: false, access: ['calendar'], ...account },
});

describe('integration fields', () => {
  it('shows a field only when its choice was made, and never what the server fills in', () => {
    expect(visibleFields(sheets, { source: 'new' }).map((f) => f.key)).toEqual(['source']);
    expect(visibleFields(sheets, { source: 'existing' }).map((f) => f.key)).toEqual(['source', 'link']);
  });

  it('asks for wider access only for a sheet the owner already has', () => {
    expect(neededAccess(sheets, { source: 'new' })).toBe('sheets');
    expect(neededAccess(sheets, { source: 'existing' })).toBe('all-sheets');
    expect(neededAccess(provider({}), {})).toBeNull();
  });

  it('keeps working days in order', () => {
    expect(toggleDay('1,2,5', 3, true)).toBe('1,2,3,5');
    expect(toggleDay('1,2,5', 2, false)).toBe('1,5');
    expect(toggleDay('', 7, true)).toBe('7');
  });

  it('links only to Google', () => {
    expect(sheetLink({ source: 'new', created: 'https://docs.google.com/spreadsheets/d/abc/edit' })).toContain('/d/abc/');
    expect(sheetLink({ source: 'existing', link: 'https://docs.google.com/spreadsheets/d/x/edit', created: 'https://docs.google.com/spreadsheets/d/y/edit' })).toContain('/d/x/');
    expect(sheetLink({ link: 'javascript:alert(1)', source: 'existing' })).toBeNull();
    expect(sheetLink({})).toBeNull();
  });
});

describe('googleProblem', () => {
  it.each([
    [status({}), 'calendar', null],
    [status({}), null, null],
    [null, null, null],
    [null, 'calendar', 'unknown'],
    [status(null, false), 'calendar', 'setup'],
    [status(null), 'calendar', 'connect'],
    [status({ needsReconnect: true }), 'calendar', 'reconnect'],
    [status({}), 'gmail', 'access'],
  ] as const)('%j needing %s: %s', (google, access, problem) => {
    expect(googleProblem(google, access)).toBe(problem);
  });
});

describe('signInMessage', () => {
  it('explains every way a sign-in can end', () => {
    const results = ['connected', 'missing', 'denied', 'wrong-account', 'expired', 'failed'];
    const messages = results.map((result) => signInMessage(result));
    expect(messages.map((m) => m?.ok)).toEqual([true, false, false, false, false, false]);
    expect(new Set(messages.map((m) => m?.message)).size).toBe(results.length);
  });

  it('shows nothing it does not know', () => {
    expect(signInMessage('<b>hi</b>')).toBeNull();
    expect(signInMessage(null)).toBeNull();
  });
});
