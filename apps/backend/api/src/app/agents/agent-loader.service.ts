import { Injectable } from '@nestjs/common';
import type { AgentStatus, Prisma } from '../../generated/prisma/client';
import { GeminiService } from '../gemini/gemini.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  sanitizeAppearance,
  sanitizeDeploymentSettings,
  sanitizeVoice,
  type AppearanceSettings,
  type DeploymentSettings,
  type VoiceSettings,
} from './agent-settings';

export const AGENT_FULL_INCLUDE = {
  configuration: true,
  deployment: true,
  modelKeys: { select: { channel: true, provider: true, model: true } },
} satisfies Prisma.AgentInclude;

export type AgentWithRelations = Prisma.AgentGetPayload<{ include: typeof AGENT_FULL_INCLUDE }>;

export interface RuntimeAgentConfig {
  systemInstructions: string;
  personality: string | null;
  tone: string | null;
  responseStyle: string | null;
  primaryObjective: string | null;
  audience: string | null;
  conversationBehavior: string | null;
  greetingMessage: string | null;
  fallbackResponse: string | null;
  rules: string | null;
  additionalInstructions: string | null;
  model: string;
  thinkingLevel: string | null;
  temperature: number | null;
  maxOutputTokens: number | null;
  historyLimit: number;
  voice: VoiceSettings;
  appearance: AppearanceSettings;
  updatedAt: Date;
}

export interface RuntimeAgentDeployment {
  isPublic: boolean;
  portfolioEnabled: boolean;
  portfolioFeatured: boolean;
  embedEnabled: boolean;
  orbEnabled: boolean;
  allowAllDomains: boolean;
  allowedDomains: string[];
  settings: DeploymentSettings;
  updatedAt: Date;
}

/** A fully resolved, sanitised agent as used by the runtime and the admin API. */
export interface RuntimeAgent {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  avatarUrl: string | null;
  category: string | null;
  useCase: string | null;
  features: string[];
  /** BCP-47 code such as "en-US", for chat and voice; null matches the visitor. */
  language: string | null;
  /** Admin-only contact: never sent to visitors or to Gemini. */
  contactName: string | null;
  contactEmail: string | null;
  status: AgentStatus;
  createdAt: Date;
  updatedAt: Date;
  config: RuntimeAgentConfig;
  modelKeys: AgentWithRelations['modelKeys'];
  deployment: RuntimeAgentDeployment;
}

/**
 * Loads agents with their configuration and deployment. Always reads from the database
 * (no caching), so changes saved in the admin are visible to the next request.
 */
@Injectable()
export class AgentLoaderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gemini: GeminiService,
  ) {}

  async load(id: string): Promise<RuntimeAgent | null> {
    if (!isUuid(id)) return null;
    let agent = await this.prisma.agent.findUnique({ where: { id }, include: AGENT_FULL_INCLUDE });
    if (!agent) return null;
    if (!agent.configuration || !agent.deployment) {
      agent = await this.repair(agent);
    }
    return this.toRuntime(agent);
  }

  /** Creates missing 1:1 rows (e.g. for rows inserted outside the API). */
  private async repair(agent: AgentWithRelations): Promise<AgentWithRelations> {
    if (!agent.configuration) {
      await this.prisma.agentConfiguration.create({
        data: { agentId: agent.id, model: this.gemini.registry.defaultTextModel },
      });
    }
    if (!agent.deployment) {
      await this.prisma.agentDeployment.create({ data: { agentId: agent.id } });
    }
    return this.prisma.agent.findUniqueOrThrow({ where: { id: agent.id }, include: AGENT_FULL_INCLUDE });
  }

  toRuntime(agent: AgentWithRelations): RuntimeAgent {
    const c = agent.configuration!;
    const d = agent.deployment!;
    return {
      id: agent.id,
      name: agent.name,
      slug: agent.slug,
      description: agent.description,
      avatarUrl: agent.avatarUrl,
      category: agent.category,
      useCase: agent.useCase,
      features: agent.features,
      language: agent.language,
      contactName: agent.contactName,
      contactEmail: agent.contactEmail,
      status: agent.status,
      createdAt: agent.createdAt,
      updatedAt: agent.updatedAt,
      modelKeys: agent.modelKeys,
      config: {
        systemInstructions: c.systemInstructions,
        personality: c.personality,
        tone: c.tone,
        responseStyle: c.responseStyle,
        primaryObjective: c.primaryObjective,
        audience: c.audience,
        conversationBehavior: c.conversationBehavior,
        greetingMessage: c.greetingMessage,
        fallbackResponse: c.fallbackResponse,
        rules: c.rules,
        additionalInstructions: c.additionalInstructions,
        model: c.model,
        thinkingLevel: c.thinkingLevel,
        temperature: c.temperature,
        maxOutputTokens: c.maxOutputTokens,
        historyLimit: c.historyLimit,
        voice: sanitizeVoice(c.voice, this.gemini.registry),
        appearance: sanitizeAppearance(c.appearance),
        updatedAt: c.updatedAt,
      },
      deployment: {
        isPublic: d.isPublic,
        portfolioEnabled: d.portfolioEnabled,
        portfolioFeatured: d.portfolioFeatured,
        embedEnabled: d.embedEnabled,
        orbEnabled: d.orbEnabled,
        allowAllDomains: d.allowAllDomains,
        allowedDomains: d.allowedDomains,
        settings: sanitizeDeploymentSettings(d.settings),
        updatedAt: d.updatedAt,
      },
    };
  }
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
