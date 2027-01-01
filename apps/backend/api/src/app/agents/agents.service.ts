import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client';
import { ActivityService } from '../activity/activity.service';
import { normalizeDomainEntry } from '../common/utils/domains';
import { slugify } from '../common/utils/text';
import { AppConfigService } from '../config/app-config.service';
import { DeploymentAccessService } from '../deployments/deployment-access.service';
import type { DeploymentTarget } from '../deployments/deployment.types';
import { buildInstallInfo } from '../deployments/install-snippets';
import { GeminiService } from '../gemini/gemini.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { AGENT_FULL_INCLUDE, AgentLoaderService, isUuid, type RuntimeAgent } from './agent-loader.service';
import { mergeJson, sanitizeAppearance, sanitizeDeploymentSettings, sanitizeVoice } from './agent-settings';
import type {
  CreateAgentDto,
  ListAgentsQueryDto,
  UpdateAgentDto,
  UpdateConfigDto,
  UpdateDeploymentDto,
} from './dto/agent.dto';

const TARGETS: DeploymentTarget[] = ['portfolio', 'embed', 'orb'];

/** New agents can talk as well as chat. Nothing is reachable by visitors until it is published. */
const NEW_AGENT_VOICE = { enabled: true };

@Injectable()
export class AgentsService {
  private readonly logger = new Logger(AgentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly loader: AgentLoaderService,
    private readonly gemini: GeminiService,
    private readonly access: DeploymentAccessService,
    private readonly storage: StorageService,
    private readonly activity: ActivityService,
    private readonly config: AppConfigService,
  ) {}

  // ------------------------------------------------------------------ read

  async list(query: ListAgentsQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const where: Prisma.AgentWhereInput = {};
    if (query.status) where.status = query.status;
    if (query.category) where.category = { equals: query.category, mode: 'insensitive' };
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { slug: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
        { category: { contains: term, mode: 'insensitive' } },
      ];
    }
    const sort = query.sort ?? 'updatedAt';
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.agent.count({ where }),
      this.prisma.agent.findMany({
        where,
        include: {
          ...AGENT_FULL_INCLUDE,
          _count: { select: { knowledgeSources: true, conversations: true } },
        },
        orderBy: sort === 'name' ? { name: 'asc' } : { [sort]: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const items = rows.map((row) => {
      const agent = row.configuration && row.deployment ? this.loader.toRuntime(row) : null;
      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: row.description,
        avatarUrl: row.avatarUrl,
        category: row.category,
        status: row.status,
        model: row.modelKeys.find((key) => key.channel === 'TEXT')?.model ?? row.configuration?.model ?? null,
        voiceEnabled: agent?.config.voice.enabled ?? false,
        primaryColor: agent?.config.appearance.primaryColor ?? null,
        deployment: {
          isPublic: row.deployment?.isPublic ?? false,
          portfolio: agent ? this.access.statusFor(agent, 'portfolio') : 'disabled',
          embed: agent ? this.access.statusFor(agent, 'embed') : 'disabled',
          orb: agent ? this.access.statusFor(agent, 'orb') : 'disabled',
        },
        counts: { knowledgeSources: row._count.knowledgeSources, conversations: row._count.conversations },
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    });
    return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  }

  async categories(): Promise<string[]> {
    const rows = await this.prisma.agent.findMany({
      where: { category: { not: null } },
      distinct: ['category'],
      select: { category: true },
      orderBy: { category: 'asc' },
    });
    return rows.map((r) => r.category!).filter(Boolean);
  }

  async getDetail(id: string) {
    const agent = await this.require(id);
    return this.toDetail(agent);
  }

  async require(id: string): Promise<RuntimeAgent> {
    const agent = await this.loader.load(id);
    if (!agent) throw new NotFoundException('Agent not found.');
    return agent;
  }

  private async toDetail(agent: RuntimeAgent) {
    const [knowledge, conversations, messages] = await Promise.all([
      this.prisma.agentKnowledgeSource.groupBy({ by: ['status'], where: { agentId: agent.id }, _count: true }),
      this.prisma.conversation.count({ where: { agentId: agent.id } }),
      this.prisma.conversationMessage.count({ where: { conversation: { agentId: agent.id } } }),
    ]);
    const knowledgeTotal = knowledge.reduce((sum, k) => sum + k._count, 0);
    const knowledgeReady = knowledge.find((k) => k.status === 'READY')?._count ?? 0;
    const model = this.gemini.findTextModel(agent.config.model);

    return {
      ...agent,
      modelInfo: model ?? null,
      modelAllowed: !!model,
      targets: Object.fromEntries(TARGETS.map((t) => [t, this.access.statusFor(agent, t)])),
      stats: { knowledgeSources: knowledgeTotal, knowledgeReady, conversations, messages },
      install: buildInstallInfo(agent.id, this.config),
    };
  }

  // ----------------------------------------------------------------- write

  async create(dto: CreateAgentDto) {
    const slug = await this.uniqueSlug(dto.slug || dto.name);
    const model = dto.config?.model ?? this.gemini.registry.defaultTextModel;
    const configData = this.buildConfigData({ ...dto.config, model }, undefined);
    const deploymentData = this.buildDeploymentData(dto.deployment ?? {}, undefined);

    const created = await this.prisma.agent.create({
      data: {
        name: dto.name,
        slug,
        description: dto.description ?? null,
        avatarUrl: dto.avatarUrl ?? null,
        category: dto.category || null,
        useCase: dto.useCase ?? null,
        features: cleanList(dto.features),
        language: dto.language ?? null,
        contactName: dto.contactName || null,
        contactEmail: dto.contactEmail ?? null,
        status: dto.status ?? 'INACTIVE',
        configuration: { create: { ...configData, model } },
        deployment: { create: deploymentData },
      },
    });
    if (deploymentData.portfolioFeatured) await this.unfeatureOthers(created.id);
    await this.activity.log('agent.created', 'agent', created.id, `Created agent "${created.name}"`);
    return this.getDetail(created.id);
  }

  async update(id: string, dto: UpdateAgentDto) {
    const agent = await this.require(id);
    const data: Prisma.AgentUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.slug !== undefined && dto.slug !== agent.slug) data.slug = await this.uniqueSlug(dto.slug, id, true);
    if (dto.description !== undefined) data.description = dto.description || null;
    if (dto.avatarUrl !== undefined) data.avatarUrl = dto.avatarUrl || null;
    if (dto.category !== undefined) data.category = dto.category || null;
    if (dto.useCase !== undefined) data.useCase = dto.useCase || null;
    if (dto.features !== undefined) data.features = cleanList(dto.features);
    if (dto.language !== undefined) data.language = dto.language;
    if (dto.contactName !== undefined) data.contactName = dto.contactName || null;
    if (dto.contactEmail !== undefined) data.contactEmail = dto.contactEmail;
    if (dto.status !== undefined) data.status = dto.status;

    await this.prisma.agent.update({ where: { id }, data });
    if (dto.status && dto.status !== agent.status) {
      await this.activity.log(
        dto.status === 'ACTIVE' ? 'agent.activated' : 'agent.deactivated',
        'agent',
        id,
        `${dto.status === 'ACTIVE' ? 'Activated' : 'Deactivated'} "${dto.name ?? agent.name}"`,
      );
    } else {
      await this.activity.log('agent.updated', 'agent', id, `Updated details of "${dto.name ?? agent.name}"`);
    }
    return this.getDetail(id);
  }

  async updateConfig(id: string, dto: UpdateConfigDto) {
    const agent = await this.require(id);
    const stored = await this.prisma.agentConfiguration.findUniqueOrThrow({ where: { agentId: id } });
    const data = this.buildConfigData(dto, stored);
    await this.prisma.agentConfiguration.update({ where: { agentId: id }, data });
    await this.prisma.agent.update({ where: { id }, data: { updatedAt: new Date() } });
    await this.activity.log('agent.configured', 'agent', id, `Updated configuration of "${agent.name}"`);
    return this.getDetail(id);
  }

  async updateDeployment(id: string, dto: UpdateDeploymentDto) {
    const agent = await this.require(id);
    const stored = await this.prisma.agentDeployment.findUniqueOrThrow({ where: { agentId: id } });
    const data = this.buildDeploymentData(dto, stored);
    await this.prisma.agentDeployment.update({ where: { agentId: id }, data });
    if (data.portfolioFeatured) await this.unfeatureOthers(id);
    await this.prisma.agent.update({ where: { id }, data: { updatedAt: new Date() } });
    await this.activity.log('agent.deployment', 'agent', id, `Updated deployment settings of "${agent.name}"`);
    return this.getDetail(id);
  }

  async setStatus(id: string, status: 'ACTIVE' | 'INACTIVE') {
    return this.update(id, { status });
  }

  /** Copies an agent, its configuration, its knowledge and its integrations. The copy starts inactive and private. */
  async duplicate(id: string) {
    const source = await this.prisma.agent.findUnique({ where: { id }, include: AGENT_FULL_INCLUDE });
    if (!source || !source.configuration) throw new NotFoundException('Agent not found.');
    const slug = await this.uniqueSlug(`${source.slug}-copy`);
    const { id: _cid, agentId: _caid, createdAt: _cc, updatedAt: _cu, ...config } = source.configuration;

    const copy = await this.prisma.agent.create({
      data: {
        name: `${source.name} (copy)`.slice(0, 120),
        slug,
        description: source.description,
        avatarUrl: source.avatarUrl,
        category: source.category,
        useCase: source.useCase,
        features: source.features,
        language: source.language,
        contactName: source.contactName,
        contactEmail: source.contactEmail,
        status: 'INACTIVE',
        configuration: {
          create: {
            ...config,
            voice: config.voice as Prisma.InputJsonValue,
            appearance: config.appearance as Prisma.InputJsonValue,
          },
        },
        deployment: {
          create: {
            allowedDomains: source.deployment?.allowedDomains ?? [],
            allowAllDomains: false,
            settings: (source.deployment?.settings ?? {}) as Prisma.InputJsonValue,
          },
        },
      },
    });
    await this.copyKnowledge(id, copy.id);
    await this.copyIntegrations(id, copy.id);
    await this.activity.log('agent.duplicated', 'agent', copy.id, `Duplicated "${source.name}"`);
    return this.getDetail(copy.id);
  }

  private async copyKnowledge(fromAgentId: string, toAgentId: string) {
    const sources = await this.prisma.agentKnowledgeSource.findMany({ where: { agentId: fromAgentId } });
    for (const src of sources) {
      const newId = randomUUID();
      let storagePath = src.storagePath;
      if (src.storagePath && this.storage.isConfigured) {
        storagePath = `${toAgentId}/${newId}/${src.storagePath.split('/').pop()}`;
        try {
          await this.storage.copy(this.config.knowledgeBucket, src.storagePath, storagePath);
        } catch (error) {
          this.logger.warn(`Could not copy knowledge file: ${(error as Error).message}`);
          storagePath = null;
        }
      }
      const { id: _id, agentId: _aid, createdAt: _c, updatedAt: _u, metadata, ...rest } = src;
      await this.prisma.agentKnowledgeSource.create({
        data: { ...rest, id: newId, agentId: toAgentId, storagePath, metadata: metadata as Prisma.InputJsonValue },
      });
      // Copy chunks (with embeddings) in SQL so nothing is re-embedded.
      await this.prisma.$executeRaw`
        INSERT INTO knowledge_chunks (id, source_id, agent_id, chunk_index, content, embedding, created_at)
        SELECT gen_random_uuid(), ${newId}::uuid, ${toAgentId}::uuid, chunk_index, content, embedding, now()
        FROM knowledge_chunks WHERE source_id = ${src.id}::uuid`;
    }
  }

  private async copyIntegrations(fromAgentId: string, toAgentId: string) {
    const rows = await this.prisma.agentIntegration.findMany({ where: { agentId: fromAgentId }, orderBy: { createdAt: 'asc' } });
    await this.prisma.agentIntegration.createMany({
      data: rows.map(({ provider, name, whenToUse, settings, enabled }) => ({ agentId: toAgentId, provider, name, whenToUse, settings, enabled })),
    });
  }

  async remove(id: string) {
    const agent = await this.require(id);
    const files = await this.prisma.agentKnowledgeSource.findMany({
      where: { agentId: id, storagePath: { not: null } },
      select: { storagePath: true },
    });
    await this.prisma.agent.delete({ where: { id } });
    await this.storage.remove(
      this.config.knowledgeBucket,
      files.map((f) => f.storagePath!).filter(Boolean),
    );
    const avatarPath = this.storage.avatarPathFromUrl(agent.avatarUrl);
    if (avatarPath) await this.storage.remove(this.config.avatarBucket, [avatarPath]);
    await this.activity.log('agent.deleted', 'agent', id, `Deleted agent "${agent.name}"`);
  }

  async uploadAvatar(id: string, file: Express.Multer.File | undefined) {
    const agent = await this.require(id);
    if (!file) throw new BadRequestException('No image uploaded.');
    const types: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
    const ext = types[file.mimetype];
    if (!ext) throw new BadRequestException('Avatar must be a PNG, JPEG, WebP or GIF image.');
    if (file.size > 2 * 1024 * 1024) throw new BadRequestException('Avatar must be 2 MB or smaller.');
    if (!looksLikeImage(file.buffer, ext)) throw new BadRequestException('The file is not a valid image.');

    const path = `${id}/${Date.now()}.${ext}`;
    await this.storage.upload(this.config.avatarBucket, path, file.buffer, file.mimetype);
    const url = this.storage.publicUrl(this.config.avatarBucket, path);
    const oldPath = this.storage.avatarPathFromUrl(agent.avatarUrl);
    await this.prisma.agent.update({ where: { id }, data: { avatarUrl: url } });
    if (oldPath) await this.storage.remove(this.config.avatarBucket, [oldPath]);
    await this.activity.log('agent.avatar', 'agent', id, `Updated avatar of "${agent.name}"`);
    return { avatarUrl: url };
  }

  // --------------------------------------------------------------- helpers

  private buildConfigData(
    dto: UpdateConfigDto,
    stored: { voice: unknown; appearance: unknown } | undefined,
  ): Omit<Prisma.AgentConfigurationUncheckedCreateInput, 'agentId' | 'model'> & { model?: string } {
    const data: Record<string, unknown> = {};
    const textFields = [
      'systemInstructions',
      'personality',
      'tone',
      'responseStyle',
      'primaryObjective',
      'audience',
      'conversationBehavior',
      'greetingMessage',
      'fallbackResponse',
      'rules',
      'additionalInstructions',
    ] as const;
    for (const field of textFields) {
      if (dto[field] !== undefined) {
        const value = dto[field];
        data[field] = field === 'systemInstructions' ? (value ?? '') : value?.trim() ? value : null;
      }
    }
    if (dto.model !== undefined) {
      const model = this.gemini.assertTextModel(dto.model);
      data['model'] = model.id;
      if (dto.thinkingLevel === undefined) data['thinkingLevel'] = model.defaultThinkingLevel;
    }
    if (dto.thinkingLevel !== undefined) data['thinkingLevel'] = dto.thinkingLevel;
    if (dto.temperature !== undefined) data['temperature'] = dto.temperature;
    if (dto.maxOutputTokens !== undefined) data['maxOutputTokens'] = dto.maxOutputTokens;
    if (dto.historyLimit !== undefined) data['historyLimit'] = dto.historyLimit;
    if (dto.voice !== undefined || !stored) {
      data['voice'] = sanitizeVoice(mergeJson(stored ? stored.voice : NEW_AGENT_VOICE, dto.voice), this.gemini.registry);
    }
    if (dto.appearance !== undefined || !stored) {
      data['appearance'] = sanitizeAppearance(mergeJson(stored?.appearance, dto.appearance));
    }

    // Thinking level must be one the selected model supports.
    const modelId = (data['model'] as string | undefined) ?? undefined;
    if (data['thinkingLevel'] && modelId) {
      const model = this.gemini.findTextModel(modelId);
      if (model && !model.thinkingLevels.includes(data['thinkingLevel'] as never)) {
        throw new BadRequestException(`${model.label} does not support thinking level ${String(data['thinkingLevel'])}.`);
      }
    }
    return data as never;
  }

  private buildDeploymentData(
    dto: UpdateDeploymentDto,
    stored: { settings: unknown } | undefined,
  ): Omit<Prisma.AgentDeploymentUncheckedCreateInput, 'agentId'> {
    const data: Record<string, unknown> = {};
    for (const field of ['isPublic', 'portfolioEnabled', 'portfolioFeatured', 'embedEnabled', 'orbEnabled', 'allowAllDomains'] as const) {
      if (dto[field] !== undefined) data[field] = dto[field];
    }
    if (dto.allowedDomains !== undefined) {
      const normalized: string[] = [];
      for (const entry of dto.allowedDomains) {
        const clean = normalizeDomainEntry(entry);
        if (!clean) throw new BadRequestException(`"${entry}" is not a valid domain.`);
        if (!normalized.includes(clean)) normalized.push(clean);
      }
      data['allowedDomains'] = normalized;
    }
    if (dto.settings !== undefined || !stored) {
      data['settings'] = sanitizeDeploymentSettings(mergeJson(stored?.settings, dto.settings));
    }
    return data as never;
  }

  private async unfeatureOthers(agentId: string) {
    await this.prisma.agentDeployment.updateMany({
      where: { agentId: { not: agentId }, portfolioFeatured: true },
      data: { portfolioFeatured: false },
    });
  }

  private async uniqueSlug(input: string, excludeId?: string, strict = false): Promise<string> {
    const base = slugify(input);
    const existing = await this.prisma.agent.findMany({
      where: { slug: { startsWith: base }, ...(excludeId && isUuid(excludeId) ? { id: { not: excludeId } } : {}) },
      select: { slug: true },
    });
    const taken = new Set(existing.map((e) => e.slug));
    if (!taken.has(base)) return base;
    if (strict) throw new ConflictException(`The slug "${base}" is already used by another agent.`);
    for (let i = 2; i < 10_000; i++) {
      const candidate = `${base}-${i}`;
      if (!taken.has(candidate)) return candidate;
    }
    return `${base}-${randomUUID().slice(0, 8)}`;
  }
}

function cleanList(values: string[] | undefined): string[] {
  return (values ?? []).map((v) => v.trim()).filter(Boolean).slice(0, 20);
}

function looksLikeImage(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 12) return false;
  switch (ext) {
    case 'png':
      return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'jpg':
      return buffer[0] === 0xff && buffer[1] === 0xd8;
    case 'gif':
      return buffer.subarray(0, 3).toString('ascii') === 'GIF';
    case 'webp':
      return buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    default:
      return false;
  }
}
