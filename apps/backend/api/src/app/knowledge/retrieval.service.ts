import { Injectable, Logger } from '@nestjs/common';
import { GeminiService } from '../gemini/gemini.service';
import { PrismaService } from '../prisma/prisma.service';

/** Knowledge bases at or below this size are sent whole instead of searched. */
const FULL_CONTEXT_CHARS = 12_000;

export interface RetrievedChunk {
  id: string;
  sourceId: string;
  sourceName: string;
  content: string;
  score: number | null;
}

export interface RetrievalResult {
  mode: 'none' | 'full' | 'semantic' | 'keyword';
  chunks: RetrievedChunk[];
}

/**
 * Agent-scoped knowledge retrieval. Every query filters on agent_id and only uses enabled,
 * READY sources, so one agent can never read another agent's knowledge.
 */
@Injectable()
export class RetrievalService {
  private readonly logger = new Logger(RetrievalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gemini: GeminiService,
  ) {}

  async hasKnowledge(agentId: string): Promise<boolean> {
    const count = await this.prisma.agentKnowledgeSource.count({ where: { agentId, enabled: true, status: 'READY' } });
    return count > 0;
  }

  async retrieve(agentId: string, query: string, topK = 6, minScore = 0.35): Promise<RetrievalResult> {
    const stats = await this.prisma.agentKnowledgeSource.aggregate({
      where: { agentId, enabled: true, status: 'READY' },
      _sum: { charCount: true },
      _count: true,
    });
    if (!stats._count) return { mode: 'none', chunks: [] };

    if ((stats._sum.charCount ?? 0) <= FULL_CONTEXT_CHARS) {
      const rows = await this.prisma.knowledgeChunk.findMany({
        where: { agentId, source: { enabled: true, status: 'READY' } },
        include: { source: { select: { name: true } } },
        orderBy: [{ sourceId: 'asc' }, { chunkIndex: 'asc' }],
        take: 60,
      });
      return {
        mode: 'full',
        chunks: rows.map((r) => ({ id: r.id, sourceId: r.sourceId, sourceName: r.source.name, content: r.content, score: null })),
      };
    }

    const trimmed = query.trim().slice(0, 1000);
    if (!trimmed) return { mode: 'semantic', chunks: [] };

    try {
      const [vector] = await this.gemini.embed([trimmed], 'RETRIEVAL_QUERY');
      const literal = `[${vector.join(',')}]`;
      const rows = await this.prisma.$queryRaw<Array<{ id: string; source_id: string; source_name: string; content: string; score: number }>>`
        SELECT c.id, c.source_id, s.name AS source_name, c.content,
               (1 - (c.embedding <=> ${literal}::vector))::float AS score
        FROM knowledge_chunks c
        JOIN agent_knowledge_sources s ON s.id = c.source_id
        WHERE c.agent_id = ${agentId}::uuid
          AND s.agent_id = ${agentId}::uuid
          AND s.enabled = true
          AND s.status = 'READY'
          AND c.embedding IS NOT NULL
        ORDER BY c.embedding <=> ${literal}::vector
        LIMIT ${topK}`;
      const chunks = rows
        .filter((r) => r.score >= minScore)
        .map((r) => ({ id: r.id, sourceId: r.source_id, sourceName: r.source_name, content: r.content, score: r.score }));
      if (chunks.length) return { mode: 'semantic', chunks };
    } catch (error) {
      this.logger.warn(`Semantic retrieval failed for agent ${agentId}; using keyword search. ${(error as Error).message}`);
    }
    return { mode: 'keyword', chunks: await this.keywordSearch(agentId, trimmed, topK) };
  }

  private async keywordSearch(agentId: string, query: string, topK: number): Promise<RetrievedChunk[]> {
    const words = Array.from(new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])).slice(0, 10);
    if (!words.length) return [];
    const tsquery = words.join(' | ');
    const rows = await this.prisma.$queryRaw<Array<{ id: string; source_id: string; source_name: string; content: string; score: number }>>`
      SELECT c.id, c.source_id, s.name AS source_name, c.content,
             ts_rank(to_tsvector('simple', c.content), to_tsquery('simple', ${tsquery}))::float AS score
      FROM knowledge_chunks c
      JOIN agent_knowledge_sources s ON s.id = c.source_id
      WHERE c.agent_id = ${agentId}::uuid
        AND s.agent_id = ${agentId}::uuid
        AND s.enabled = true
        AND s.status = 'READY'
        AND to_tsvector('simple', c.content) @@ to_tsquery('simple', ${tsquery})
      ORDER BY score DESC
      LIMIT ${topK}`;
    return rows.map((r) => ({ id: r.id, sourceId: r.source_id, sourceName: r.source_name, content: r.content, score: r.score }));
  }
}
