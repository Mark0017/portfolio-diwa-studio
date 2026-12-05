/** Types for the public API (docs/api-contract.md, sections 2 and 3). */

export type DeploymentTarget = 'portfolio' | 'embed' | 'orb';

export interface PortfolioAgent {
  id: string;
  name: string;
  displayName: string;
  slug: string;
  description: string | null;
  avatarUrl: string | null;
  category: string | null;
  useCase: string | null;
  features: string[];
  capabilities: string[];
  greeting: string | null;
  appearance: { primaryColor: string | null; secondaryColor: string | null; orbStyle: string | null };
  featured: boolean;
  voiceEnabled: boolean;
  ctaLabel: string | null;
  embedAvailable: boolean;
  orbAvailable: boolean;
}

export interface PublicAgent {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  avatarUrl: string | null;
  category: string | null;
  greeting: string | null;
  appearance: { primaryColor: string; secondaryColor: string; [key: string]: unknown };
  voice: { enabled: boolean; showTranscript: boolean; speakGreeting: boolean; maxSessionMinutes: number };
  deployment: DeploymentTarget;
  limits: { maxMessageChars: number; maxMessagesPerConversation: number };
  updatedAt: string;
}

export interface VisitorSession {
  token: string;
  expiresAt: string;
  sessionId: string;
  agent: PublicAgent;
}

export interface ContactRequest {
  name: string;
  email: string;
  subject?: string;
  message: string;
  /** Honeypot: always empty for real visitors. */
  website: string;
}

/** JSON error body returned by the API. */
export interface ApiErrorBody {
  statusCode?: number;
  message?: string | string[];
  code?: string;
}

/** Normalised error thrown by the services. `status` is 0 when the API could not be reached. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/* SSE events from POST /public/chat/stream */
export interface StreamStart {
  type: 'start';
  conversationId: string;
}
export interface StreamDelta {
  type: 'delta';
  text: string;
}
export interface StreamError {
  type: 'error';
  code: string;
  message: string;
}
export interface StreamDone {
  type: 'done';
  conversationId: string;
  messageId: string;
  text: string;
  fallback: boolean;
}
export type StreamEvent = StreamStart | StreamDelta | StreamError | StreamDone;
