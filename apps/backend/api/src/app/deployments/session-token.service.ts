import { Injectable, UnauthorizedException } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import { AppConfigService } from '../config/app-config.service';
import type { DeploymentTarget, SessionClaims } from './deployment.types';

const ISSUER = 'portfolio-ai-agent';
const AUDIENCE = 'public-agent-session';
const TARGETS: DeploymentTarget[] = ['portfolio', 'embed', 'orb'];

/**
 * Short-lived, HMAC-signed visitor session tokens.
 * They are issued only after the deployment and the requesting site's Origin are validated,
 * and they bind the agent, deployment target, site origin and visitor session together.
 */
@Injectable()
export class SessionTokenService {
  private readonly key: Uint8Array;

  constructor(private readonly config: AppConfigService) {
    this.key = new TextEncoder().encode(config.embedSessionSecret);
  }

  async sign(claims: SessionClaims): Promise<{ token: string; expiresAt: string }> {
    const expiresAt = new Date(Date.now() + this.config.embedSessionTtlMinutes * 60_000);
    const token = await new SignJWT({ aid: claims.agentId, dep: claims.target, org: claims.origin })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.sessionId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(expiresAt)
      .sign(this.key);
    return { token, expiresAt: expiresAt.toISOString() };
  }

  async verify(token: string | undefined): Promise<SessionClaims> {
    if (!token) throw new UnauthorizedException({ message: 'Session token required.', code: 'SESSION_REQUIRED' });
    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['HS256'] });
      const target = payload['dep'] as DeploymentTarget;
      if (typeof payload['aid'] !== 'string' || !TARGETS.includes(target) || !payload.sub) {
        throw new Error('malformed');
      }
      return {
        agentId: payload['aid'],
        target,
        origin: typeof payload['org'] === 'string' ? payload['org'] : '',
        sessionId: payload.sub,
      };
    } catch {
      throw new UnauthorizedException({ message: 'Session expired. Please reconnect.', code: 'SESSION_EXPIRED' });
    }
  }
}
