import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AgentKnowledgeSource, Prisma } from '../../generated/prisma/client';
import { ActivityService } from '../activity/activity.service';
import { AgentsService } from '../agents/agents.service';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { DocumentParserService } from './document-parser.service';
import type { CreateFaqSourceDto, CreateTextSourceDto, CreateUrlSourceDto, UpdateSourceDto } from './dto/knowledge.dto';
import { IngestionService } from './ingestion.service';
import { RetrievalService } from './retrieval.service';

/** Admin management of an agent's isolated knowledge base. */
@Injectable()
export class KnowledgeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly agents: AgentsService,
    private readonly ingestion: IngestionService,
    private readonly retrieval: RetrievalService,
    private readonly parser: DocumentParserService,
    private readonly storage: StorageService,
    private readonly activity: ActivityService,
    private readonly config: AppConfigService,
  ) {}

  async list(agentId: string) {
    await this.agents.require(agentId);
    const rows = await this.prisma.agentKnowledgeSource.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => this.toView(r));
  }

  async get(agentId: string, sourceId: string) {
    return this.toView(await this.requireSource(agentId, sourceId), true);
  }

  async createText(agentId: string, dto: CreateTextSourceDto) {
    const agent = await this.agents.require(agentId);
    const source = await this.prisma.agentKnowledgeSource.create({
      data: { agentId, name: dto.name, type: 'TEXT', content: dto.content, charCount: dto.content.length },
    });
    return this.started(source, agent.name);
  }

  async createFaq(agentId: string, dto: CreateFaqSourceDto) {
    const agent = await this.agents.require(agentId);
    const items = dto.items.map((i) => ({ question: i.question, answer: i.answer }));
    const source = await this.prisma.agentKnowledgeSource.create({
      data: { agentId, name: dto.name, type: 'FAQ', metadata: { items } },
    });
    return this.started(source, agent.name);
  }

  async createUrl(agentId: string, dto: CreateUrlSourceDto) {
    const agent = await this.agents.require(agentId);
    const source = await this.prisma.agentKnowledgeSource.create({
      data: { agentId, name: dto.name || new URL(dto.url).hostname, type: 'URL', sourceUrl: dto.url },
    });
    return this.started(source, agent.name);
  }

  async createFile(agentId: string, file: Express.Multer.File | undefined, name?: string) {
    const agent = await this.agents.require(agentId);
    if (!file) throw new BadRequestException('No file uploaded.');
    if (file.size > this.config.knowledgeMaxFileBytes) {
      throw new BadRequestException(`Files must be ${Math.round(this.config.knowledgeMaxFileBytes / 1024 / 1024)} MB or smaller.`);
    }
    const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const { ext, mimeType } = this.parser.detect(originalName, file.buffer);
    const id = randomUUID();
    const safeName = originalName.replace(/[^\w.-]+/g, '_').slice(-120);
    const storagePath = `${agentId}/${id}/${safeName.endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`}`;
    await this.storage.upload(this.config.knowledgeBucket, storagePath, file.buffer, mimeType);

    const source = await this.prisma.agentKnowledgeSource.create({
      data: {
        id,
        agentId,
        name: name || originalName.slice(0, 200),
        type: 'FILE',
        storagePath,
        mimeType,
        fileSize: file.size,
        metadata: { originalName },
      },
    });
    return this.started(source, agent.name);
  }

  async update(agentId: string, sourceId: string, dto: UpdateSourceDto) {
    const source = await this.requireSource(agentId, sourceId);
    const data: Prisma.AgentKnowledgeSourceUpdateInput = {};
    let reprocess = false;

    if (dto.name !== undefined) data.name = dto.name;
    if (dto.enabled !== undefined) data.enabled = dto.enabled;
    if (dto.content !== undefined) {
      if (source.type !== 'TEXT') throw new BadRequestException('Only text sources have editable content.');
      data.content = dto.content;
      reprocess = true;
    }
    if (dto.items !== undefined) {
      if (source.type !== 'FAQ') throw new BadRequestException('Only FAQ sources have items.');
      data.metadata = { ...(source.metadata as object), items: dto.items.map((i) => ({ question: i.question, answer: i.answer })) };
      reprocess = true;
    }
    if (dto.url !== undefined) {
      if (source.type !== 'URL') throw new BadRequestException('Only URL sources have a URL.');
      data.sourceUrl = dto.url;
      reprocess = true;
    }
    if (reprocess) data.status = 'PENDING';

    const updated = await this.prisma.agentKnowledgeSource.update({ where: { id: sourceId }, data });
    if (reprocess) this.ingestion.enqueue(sourceId);
    await this.activity.log('knowledge.updated', 'knowledge', sourceId, `Updated knowledge source "${updated.name}"`);
    return this.toView(updated, true);
  }

  async reprocess(agentId: string, sourceId: string) {
    await this.requireSource(agentId, sourceId);
    const updated = await this.prisma.agentKnowledgeSource.update({
      where: { id: sourceId },
      data: { status: 'PENDING', errorMessage: null },
    });
    this.ingestion.enqueue(sourceId);
    return this.toView(updated);
  }

  async remove(agentId: string, sourceId: string) {
    const source = await this.requireSource(agentId, sourceId);
    await this.prisma.agentKnowledgeSource.delete({ where: { id: sourceId } });
    if (source.storagePath) await this.storage.remove(this.config.knowledgeBucket, [source.storagePath]);
    await this.activity.log('knowledge.deleted', 'knowledge', sourceId, `Deleted knowledge source "${source.name}"`);
  }

  /** Lets the owner check what the agent would retrieve for a question. */
  async search(agentId: string, query: string) {
    await this.agents.require(agentId);
    const result = await this.retrieval.retrieve(agentId, query);
    return {
      mode: result.mode,
      results: result.chunks.map((c) => ({ sourceId: c.sourceId, sourceName: c.sourceName, score: c.score, content: c.content })),
    };
  }

  private async started(source: AgentKnowledgeSource, agentName: string) {
    this.ingestion.enqueue(source.id);
    await this.activity.log('knowledge.added', 'knowledge', source.id, `Added ${source.type.toLowerCase()} source "${source.name}" to "${agentName}"`);
    return this.toView(source, true);
  }

  private async requireSource(agentId: string, sourceId: string): Promise<AgentKnowledgeSource> {
    // Scoped by agent id so a source can only be reached through its own agent.
    const source = await this.prisma.agentKnowledgeSource.findFirst({ where: { id: sourceId, agentId } });
    if (!source) throw new NotFoundException('Knowledge source not found.');
    return source;
  }

  private toView(source: AgentKnowledgeSource, withContent = false) {
    const metadata = (source.metadata ?? {}) as Record<string, unknown>;
    return {
      id: source.id,
      agentId: source.agentId,
      name: source.name,
      type: source.type,
      status: source.status,
      enabled: source.enabled,
      sourceUrl: source.sourceUrl,
      mimeType: source.mimeType,
      fileSize: source.fileSize,
      fileName: (metadata['originalName'] as string | undefined) ?? null,
      errorMessage: source.errorMessage,
      chunkCount: source.chunkCount,
      charCount: source.charCount,
      embedded: metadata['embedded'] ?? null,
      warning: (metadata['embeddingWarning'] as string | null | undefined) ?? null,
      pageTitle: (metadata['pageTitle'] as string | undefined) ?? null,
      processedAt: source.processedAt,
      createdAt: source.createdAt,
      updatedAt: source.updatedAt,
      ...(withContent
        ? {
            content: source.type === 'TEXT' ? source.content : null,
            items: source.type === 'FAQ' ? ((metadata['items'] as unknown[]) ?? []) : null,
          }
        : {}),
    };
  }
}
