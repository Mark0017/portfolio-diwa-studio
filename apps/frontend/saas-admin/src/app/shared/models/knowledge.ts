export type KnowledgeType = 'TEXT' | 'FAQ' | 'FILE' | 'URL';
export type KnowledgeStatus = 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED';

export interface FaqItem {
  question: string;
  answer: string;
}

export interface KnowledgeSource {
  id: string;
  agentId: string;
  name: string;
  type: KnowledgeType;
  status: KnowledgeStatus;
  enabled: boolean;
  sourceUrl: string | null;
  mimeType: string | null;
  fileSize: number | null;
  fileName: string | null;
  errorMessage: string | null;
  chunkCount: number;
  charCount: number;
  embedded: boolean | null;
  warning: string | null;
  pageTitle: string | null;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
  content?: string | null;
  items?: FaqItem[] | null;
}

export interface UpdateKnowledgeSource {
  name?: string;
  enabled?: boolean;
  content?: string;
  items?: FaqItem[];
  url?: string;
}

export type RetrievalMode = 'none' | 'full' | 'semantic' | 'keyword';

export interface KnowledgeSearchResult {
  mode: RetrievalMode;
  results: { sourceId: string; sourceName: string; score: number | null; content: string }[];
}
