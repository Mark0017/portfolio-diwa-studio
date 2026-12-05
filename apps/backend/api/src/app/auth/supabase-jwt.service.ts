import { Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload } from 'jose';
import { AppConfigService } from '../config/app-config.service';

export interface SupabaseUser {
  id: string;
  email?: string;
  role?: string;
}

/**
 * Verifies Supabase Auth access tokens.
 * - Asymmetric signing keys (ES256/RS256, the Supabase default for new projects) are checked
 *   against the project's JWKS endpoint.
 * - Legacy HS256 tokens are checked with SUPABASE_JWT_SECRET when it is configured.
 */
@Injectable()
export class SupabaseJwtService {
  private readonly logger = new Logger(SupabaseJwtService.name);
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly config: AppConfigService) {}

  async verify(token: string): Promise<SupabaseUser> {
    const supabaseUrl = this.config.supabaseUrl;
    if (!supabaseUrl) {
      throw new ServiceUnavailableException('Authentication is not configured on the server (SUPABASE_URL).');
    }

    let alg: string | undefined;
    try {
      alg = decodeProtectedHeader(token).alg;
    } catch {
      throw new UnauthorizedException('Invalid access token.');
    }

    const options = { issuer: `${supabaseUrl}/auth/v1`, audience: 'authenticated' };
    let payload: JWTPayload;
    try {
      if (alg?.startsWith('HS')) {
        if (!this.config.supabaseJwtSecret) {
          throw new UnauthorizedException('This token type requires SUPABASE_JWT_SECRET on the server.');
        }
        ({ payload } = await jwtVerify(token, new TextEncoder().encode(this.config.supabaseJwtSecret), options));
      } else {
        this.jwks ??= createRemoteJWKSet(new URL(this.config.supabaseJwksUrl ?? `${supabaseUrl}/auth/v1/.well-known/jwks.json`));
        ({ payload } = await jwtVerify(token, this.jwks, options));
      }
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      this.logger.debug(`Token verification failed: ${(error as Error).message}`);
      throw new UnauthorizedException('Invalid or expired access token.');
    }

    if (!payload.sub) throw new UnauthorizedException('Invalid access token.');
    return {
      id: payload.sub,
      email: typeof payload['email'] === 'string' ? (payload['email'] as string) : undefined,
      role: typeof payload['role'] === 'string' ? (payload['role'] as string) : undefined,
    };
  }
}
