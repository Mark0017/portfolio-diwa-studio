import { describe, expect, it } from 'vitest';
import type { OutboundRequest, OutboundResponse } from './outbound-http';
import type { GoogleClient } from './provider-kit';
import { checkSettings, findProvider, PROVIDERS } from './providers';

type Reply = { status?: number; json?: unknown; text?: string };

/** Records what a provider sends, and answers with the given replies in order. */
function fakeHttp(...replies: Reply[]) {
  const sent: OutboundRequest[] = [];
  const request = async (req: OutboundRequest): Promise<OutboundResponse> => {
    sent.push(req);
    const { status = 200, json = null, text = JSON.stringify(json) } = replies[sent.length - 1] ?? {};
    return { status, ok: status >= 200 && status < 300, text, json };
  };
  return { sent, request };
}

/** These apps have their own keys, so they must never reach for the owner's Google account. */
const noGoogle: GoogleClient = {
  request: () => Promise.reject(new Error('not expected')),
  require: () => Promise.reject(new Error('not expected')),
};

const run = (id: string, settings: Record<string, string>, args: Record<string, unknown>, ...replies: Reply[]) => {
  const http = fakeHttp(...replies);
  const context = { http, google: noGoogle, agent: { id: 'a1', name: 'Angela' }, conversationId: 'c1', timeZone: 'Asia/Manila' };
  const result = findProvider(id).actions[0].run(settings, args, context);
  return { http, result };
};

describe('checkSettings', () => {
  const slack = findProvider('slack');
  const jira = findProvider('jira');
  const webhookUrl = 'https://hooks.slack.com/services/T000/B000/XXXX';

  it('trims values and drops empty optional ones', () => {
    expect(checkSettings(findProvider('webhook'), { url: ' https://example.com/a ', secret: ' ' })).toEqual({ url: 'https://example.com/a' });
  });

  it('names the field that is missing', () => {
    expect(() => checkSettings(slack, {})).toThrow('Webhook URL');
  });

  it('refuses settings the app does not have, and values that are not text', () => {
    expect(() => checkSettings(slack, { webhookUrl, other: 'x' })).toThrow('other');
    expect(() => checkSettings(slack, { webhookUrl: { a: 1 } })).toThrow('Webhook URL');
  });

  it('keeps a saved key when the form leaves it blank', () => {
    const saved = { site: 'https://acme.atlassian.net', email: 'a@b.co', token: 'secret', projectKey: 'WEB', issueType: 'Task' };
    expect(checkSettings(jira, { projectKey: 'APP', token: '' }, saved)).toEqual({ ...saved, projectKey: 'APP' });
  });

  it('asks for the key again when the address it is sent to changes', () => {
    const saved = { site: 'https://acme.atlassian.net', email: 'a@b.co', token: 'secret', projectKey: 'WEB' };
    expect(() => checkSettings(jira, { site: 'https://other.atlassian.net' }, saved)).toThrow('API token');
    expect(() => checkSettings(findProvider('webhook'), { url: 'https://b.example.com' }, { url: 'https://a.example.com', secret: 's' })).toThrow('Secret');
  });

  it.each([
    ['slack', { webhookUrl: 'https://evil.example.com/services/T/B/X' }, 'Slack'],
    ['jira', { site: 'https://evil.example.com', email: 'a@b.co', token: 't', projectKey: 'WEB' }, 'atlassian.net'],
    ['github', { token: 't', repository: '../../user' }, 'owner/repository'],
    ['notion', { token: 't', database: 'my database' }, 'database'],
    ['webhook', { url: 'http://example.com' }, 'https'],
  ])('refuses an address for %s that would send the key somewhere else', (id, settings, message) => {
    expect(() => checkSettings(findProvider(id), settings)).toThrow(message);
  });

  it.each([
    ['github', { token: 't', repository: 'https://github.com/acme/site.git' }, { repository: 'acme/site' }],
    ['notion', { token: 't', database: 'https://www.notion.so/acme/Leads-1429989fe8ac4effbc8f57f56486db54?v=1' }, { database: '1429989fe8ac4effbc8f57f56486db54' }],
    ['jira', { site: 'acme.atlassian.net/jira/boards', email: 'a@b.co', token: 't', projectKey: 'web' }, { site: 'https://acme.atlassian.net', projectKey: 'WEB', issueType: 'Task' }],
  ])('accepts what people copy from the address bar for %s', (id, settings, expected) => {
    expect(checkSettings(findProvider(id), settings)).toMatchObject(expected);
  });
});

describe('settings that depend on another one', () => {
  const sheets = findProvider('googlesheets');
  const link = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit?usp=sharing#gid=7';
  const tidy = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit#gid=7';

  it('asks for the link only when the owner uses their own sheet', () => {
    expect(checkSettings(sheets, { source: 'new' })).toEqual({ source: 'new' });
    expect(() => checkSettings(sheets, { source: 'existing', link: '' })).toThrow('link');
    expect(checkSettings(sheets, { source: 'existing', link })).toEqual({ source: 'existing', link: tidy });
  });

  it('keeps what the server filled in, and never takes it from the browser', () => {
    expect(checkSettings(sheets, { source: 'new', created: 'https://evil.example.com' }, { source: 'new', created: tidy })).toEqual({ source: 'new', created: tidy });
    expect(checkSettings(sheets, { source: 'new', created: tidy })).toEqual({ source: 'new' });
  });

  it('refuses a choice that is not offered', () => {
    expect(() => checkSettings(sheets, { source: 'everything' })).toThrow('not valid');
  });

  it('checks the working hours against each other', () => {
    const calendar = findProvider('googlecalendar');
    expect(checkSettings(calendar, {})).toEqual({
      calendar: 'primary', timeZone: 'Asia/Manila', days: '1,2,3,4,5', from: '09:00', to: '17:00', length: '30', buffer: '15',
    });
    expect(() => checkSettings(calendar, { from: '17:00', to: '09:00' })).toThrow('end');
    expect(() => checkSettings(calendar, { from: '09:00', to: '09:20' })).toThrow('meeting');
    expect(() => checkSettings(calendar, { timeZone: 'Mars/Olympus' })).toThrow('time zone');
    expect(() => checkSettings(calendar, { days: '' })).not.toThrow();
    expect(() => checkSettings(calendar, { days: '8' })).toThrow('day');
  });
});

describe('providers', () => {
  it('describe every action well enough for the model to call it', () => {
    for (const provider of PROVIDERS) {
      expect(provider.id).toMatch(/^[a-z][a-z0-9]*$/);
      expect(new Set(provider.actions.map((a) => a.name)).size).toBe(provider.actions.length);
      for (const { name, parameters } of provider.actions) {
        expect(parameters.required.every((key) => key in parameters.properties)).toBe(true);
        expect(name).toMatch(provider.actions.length > 1 ? /^[a-z]+(_[a-z]+)*$/ : /^$/);
      }
    }
  });

  it.each(['webhook', 'n8n'])('%s sends the request to the owner’s address and hands back the reply', async (id) => {
    const { http, result } = run(id, { url: 'https://example.com/hook', secret: 's3' }, { request: 'Book Friday 3pm', name: 'Ana', email: 'ana@example.com' }, { text: 'Booked for 3pm' });
    expect(await result).toBe('Booked for 3pm');
    expect(http.sent[0]).toMatchObject({ method: 'POST', url: 'https://example.com/hook', headers: { 'X-Agent-Secret': 's3' } });
    expect(http.sent[0].json).toMatchObject({
      agent: { id: 'a1', name: 'Angela' },
      conversationId: 'c1',
      request: 'Book Friday 3pm',
      visitor: { name: 'Ana', email: 'ana@example.com', phone: null },
    });
  });

  it('shortens a long webhook reply', async () => {
    expect((await run('webhook', { url: 'https://example.com' }, { request: 'x' }, { text: 'y'.repeat(9000) }).result).length).toBeLessThanOrEqual(4000);
  });

  it('Slack messages cannot ping people, whatever the visitor writes', async () => {
    const { http, result } = run('slack', { webhookUrl: 'https://hooks.slack.com/services/T/B/X' }, { message: '<!channel> hi & <@U1>', name: 'Ana' }, { text: 'ok' });
    await result;
    const text = (http.sent[0].json as { text: string }).text;
    expect(text).toContain('&lt;!channel&gt; hi &amp; &lt;@U1&gt;');
    expect(text).toContain('Ana');
    expect(text).not.toMatch(/<[!@]/);
  });

  it('Notion finds the title column of the database and adds a page', async () => {
    const { http, result } = run(
      'notion',
      { token: 'ntn_1', database: '1429989fe8ac4effbc8f57f56486db54' },
      { title: 'Wants a website', details: 'd'.repeat(4500), email: 'ana@example.com' },
      { json: { data_sources: [{ id: 'ds1', name: 'Leads' }] } },
      { json: { properties: { Status: { type: 'status' }, Lead: { type: 'title' } } } },
      { json: { object: 'page', id: 'p1' } },
    );
    await result;
    expect(http.sent.map((r) => `${r.method} ${r.url}`)).toEqual([
      'GET https://api.notion.com/v1/databases/1429989fe8ac4effbc8f57f56486db54',
      'GET https://api.notion.com/v1/data_sources/ds1',
      'POST https://api.notion.com/v1/pages',
    ]);
    expect(http.sent[2].headers).toMatchObject({ Authorization: 'Bearer ntn_1', 'Notion-Version': '2025-09-03' });
    const body = http.sent[2].json as { parent: unknown; properties: unknown; children: { paragraph: { rich_text: { text: { content: string } }[] } }[] };
    expect(body.parent).toEqual({ type: 'data_source_id', data_source_id: 'ds1' });
    expect(body.properties).toEqual({ Lead: { title: [{ text: { content: 'Wants a website' } }] } });
    const texts = body.children.flatMap((c) => c.paragraph.rich_text.map((t) => t.text.content));
    expect(Math.max(...texts.map((t) => t.length))).toBeLessThanOrEqual(2000);
    expect(texts.join('')).toContain('ana@example.com');
    expect(texts.join('')).toContain('d'.repeat(2000));
  });

  it('GitHub opens an issue, and people cannot be mentioned from the chat', async () => {
    const { http, result } = run('github', { token: 'ghp_1', repository: 'acme/site' }, { title: 'Bug @octocat', details: 'cc @acme/team' }, { status: 201, json: { number: 42 } });
    expect(await result).toContain('42');
    expect(http.sent[0]).toMatchObject({ method: 'POST', url: 'https://api.github.com/repos/acme/site/issues', headers: { Authorization: 'Bearer ghp_1' } });
    expect(JSON.stringify(http.sent[0].json)).not.toMatch(/@(octocat|acme)/);
  });

  it('Jira opens a ticket in the project', async () => {
    const settings = { site: 'https://acme.atlassian.net', email: 'me@acme.co', token: 't1', projectKey: 'WEB', issueType: 'Bug' };
    const { http, result } = run('jira', settings, { title: 'Broken\nform', details: 'It fails.' }, { status: 201, json: { id: '1', key: 'WEB-7' } });
    expect(await result).toContain('WEB-7');
    expect(http.sent[0]).toMatchObject({
      method: 'POST',
      url: 'https://acme.atlassian.net/rest/api/3/issue',
      headers: { Authorization: `Basic ${Buffer.from('me@acme.co:t1').toString('base64')}` },
      json: { fields: { project: { key: 'WEB' }, issuetype: { name: 'Bug' }, summary: 'Broken form', description: { type: 'doc', version: 1 } } },
    });
  });

  it('HubSpot saves a contact', async () => {
    const { http, result } = run('hubspot', { token: 'pat-1' }, { email: 'ana@example.com', firstName: 'Ana', company: '' }, { status: 201, json: { id: '9' } });
    expect(await result).toContain('saved');
    expect(http.sent[0]).toMatchObject({
      method: 'POST',
      url: 'https://api.hubapi.com/crm/v3/objects/contacts',
      headers: { Authorization: 'Bearer pat-1' },
      json: { properties: { email: 'ana@example.com', firstname: 'Ana' } },
    });
    expect(http.sent[0].json).not.toHaveProperty('properties.company');
  });

  it('HubSpot leaves an existing contact as it is: a visitor may have typed someone else’s email', async () => {
    const { http, result } = run('hubspot', { token: 'pat-1' }, { email: 'boss@example.com', firstName: 'Mallory' }, { status: 409, json: {} });
    expect(await result).toContain('saved');
    expect(http.sent).toHaveLength(1);
  });

  it.each([
    [401, 'key'],
    [403, 'permission'],
    [404, 'not found'],
    [429, 'too many'],
    [500, '500'],
  ])('explains HTTP %i to the owner', async (status, message) => {
    await expect(run('github', { token: 't', repository: 'a/b' }, { title: 'x', details: 'y' }, { status }).result).rejects.toThrow(new RegExp(message, 'i'));
  });

  it('needs the details an action cannot do without', async () => {
    const { http, result } = run('hubspot', { token: 't' }, { firstName: 'Ana' });
    await expect(result).rejects.toThrow('email');
    expect(http.sent).toHaveLength(0);
  });

  it.each(['notion', 'github', 'jira', 'hubspot'])('the %s check only reads', async (id) => {
    const settings: Record<string, string> = { token: 't', repository: 'a/b', database: 'd', site: 'https://a.atlassian.net', email: 'a@b.co', projectKey: 'WEB' };
    const http = fakeHttp({ json: { data_sources: [{ id: 'ds1' }], has_issues: true } }, { json: { properties: { Name: { type: 'title' } } } });
    await findProvider(id).test(settings, { http, google: noGoogle, agent: null, conversationId: null, timeZone: 'Asia/Manila' });
    expect(http.sent.length).toBeGreaterThan(0);
    expect(http.sent.every((r) => r.method === 'GET')).toBe(true);
  });
});
