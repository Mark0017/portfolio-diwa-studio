import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

function str(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() !== '' ? value.trim() : undefined;
}

function int(name: string, fallback: number, min = 0): number {
  const raw = str(name);
  const parsed = raw === undefined ? NaN : Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

function list(name: string): string[] {
  return (str(name) ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

/**
 * Typed access to environment configuration. Values are read once at startup.
 * Secrets stay on the server; nothing here is ever sent to a browser.
 */
@Injectable()
export class AppConfigService {
  private readonly logger = new Logger('Config');

  readonly nodeEnv = str('NODE_ENV') ?? 'development';
  readonly isProduction = this.nodeEnv === 'production';
  readonly port = int('PORT', 3000, 1);
  readonly trustProxy = str('TRUST_PROXY') ?? 'false';

  /** Public base URL of this API including the /api prefix (used in install snippets). */
  readonly publicApiUrl = (str('PUBLIC_API_URL') ?? `http://localhost:${this.port}/api`).replace(/\/+$/, '');
  readonly embedAppUrl = (str('EMBED_APP_URL') ?? 'http://localhost:4400').replace(/\/+$/, '');
  readonly embedOrbAppUrl = (str('EMBED_ORB_APP_URL') ?? 'http://localhost:4500').replace(/\/+$/, '');
  readonly adminOrigins = list('ADMIN_APP_ORIGINS').length ? list('ADMIN_APP_ORIGINS') : ['http://localhost:4300'];
  readonly portfolioOrigins = list('PORTFOLIO_ORIGINS').length ? list('PORTFOLIO_ORIGINS') : ['http://localhost:4200'];

  readonly databaseUrl = str('DATABASE_URL');

  readonly supabaseUrl = str('SUPABASE_URL')?.replace(/\/+$/, '');
  /** Server-only Supabase key: a new-style secret key (sb_secret_…) or the legacy service_role key. */
  readonly supabaseServiceRoleKey = str('SUPABASE_SECRET_KEY') ?? str('SUPABASE_SERVICE_ROLE_KEY');
  /** JWKS endpoint for verifying Supabase access tokens (derived from SUPABASE_URL when unset). */
  readonly supabaseJwksUrl =
    str('SUPABASE_JWKS_URL') ?? (this.supabaseUrl ? `${this.supabaseUrl}/auth/v1/.well-known/jwks.json` : undefined);
  readonly supabaseJwtSecret = str('SUPABASE_JWT_SECRET');
  readonly ownerUserId = str('OWNER_USER_ID');
  readonly knowledgeBucket = str('SUPABASE_KNOWLEDGE_BUCKET') ?? 'knowledge-files';
  readonly avatarBucket = str('SUPABASE_AVATAR_BUCKET') ?? 'agent-avatars';

  readonly geminiApiKey = str('GEMINI_API_KEY');
  readonly geminiDefaultTextModel = str('GEMINI_DEFAULT_TEXT_MODEL');
  readonly geminiDefaultLiveModel = str('GEMINI_DEFAULT_LIVE_MODEL');
  readonly geminiTextModels = list('GEMINI_TEXT_MODELS');
  readonly geminiLiveModels = list('GEMINI_LIVE_MODELS');
  readonly geminiEmbeddingModel = str('GEMINI_EMBEDDING_MODEL') ?? 'gemini-embedding-2';
  /** Must match the vector(768) column in prisma/schema.prisma. */
  readonly embeddingDimensions = 768;

  /** The "Web application" OAuth client behind the Gmail, Calendar and Sheets integrations. */
  readonly googleClientId = str('GOOGLE_CLIENT_ID');
  readonly googleClientSecret = str('GOOGLE_CLIENT_SECRET');
  /** Must be listed, exactly like this, under the client's authorized redirect URIs. */
  readonly googleRedirectUri = `${this.publicApiUrl}/admin/google/callback`;

  /** Signs visitor sessions, and encrypts the keys of agent integrations. */
  readonly embedSessionSecret: string;
  /** True when the secret was made up for this process and will be different after a restart. */
  readonly embedSessionSecretIsTemporary: boolean;
  readonly embedSessionTtlMinutes = int('EMBED_SESSION_TTL_MINUTES', 120, 5);

  readonly publicMaxMessageChars = int('PUBLIC_MAX_MESSAGE_CHARS', 2000, 50);
  readonly publicMaxMessagesPerConversation = int('PUBLIC_MAX_MESSAGES_PER_CONVERSATION', 60, 2);
  readonly voiceMaxSessionSeconds = int('VOICE_MAX_SESSION_SECONDS', 600, 30);
  readonly voiceMaxConcurrentSessions = int('VOICE_MAX_CONCURRENT_SESSIONS', 10, 1);
  readonly voiceMaxSessionsPerIp = int('VOICE_MAX_SESSIONS_PER_IP', 2, 1);
  readonly knowledgeMaxFileBytes = int('KNOWLEDGE_MAX_FILE_MB', 10, 1) * 1024 * 1024;

  constructor() {
    const secret = str('EMBED_SESSION_SECRET');
    this.embedSessionSecretIsTemporary = !secret || secret.length < 32;
    if (secret && !this.embedSessionSecretIsTemporary) {
      this.embedSessionSecret = secret;
    } else if (this.isProduction) {
      throw new Error('EMBED_SESSION_SECRET must be set to at least 32 characters in production.');
    } else {
      this.embedSessionSecret = randomBytes(32).toString('hex');
      this.logger.warn(
        'EMBED_SESSION_SECRET is missing or shorter than 32 characters; using a random secret for this process. Visitor sessions reset on restart.',
      );
    }
    this.report();
  }

  /** Origins of the platform's own front-end apps (allowed to use public session tokens). */
  get platformOrigins(): string[] {
    return [
      ...this.adminOrigins,
      ...this.portfolioOrigins,
      originOf(this.embedAppUrl),
      originOf(this.embedOrbAppUrl),
    ].filter((o): o is string => !!o);
  }

  requireGemini(): string {
    if (!this.geminiApiKey) {
      throw new ServiceUnavailableException('Gemini is not configured on the server (GEMINI_API_KEY).');
    }
    return this.geminiApiKey;
  }

  requireSupabaseAdmin(): { url: string; key: string } {
    if (!this.supabaseUrl || !this.supabaseServiceRoleKey) {
      throw new ServiceUnavailableException(
        'Supabase Storage is not configured on the server (SUPABASE_URL, SUPABASE_SECRET_KEY).',
      );
    }
    return { url: this.supabaseUrl, key: this.supabaseServiceRoleKey };
  }

  private report(): void {
    const required: Array<[string, unknown]> = [
      ['DATABASE_URL', this.databaseUrl],
      ['SUPABASE_URL', this.supabaseUrl],
      ['OWNER_USER_ID', this.ownerUserId],
      ['GEMINI_API_KEY', this.geminiApiKey],
    ];
    const optional: Array<[string, unknown]> = [['SUPABASE_SECRET_KEY', this.supabaseServiceRoleKey]];
    const missing = required.filter(([, v]) => !v).map(([k]) => k);
    const missingOptional = optional.filter(([, v]) => !v).map(([k]) => k);
    if (missing.length && this.isProduction) {
      throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
    }
    if (missing.length) {
      this.logger.warn(`Missing environment variables (features depending on them will fail): ${missing.join(', ')}`);
    }
    if (missingOptional.length) {
      this.logger.warn(`Optional variables not set (file uploads and avatars disabled): ${missingOptional.join(', ')}`);
    }
  }
}
