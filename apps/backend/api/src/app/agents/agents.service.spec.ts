import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { GeminiService } from '../gemini/gemini.service';
import { fakeConfig, makeAgent } from '../testing/fixtures';
import { AgentsService } from './agents.service';
import { CreateAgentDto } from './dto/agent.dto';

/** Creates an agent against a fake database and returns the row that would be stored. */
async function create(body: object) {
  const insert = vi.fn(async (_args: { data: Record<string, any> }) => ({ id: 'new', name: 'Ana' }));
  const prisma = {
    agent: { findMany: async () => [], create: insert },
    agentKnowledgeSource: { groupBy: async () => [] },
    conversation: { count: async () => 0 },
    conversationMessage: { count: async () => 0 },
  };
  const config = fakeConfig({ publicApiUrl: 'http://localhost:3000/api' });
  const service = new AgentsService(
    prisma as never,
    { load: async () => makeAgent() } as never,
    new GeminiService(config),
    { statusFor: () => 'disabled' } as never,
    {} as never,
    { log: async () => undefined } as never,
    config,
  );
  await service.create(plainToInstance(CreateAgentDto, body));
  return insert.mock.calls[0][0].data;
}

describe('AgentsService.create', () => {
  // What the New agent wizard sends: no model, appearance or deployment.
  const wizard = {
    name: 'Ana',
    language: 'fil-PH',
    contactName: 'Ana Reyes',
    contactEmail: 'ana@example.com',
    config: { systemInstructions: 'Help visitors.', tone: 'Friendly', voice: { voiceName: 'Kore', emotionAware: false } },
  };

  it('stores the language and the contact', async () => {
    expect(await create(wizard)).toMatchObject({ language: 'fil-PH', contactName: 'Ana Reyes', contactEmail: 'ana@example.com' });
  });

  it('fills in the settings the wizard no longer asks for', async () => {
    const { configuration } = await create(wizard);
    expect(configuration.create).toMatchObject({
      model: 'gemini-3.8-flash',
      thinkingLevel: 'MEDIUM',
      voice: { enabled: true, voiceName: 'Kore', liveModel: 'gemini-live-1' },
      appearance: { primaryColor: '#2f6fe0', secondaryColor: '#3cc6a0' },
    });
  });

  it('starts inactive with nothing published', async () => {
    const { status, deployment } = await create(wizard);
    expect(status).toBe('INACTIVE');
    for (const flag of ['isPublic', 'portfolioEnabled', 'embedEnabled', 'orbEnabled', 'allowAllDomains']) {
      expect(deployment.create[flag]).toBeUndefined(); // the database default is false
    }
  });

  it('keeps voice off when asked to', async () => {
    const { configuration } = await create({ name: 'Ana', config: { voice: { enabled: false } } });
    expect(configuration.create.voice.enabled).toBe(false);
  });
});

describe('AgentsService.duplicate', () => {
  it('copies the integrations, still encrypted, without their history', async () => {
    const saved = { id: 'i1', agentId: 'a1', provider: 'slack', name: 'Slack', whenToUse: 'Always', settings: 'v1.sealed', enabled: true, lastUsedAt: new Date(), lastError: 'x', createdAt: new Date(), updatedAt: new Date() };
    const createMany = vi.fn(async (_args: { data: object[] }) => undefined);
    const prisma = {
      agent: { findUnique: async () => ({ ...makeAgent(), configuration: {}, deployment: null }), findMany: async () => [], create: async () => ({ id: 'copy' }) },
      agentIntegration: { findMany: async () => [saved], createMany },
      agentKnowledgeSource: { findMany: async () => [], groupBy: async () => [] },
      conversation: { count: async () => 0 },
      conversationMessage: { count: async () => 0 },
    };
    const config = fakeConfig({ publicApiUrl: 'http://localhost:3000/api' });
    const service = new AgentsService(
      prisma as never,
      { load: async () => makeAgent() } as never,
      new GeminiService(config),
      { statusFor: () => 'disabled' } as never,
      {} as never,
      { log: async () => undefined } as never,
      config,
    );
    await service.duplicate('a1');
    expect(createMany.mock.calls[0][0].data).toEqual([
      { agentId: 'copy', provider: 'slack', name: 'Slack', whenToUse: 'Always', settings: 'v1.sealed', enabled: true },
    ]);
  });
});

describe('CreateAgentDto', () => {
  const invalidFields = async (body: object) =>
    (await validate(plainToInstance(CreateAgentDto, { name: 'Ana', ...body }))).map((e) => e.property);

  it('accepts a known language and a contact, or none of them', async () => {
    expect(await invalidFields({ language: 'en-GB', contactName: 'Ana', contactEmail: 'ana@example.com' })).toEqual([]);
    expect(await invalidFields({ language: null, contactName: null, contactEmail: null })).toEqual([]);
  });

  it('rejects an unknown language and a malformed email', async () => {
    expect(await invalidFields({ language: '<script>', contactEmail: 'not-an-email' })).toEqual(['language', 'contactEmail']);
  });
});
