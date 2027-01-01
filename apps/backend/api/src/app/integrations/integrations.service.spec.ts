import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentIntegration } from '../../generated/prisma/client';
import { fakeConfig, makeAgent } from '../testing/fixtures';
import { IntegrationsService } from './integrations.service';
import { IntegrationError, type OutboundRequest, type OutboundResponse } from './outbound-http';
import { GoogleAccessError, type GoogleClient } from './provider-kit';

const agent = makeAgent({ name: 'Angela' });
const SLACK_URL = 'https://hooks.slack.com/services/T000/B000/top-secret';

/** The one table the service uses, in memory. */
function fakeTable() {
  const rows: AgentIntegration[] = [];
  const matches = (row: AgentIntegration, where: Partial<AgentIntegration>) =>
    Object.entries(where).every(([key, value]) => row[key as keyof AgentIntegration] === value);
  return {
    rows,
    count: async ({ where }: { where: Partial<AgentIntegration> }) => rows.filter((r) => matches(r, where)).length,
    findMany: async ({ where }: { where: Partial<AgentIntegration> }) => rows.filter((r) => matches(r, where)),
    findFirst: async ({ where }: { where: Partial<AgentIntegration> }) => rows.find((r) => matches(r, where)) ?? null,
    create: async ({ data }: { data: Partial<AgentIntegration> }) => {
      const row = { id: `i${rows.length + 1}`, enabled: true, lastUsedAt: null, lastError: null, createdAt: new Date(), updatedAt: new Date(), ...data } as AgentIntegration;
      rows.push(row);
      return row;
    },
    update: async ({ where, data }: { where: { id: string }; data: Partial<AgentIntegration> }) =>
      Object.assign(rows.find((r) => r.id === where.id) as AgentIntegration, data),
    delete: async ({ where }: { where: { id: string } }) => rows.splice(rows.findIndex((r) => r.id === where.id), 1)[0],
  };
}

describe('IntegrationsService', () => {
  let table: ReturnType<typeof fakeTable>;
  let sent: OutboundRequest[];
  let answer: () => Partial<OutboundResponse>;
  let service: IntegrationsService;
  let google: GoogleClient;
  let asked: OutboundRequest[];
  let googleAnswer: (req: OutboundRequest) => unknown;

  const build = (config = {}) =>
    new IntegrationsService(
      { agentIntegration: table } as never,
      { require: async () => agent } as never,
      {
        request: async (req: OutboundRequest) => {
          sent.push(req);
          return { status: 200, ok: true, text: 'ok', json: null, ...answer() };
        },
      },
      { log: vi.fn(async () => undefined) } as never,
      google as never,
      fakeConfig({ embedSessionSecretIsTemporary: false, ...config }),
    );

  beforeEach(() => {
    table = fakeTable();
    sent = [];
    answer = () => ({});
    asked = [];
    googleAnswer = () => ({});
    google = {
      request: async (req) => {
        asked.push(req);
        const json = googleAnswer(req);
        return { status: 200, ok: true, text: JSON.stringify(json), json };
      },
      require: async () => undefined,
    };
    service = build();
  });
  afterEach(() => vi.useRealTimers());

  const addSlack = (over = {}) => service.create(agent.id, { provider: 'slack', settings: { webhookUrl: SLACK_URL }, ...over });

  it('stores keys encrypted and never sends them back', async () => {
    const view = await addSlack();
    expect(JSON.stringify(table.rows)).not.toContain('top-secret');
    expect(JSON.stringify([view, await service.list(agent.id)])).not.toContain('top-secret');
    expect(view).toMatchObject({ provider: 'slack', name: 'Slack', enabled: true, settings: {}, savedSecrets: ['webhookUrl'] });
    expect(view.whenToUse).toBeTruthy();
  });

  it('shows the settings that are not secret', async () => {
    const view = await service.create(agent.id, { provider: 'github', settings: { token: 'ghp_x', repository: 'acme/site' } });
    expect(view.settings).toEqual({ repository: 'acme/site' });
  });

  it('explains what is wrong with the settings', async () => {
    await expect(addSlack({ settings: {} })).rejects.toThrow(BadRequestException);
    await expect(addSlack({ provider: 'nope' })).rejects.toThrow(NotFoundException);
  });

  it('will not save keys that a restart would make unreadable', async () => {
    service = build({ embedSessionSecretIsTemporary: true });
    await expect(addSlack()).rejects.toThrow(ServiceUnavailableException);
  });

  it('limits how many an agent can have', async () => {
    for (let i = 0; i < 10; i++) await addSlack();
    await expect(addSlack()).rejects.toThrow('10');
  });

  it('changes one setting and keeps the saved key', async () => {
    const { id } = await service.create(agent.id, { provider: 'github', settings: { token: 'ghp_x', repository: 'acme/site' } });
    await service.update(agent.id, id, { name: 'Bugs', settings: { repository: 'acme/app' } });
    await service.testSaved(agent.id, id);
    expect(sent[0]).toMatchObject({ url: 'https://api.github.com/repos/acme/app', headers: { Authorization: 'Bearer ghp_x' } });
    expect((await service.list(agent.id))[0].name).toBe('Bugs');
  });

  it('only reaches an integration through its own agent', async () => {
    const { id } = await addSlack();
    await expect(service.update('another-agent', id, { enabled: false })).rejects.toThrow(NotFoundException);
    await expect(service.remove('another-agent', id)).rejects.toThrow(NotFoundException);
  });

  it('can look over the settings without contacting the app', () => {
    expect(() => service.checkOnly('slack', { webhookUrl: 'https://example.com' })).toThrow(BadRequestException);
    expect(() => service.checkOnly('slack', { webhookUrl: SLACK_URL })).not.toThrow();
    expect(sent).toHaveLength(0);
  });

  it('checks a connection before it is saved, and reports why it failed', async () => {
    expect(await service.test('slack', { webhookUrl: SLACK_URL })).toEqual({ ok: true, message: expect.stringContaining('posted') });
    answer = () => ({ status: 404, ok: false });
    expect(await service.test('slack', { webhookUrl: SLACK_URL })).toEqual({ ok: false, message: expect.stringContaining('not found') });
  });

  describe('as tools for the agent', () => {
    it('gives the model one tool per enabled integration, told apart by name', async () => {
      await addSlack({ whenToUse: 'They want a refund.' });
      await addSlack({ name: 'Sales team' });
      await addSlack({ enabled: false });
      const tools = await service.toolsFor(agent);
      expect(tools?.declarations.map((d) => d.name)).toEqual(['slack', 'slack_2']);
      expect(tools?.declarations[0].description).toContain('They want a refund.');
      expect(tools?.declarations[1].description).toContain('Sales team');
    });

    it('gives none to an agent without integrations', async () => {
      expect(await service.toolsFor(agent)).toBeNull();
    });

    it('leaves out one whose keys can no longer be read, and tells the owner', async () => {
      await addSlack();
      service = build({ embedSessionSecret: 'a-different-secret-that-is-also-32-characters' });
      expect(await service.toolsFor(agent)).toBeNull();
      expect((await service.list(agent.id))[0]).toMatchObject({ needsSetup: true, savedSecrets: [] });
    });

    it('does the action and notes that it worked', async () => {
      await addSlack();
      const tools = await service.toolsFor(agent);
      const result = await tools?.run({ name: 'slack', args: { message: 'Call Ana back' } }, 'c1');
      expect(result).toMatchObject({ name: 'Slack', ok: true, response: { output: 'The team was notified.' } });
      expect(JSON.stringify(sent[0].json)).toContain('Call Ana back');
      expect(table.rows[0]).toMatchObject({ lastUsedAt: expect.any(Date), lastError: null });
    });

    it('tells the owner why an action failed, and the model only that it did', async () => {
      await addSlack();
      answer = () => ({ status: 403, ok: false });
      const result = await (await service.toolsFor(agent))?.run({ name: 'slack', args: { message: 'x' } }, 'c1');
      expect(result?.ok).toBe(false);
      expect(JSON.stringify(result?.response)).not.toContain('permission');
      expect(table.rows[0].lastError).toContain('permission');
    });

    it('lets the model ask for a detail it left out, without reporting a fault', async () => {
      await addSlack();
      const result = await (await service.toolsFor(agent))?.run({ name: 'slack', args: {} }, 'c1');
      expect(result).toMatchObject({ ok: false, response: { error: expect.stringContaining('message') } });
      expect(table.rows[0].lastError).toBeNull();
    });

    it('does not fail the conversation when the model names a tool that is not there', async () => {
      await addSlack();
      expect(await (await service.toolsFor(agent))?.run({ name: 'delete_all' }, 'c1')).toMatchObject({ ok: false });
    });

    it('stops after 60 uses in an hour, so visitors cannot flood the owner’s apps', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      await addSlack();
      const use = async () => (await service.toolsFor(agent))?.run({ name: 'slack', args: { message: 'hi' } }, 'c1');
      for (let i = 0; i < 60; i++) expect((await use())?.ok).toBe(true);
      expect((await use())?.ok).toBe(false);
      expect(sent).toHaveLength(60);
      expect(table.rows[0].lastError).toContain('60');
      vi.setSystemTime(Date.now() + 61 * 60_000);
      expect((await use())?.ok).toBe(true);
    });

    describe('from Google', () => {
      const add = (provider: string, settings = {}, over = {}) => service.create(agent.id, { provider, settings, ...over });
      const names = (tools: Awaited<ReturnType<typeof service.toolsFor>>) => tools?.declarations.map((d) => d.name) ?? [];
      const GMAIL = ['gmail_search', 'gmail_read'];
      const SHEETS = ['googlesheets_add_expense', 'googlesheets_list_expenses', 'googlesheets_total_expenses'];

      beforeEach(() => {
        googleAnswer = () => ({ spreadsheetId: 'sheet-id-that-is-long-enough', sheets: [{ properties: { sheetId: 0 } }] });
      });

      it('offers each of an app’s actions as its own tool, told apart when the app is added twice', async () => {
        await add('gmail');
        await add('gmail', {}, { name: 'Work' });
        const tools = await service.toolsFor(agent, { owner: true });
        expect(names(tools)).toEqual([...GMAIL, 'gmail_2_search', 'gmail_2_read']);
        expect(tools?.declarations[2].description).toContain('Work');
      });

      it('keeps email and expenses away from public visitors, and still lets them book', async () => {
        await add('gmail');
        await add('googlesheets');
        await add('googlecalendar');
        asked = [];
        const booking = ['googlecalendar_find_times', 'googlecalendar_book'];
        // Without being told who is talking, it has to assume a visitor.
        for (const tools of [await service.toolsFor(agent, { owner: false }), await service.toolsFor(agent)]) {
          expect(names(tools)).toEqual(booking);
          for (const name of [...GMAIL, ...SHEETS]) {
            expect(await tools?.run({ name, args: { query: 'x', ids: ['a1'], amount: 1, category: 'x', groupBy: 'month' } }, 'c1')).toMatchObject({
              ok: false,
              response: { error: 'There is no such tool.' },
            });
          }
        }
        expect(asked).toHaveLength(0);
        expect(names(await service.toolsFor(agent, { owner: true }))).toEqual([...GMAIL, ...SHEETS, ...booking]);
      });

      it('gives a visitor nothing when the agent has only private apps', async () => {
        await add('gmail');
        expect(await service.toolsFor(agent)).toBeNull();
      });

      it('creates the expense sheet when the integration is added, and only once', async () => {
        const view = await add('googlesheets', { source: 'new' });
        expect(asked).toHaveLength(1);
        expect(JSON.stringify(asked[0].json)).toContain('Angela');
        expect(view.settings['created']).toContain('sheet-id-that-is-long-enough');
        await service.update(agent.id, view.id, { settings: { source: 'new' } });
        expect(asked).toHaveLength(1);
      });

      it('uses the calendar’s time zone, or Manila when there is none', async () => {
        await addSlack();
        expect((await service.toolsFor(agent))?.timeZone).toBe('Asia/Manila');
        await add('googlecalendar', { timeZone: 'Europe/Paris' });
        expect((await service.toolsFor(agent))?.timeZone).toBe('Europe/Paris');
      });

      it('marks lookups, so that they are never reported as something done', async () => {
        await add('gmail');
        googleAnswer = () => ({ messages: [] });
        const tools = await service.toolsFor(agent, { owner: true });
        expect(await tools?.run({ name: 'gmail_search', args: {} }, 'c1')).toMatchObject({ ok: true, lookup: true });
      });

      it('tells the owner to reconnect, and a visitor only that it did not work', async () => {
        await add('googlecalendar');
        google.request = async () => {
          throw new GoogleAccessError('Reconnect Google.');
        };
        const find = async (owner: boolean) =>
          (await service.toolsFor(agent, { owner }))?.run({ name: 'googlecalendar_find_times', args: {} }, 'c1');
        expect(JSON.stringify((await find(true))?.response)).toContain('Reconnect Google');
        expect(JSON.stringify((await find(false))?.response)).not.toContain('Reconnect');
        expect(table.rows[0].lastError).toBe('Reconnect Google.');
      });

      it('explains a refused booking to the model without reporting a fault', async () => {
        await add('googlecalendar');
        googleAnswer = () => ({ calendars: { primary: { busy: [] } } });
        const args = { date: '2020-01-06', time: '10:00', name: 'Ana', email: 'ana@example.com', reason: 'Quote' };
        const result = await (await service.toolsFor(agent))?.run({ name: 'googlecalendar_book', args }, 'c1');
        expect(result).toMatchObject({ ok: false, response: { error: expect.stringContaining('past') } });
        expect(table.rows[0].lastError).toBeNull();
      });
    });

    it('still finishes the reply when the result cannot be noted', async () => {
      await addSlack();
      const tools = await service.toolsFor(agent);
      table.update = async () => {
        throw new IntegrationError('database is away');
      };
      expect((await tools?.run({ name: 'slack', args: { message: 'hi' } }, 'c1'))?.ok).toBe(true);
    });
  });
});
