import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { AgentKnowledgeSource } from '../../generated/prisma/client';
import { chunkText, truncate } from '../common/utils/text';
import { AppConfigService } from '../config/app-config.service';
import { GeminiService } from '../gemini/gemini.service';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { DocumentParserService } from './document-parser.service';
import { UrlFetcherService } from './url-fetcher.service';

const MAX_SOURCE_CHARS = 1_500_000;
const MAX_CHUNKS_PER_SOURCE = 1500;

export interface FaqItem {
  question: string;
  answer: string;
}

/**
 * Turns a knowledge source into retrievable chunks: extract text → chunk → embed → store.
 * Runs in the background, one source at a time. Status moves PENDING → PROCESSING → READY|FAILED,
 * and the admin UI polls it. A source only counts as knowledge once it reaches READY.
 */
@Injectable()
export class IngestionService implements OnApplicationBootstrap {
  private readonly logger = new Logger(IngestionService.name);
  private queue: Promise<void> = Promise.resolve();
  private readonly queued = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly gemini: GeminiService,
    private readonly storage: StorageService,
    private readonly parser: DocumentParserService,
    private readonly fetcher: UrlFetcherService,
    private readonly config: AppConfigService,
  ) {}

  /** Resumes sources interrupted by a restart. */
  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.databaseUrl) return;
    try {
      const pending = await this.prisma.agentKnowledgeSource.findMany({
        where: { status: { in: ['PENDING', 'PROCESSING'] } },
        select: { id: true },
      });
      pending.forEach((s) => this.enqueue(s.id));
      if (pending.length) this.logger.log(`Resuming ingestion of ${pending.length} knowledge source(s).`);
    } catch (error) {
      this.logger.warn(`Could not resume ingestion: ${(error as Error).message}`);
    }
  }

  enqueue(sourceId: string): void {
    if (this.queued.has(sourceId)) return;
    this.queued.add(sourceId);
    this.queue = this.queue
      .then(() => this.process(sourceId))
      .catch((error) => this.logger.error(`Ingestion crashed for ${sourceId}: ${(error as Error).message}`))
      .finally(() => this.queued.delete(sourceId));
  }

  private async process(sourceId: string): Promise<void> {
    const source = await this.prisma.agentKnowledgeSource.findUnique({ where: { id: sourceId } });
    if (!source) return;
    await this.prisma.agentKnowledgeSource.update({
      where: { id: sourceId },
      data: { status: 'PROCESSING', errorMessage: null },
    });

    try {
      const { chunks, charCount, metadata } = await this.extractChunks(source);
      if (!chunks.length) throw new Error('No readable text was found in this source.');

      let vectors: (number[] | null)[] = chunks.map(() => null);
      let embeddingError: string | null = null;
      try {
        vectors = await this.gemini.embed(chunks, 'RETRIEVAL_DOCUMENT');
      } catch (error) {
        embeddingError = (error as Error).message;
        this.logger.warn(`Embedding failed for source ${sourceId}; keyword search only. ${embeddingError}`);
      }

      await this.prisma.$transaction(async (tx) => {
        await tx.knowledgeChunk.deleteMany({ where: { sourceId } });
        for (let i = 0; i < chunks.length; i++) {
          const vector = vectors[i] ? `[${vectors[i]!.join(',')}]` : null;
          await tx.$executeRaw`
            INSERT INTO knowledge_chunks (id, source_id, agent_id, chunk_index, content, embedding, created_at)
            VALUES (gen_random_uuid(), ${sourceId}::uuid, ${source.agentId}::uuid, ${i}, ${chunks[i]}, ${vector}::vector, now())`;
        }
      }, { timeout: 120_000 });

      await this.prisma.agentKnowledgeSource.update({
        where: { id: sourceId },
        data: {
          status: 'READY',
          chunkCount: chunks.length,
          charCount,
          processedAt: new Date(),
          errorMessage: null,
          metadata: {
            ...(source.metadata as object),
            ...metadata,
            embedded: !embeddingError,
            embeddingModel: embeddingError ? null : this.config.geminiEmbeddingModel,
            embeddingWarning: embeddingError ? `Semantic search unavailable (${embeddingError}); keyword search is used.` : null,
          },
        },
      });
      this.logger.log(`Ingested knowledge source ${sourceId}: ${chunks.length} chunk(s).`);
    } catch (error) {
      const message = truncate((error as Error).message || 'Processing failed.', 500);
      await this.prisma.agentKnowledgeSource.update({
        where: { id: sourceId },
        data: { status: 'FAILED', errorMessage: message, chunkCount: 0 },
      });
      await this.prisma.knowledgeChunk.deleteMany({ where: { sourceId } });
      this.logger.warn(`Knowledge source ${sourceId} failed: ${message}`);
    }
  }

  private async extractChunks(
    source: AgentKnowledgeSource,
  ): Promise<{ chunks: string[]; charCount: number; metadata: Record<string, unknown> }> {
    switch (source.type) {
      case 'FAQ': {
        const items = ((source.metadata as { items?: FaqItem[] })?.items ?? []).filter((i) => i.question && i.answer);
        const chunks = items.map((i) => `Q: ${i.question.trim()}\nA: ${i.answer.trim()}`);
        return { chunks, charCount: chunks.join('\n\n').length, metadata: { itemCount: items.length } };
      }
      case 'TEXT': {
        const text = (source.content ?? '').slice(0, MAX_SOURCE_CHARS);
        return { chunks: this.limit(chunkText(text)), charCount: text.length, metadata: {} };
      }
      case 'URL': {
        if (!source.sourceUrl) throw new Error('Missing URL.');
        const page = await this.fetcher.fetchPage(source.sourceUrl);
        const text = (page.title ? `${page.title}\n\n${page.text}` : page.text).slice(0, MAX_SOURCE_CHARS);
        return {
          chunks: this.limit(chunkText(text)),
          charCount: text.length,
          metadata: { pageTitle: page.title ?? null, finalUrl: page.finalUrl, fetchedAt: new Date().toISOString() },
        };
      }
      case 'FILE': {
        if (!source.storagePath) throw new Error('The uploaded file is missing.');
        const buffer = await this.storage.download(this.config.knowledgeBucket, source.storagePath);
        const ext = (source.storagePath.split('.').pop() ?? '').toLowerCase();
        const text = (await this.parser.extract(buffer, ext)).slice(0, MAX_SOURCE_CHARS);
        return { chunks: this.limit(chunkText(text)), charCount: text.length, metadata: {} };
      }
    }
  }

  private limit(chunks: string[]): string[] {
    return chunks.slice(0, MAX_CHUNKS_PER_SOURCE);
  }
}
