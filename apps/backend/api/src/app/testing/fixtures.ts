// Test-only helpers (imported by *.spec.ts files, never by application code).
import type { RuntimeAgent } from '../agents/agent-loader.service';
import { sanitizeAppearance, sanitizeDeploymentSettings, sanitizeVoice } from '../agents/agent-settings';
import type { AppConfigService } from '../config/app-config.service';
import { buildModelRegistry } from '../gemini/model-registry';

export const testRegistry = buildModelRegistry({ textOverride: [], liveOverride: [] });

type AgentOverrides = Partial<Omit<RuntimeAgent, 'config' | 'deployment'>> & {
  config?: Partial<RuntimeAgent['config']>;
  deployment?: Partial<RuntimeAgent['deployment']>;
};

/** A fully populated, live agent; override only what a test cares about. */
export function makeAgent(overrides: AgentOverrides = {}): RuntimeAgent {
  const now = new Date('2026-01-01T00:00:00Z');
  const { config, deployment, ...rest } = overrides;
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Test Agent',
    slug: 'test-agent',
    description: null,
    avatarUrl: null,
    category: null,
    useCase: null,
    features: [],
    language: null,
    contactName: null,
    contactEmail: null,
    status: 'ACTIVE',
    modelKeys: [],
    createdAt: now,
    updatedAt: now,
    ...rest,
    config: {
      systemInstructions: 'Help visitors.',
      personality: null,
      tone: null,
      responseStyle: null,
      primaryObjective: null,
      audience: null,
      conversationBehavior: null,
      greetingMessage: null,
      fallbackResponse: null,
      rules: null,
      additionalInstructions: null,
      model: testRegistry.defaultTextModel,
      thinkingLevel: null,
      temperature: null,
      maxOutputTokens: null,
      historyLimit: 20,
      voice: sanitizeVoice({ enabled: true }, testRegistry),
      appearance: sanitizeAppearance({}),
      updatedAt: now,
      ...config,
    },
    deployment: {
      isPublic: true,
      portfolioEnabled: true,
      portfolioFeatured: false,
      embedEnabled: true,
      orbEnabled: true,
      allowAllDomains: false,
      allowedDomains: ['example.com'],
      settings: sanitizeDeploymentSettings({}),
      updatedAt: now,
      ...deployment,
    },
  };
}

/** A config stand-in with only the fields a test needs. */
export function fakeConfig(values: Partial<Record<keyof AppConfigService, unknown>> = {}): AppConfigService {
  const base = {
    adminOrigins: ['http://localhost:4300'],
    portfolioOrigins: ['http://localhost:4200'],
    embedAppUrl: 'http://localhost:4400',
    embedOrbAppUrl: 'http://localhost:4500',
    embedSessionSecret: 'test-secret-that-is-at-least-32-characters-long',
    embedSessionTtlMinutes: 120,
    geminiTextModels: [],
    geminiLiveModels: [],
    ...values,
  } as Record<string, unknown>;
  if (!('platformOrigins' in values)) {
    base['platformOrigins'] = [
      ...(base['adminOrigins'] as string[]),
      ...(base['portfolioOrigins'] as string[]),
      new URL(base['embedAppUrl'] as string).origin,
      new URL(base['embedOrbAppUrl'] as string).origin,
    ];
  }
  return base as unknown as AppConfigService;
}
