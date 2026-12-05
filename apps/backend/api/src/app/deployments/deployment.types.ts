import type { DeploymentSource } from '../../generated/prisma/client';

/** Public deployment targets as used in URLs and request bodies. */
export type DeploymentTarget = 'portfolio' | 'embed' | 'orb';

export const TARGET_TO_SOURCE: Record<DeploymentTarget, DeploymentSource> = {
  portfolio: 'PORTFOLIO',
  embed: 'EMBED',
  orb: 'EMBED_ORB',
};

export const SOURCE_TO_TARGET: Partial<Record<DeploymentSource, DeploymentTarget>> = {
  PORTFOLIO: 'portfolio',
  EMBED: 'embed',
  EMBED_ORB: 'orb',
};

export type TargetStatus = 'live' | 'agent-inactive' | 'not-public' | 'disabled' | 'no-domains' | 'voice-disabled';

/** Claims carried by a visitor session token. */
export interface SessionClaims {
  agentId: string;
  target: DeploymentTarget;
  origin: string;
  sessionId: string;
}
